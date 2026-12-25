#!/usr/bin/env node
/* ============================================================
 * v1.1.48 自测：打印样式（@media print）
 *
 * 运行：node tests/print_css_selfcheck.js      退出码 0 = 通过
 * 反向验证：REVERSE=1 时断言全部取反 → 必然出现失败 → 退出码非零
 *
 * 分三段：
 *   A. CSS 结构约束（静态）：@media print 唯一且在文件末尾、@page 边距、
 *      界面附属物逐个在隐藏清单里、编辑态控件清单正确、拼错的类名不存在；
 *   B. 纸张适配约束（静态）：表格 / 代码块 / 图片 / 布局 / 颜色 / 分页规则逐条；
 *   C. 不改变 PDF 导出（静态）：导出路径不读 style.css、打印规则没被抄进 JS、
 *      没有 beforeprint / matchMedia('print') 这类运行时开关；
 *   D. 动态打印验收：真起无头 Edge --print-to-pdf 打印两份夹具（有 / 无打印段），
 *      断言界面标记词不进 PDF、正文标记词全在、分页正常。需要 Edge + pdftotext，
 *      缺任何一个就明确跳过（不谎报通过）。
 *
 * 为什么还需要 D：静态断言全绿并不代表纸上真的干净 —— 选择器拼错、优先级被压、
 * 某个浮层漏了，都只有真打印一次才看得出来（本项目「检查器必须能失败」同一条口径）。
 * ============================================================ */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REVERSE = process.env.REVERSE === '1';
const BROWSER_CANDIDATES = [
  process.env.PRINT_CHECK_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/microsoft-edge',
].filter(Boolean);

const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
const bundled = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
const parseSrc = fs.readFileSync(path.join(ROOT, 'src', '23-core-parse.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let checks = 0;
let failures = 0;
let skipped = 0;
function ok(cond, name, extra) {
  checks++;
  const pass = REVERSE ? !cond : !!cond;
  if (pass) {
    console.log('  ✓ ' + name);
  } else {
    failures++;
    console.log('  ✗ ' + name + (extra == null ? '' : '  ← ' + extra));
  }
}
function eq(actual, expected, name) {
  ok(JSON.stringify(actual) === JSON.stringify(expected), name,
    'expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function skip(name, reason) {
  skipped++;
  console.log('  ⊘ ' + name + (reason ? '（' + reason + '）' : ''));
}

// ---------- 取出 @media print 段（含花括号配对） ----------
function printSection(css) {
  const marker = '@media print {';
  const start = css.indexOf(marker);
  if (start < 0) return null;
  let i = start + marker.length;
  let depth = 1;
  let state = 'code';
  while (i < css.length && depth > 0) {
    const ch = css[i];
    const next = css[i + 1];
    if (state === 'code') {
      if (ch === '/' && next === '*') { state = 'comment'; i += 2; continue; }
      if (ch === '"' || ch === "'") { state = ch; i++; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    } else if (state === 'comment') {
      if (ch === '*' && next === '/') { state = 'code'; i += 2; continue; }
    } else {
      if (ch === '\\') { i += 2; continue; }
      if (ch === state) state = 'code';
    }
    i++;
  }
  if (depth !== 0) return null;
  return { start, end: i, text: css.slice(start, i) };
}

const section = printSection(cssSrc);

console.log('\nA. CSS 结构约束（@media print 的存在、位置、隐藏清单）');
{
  eq((cssSrc.match(/@media print \{/g) || []).length, 1,
    'A1 @media print 块全文件只有一个（多一个就会有两套互相打架的打印规则）');
  ok(section != null, 'A2 @media print 的花括号能配平（语法完整）');
  if (section) {
    ok(/^\s*$/.test(cssSrc.slice(section.end)), 'A3 打印段是文件最后一块（后面没有别的规则把它覆盖掉）');
    const head = cssSrc.slice(Math.max(0, section.start - 1200), section.start);
    ok(head.indexOf('v1.1.48') >= 0, 'A4 打印段前有版本标记注释，说明用途');
    ok(head.indexOf('buildPdfCss') >= 0, 'A5 注释写明不改动 PDF 导出（后续维护不会被误导去改导出）');
  }
}

// 隐藏清单：逐个点名，漏一个就会漏印一类界面元素
const HIDDEN = [
  '.toolbar', '.toolbar-expand-handle', '.sidebar', '.sidebar-toggle-handle',
  '.sidebar-resizer', '.theme-drawer', '.context-menu', '.tool-dropdown-menu',
  '.export-dropdown-menu', '.pdf-modal', '.page-editor', '.image-lightbox',
  '.code-lang-mask', '.rename-mask', '.toast', '.insert-preview-line',
  '.insert-preview-label', '.code-toolbar',
];
// 隐藏组里出现这些 = 把正文或页面容器误当成界面元素藏掉了（打印会白页）
const NEVER_HIDE = ['.markdown-body', '.content', '#app', '.layout', 'html', 'body'];
{
  ok(section != null, 'A6 打印段存在');
  if (section) {
    const t = section.text;
    HIDDEN.forEach(function (sel, idx) {
      ok(t.indexOf(sel) >= 0, 'A7.' + (idx + 1) + ' 隐藏清单含 ' + sel);
    });
    const firstHidden = t.slice(t.indexOf('/* ---- 1.'), t.indexOf('@page') >= 0 ? t.length : t.length);
    NEVER_HIDE.forEach(function (sel) {
      // 只检查「display:none 分组」本身：在第一个 .toolbar, 到该规则 } 之间
      const groupStart = t.indexOf('.toolbar,');
      const groupEnd = t.indexOf('}', groupStart);
      const group = t.slice(groupStart, groupEnd);
      ok(group.indexOf(sel) < 0, 'A8 隐藏分组不含正文/容器选择器 ' + sel);
    });
  }
  ok(cssSrc.indexOf('.table-edit-tools') < 0,
    'A9 不存在的类名 .table-edit-tools 没有出现在 CSS（真实类名是 .table-edit-* 那套）');
  // 编辑态：插入框 / 表格结构控件隐藏；分块编辑的 textarea 必须保留（否则那一段正文会消失）
  const hiddenEditor = ['.insert-editor', '.table-edit-colbar', '.table-edit-colops',
    '.table-edit-corner', '.table-edit-rowops', '.table-edit-addrow',
    '.table-edit-ops', '.table-edit-tool'];
  hiddenEditor.forEach(function (sel, idx) {
    ok(section && section.text.indexOf(sel) >= 0, 'A10.' + (idx + 1) + ' 编辑态控件 ' + sel + ' 不出现在纸上');
  });
  ok(/\.inline-editor,\s*\n\s*\.code-editor\s*\{/.test(cssSrc.replace(/\r/g, '')),
    'A11 .inline-editor / .code-editor 单独成组（它们要按正文外观打印，不能被 display:none）');
  ok(/\.inline-editor,[\s\S]{0,400}?white-space:\s*pre-wrap\s*!important/.test(section ? section.text : ''),
    'A12 分块编辑的 textarea 打印时按正文外观（白底黑字 + 折行），不会整段消失');
}

console.log('\nB. 纸张适配约束（页面 / 布局 / 图片 / 表格 / 代码块 / 颜色 / 分页）');
{
  const t = section ? section.text.replace(/\r/g, '') : '';
  ok(/@page\s*\{[^}]*margin:\s*12mm\s+10mm/.test(t),
    'B1 @page 给纸张边距 12mm 10mm（body 边距已清零，不在 @page 给就顶到纸边）');
  ok(!/@page\s*\{[^}]*\bsize\s*:/.test(t),
    'B2 @page 不写 size（纸张大小交给打印对话框，A4 / Letter 都适用）');
  ok(/html,\s*\n\s*body\s*\{[^}]*height:\s*auto\s*!important/.test(t),
    'B3 html/body 去掉 100% 高度（否则只印第一屏）');
  ok(/#app\s*\{[^}]*display:\s*block\s*!important/.test(t),
    'B4 #app 由 flex 列换成块级流（100vh 会把正文裁在一页内）');
  ok(/\.layout\s*\{[^}]*display:\s*block\s*!important/.test(t),
    'B5 .layout 由 flex 换成块级流（侧栏不参与排版后不再需要 flex 分配宽度）');
  ok(/\.content\s*\{[^}]*overflow:\s*visible\s*!important/.test(t),
    'B6 .content 取消滚动容器（打印没有滚动条，overflow:auto 会裁掉内容）');
  ok(/\.markdown-body\s*\{[^}]*max-width:\s*none\s*!important/.test(t),
    'B7 正文取消阅读宽度（900px 在纸上会留下一大片空白）');
  ok(/\.markdown-body\s*\{[^}]*width:\s*100%\s*!important/.test(t),
    'B8 正文铺满可打印宽度');
  ok(/\.markdown-body img\s*\{[^}]*max-width:\s*100%\s*!important/.test(t),
    'B9 图片不超过纸宽');
  ok(/\.markdown-body img\s*\{[^}]*height:\s*auto\s*!important/.test(t),
    'B10 图片高度 auto（只写 width 会被压扁）');
  ok(/\.markdown-body table\s*\{[^}]*display:\s*table\s*!important/.test(t),
    'B11 表格换回真正的 table 布局（屏幕上是 display:block + 横向滚动）');
  ok(/\.markdown-body table\s*\{[^}]*table-layout:\s*auto\s*!important/.test(t),
    'B12 表格 table-layout:auto（fixed 会把「一窄一宽」的两列拉成对半）');
  ok(t.indexOf('table-layout: fixed') < 0, 'B13 打印段里没有 table-layout:fixed（实测会让列宽畸形）');
  ok(/\.markdown-body table\s*\{[^}]*overflow:\s*visible\s*!important/.test(t),
    'B14 表格取消 overflow:auto（宽表格必须缩进纸宽而不是被裁掉）');
  ok(/\.markdown-body table th,[\s\S]{0,120}?\.markdown-body table td\s*\{[^}]*overflow-wrap:\s*anywhere/.test(t),
    'B15 单元格允许超长无空格串折行（URL / base64 / 长数字）');
  ok(/\.markdown-body table th\s*\{[^}]*overflow-wrap:\s*normal\s*!important/.test(t),
    'B16 表头禁止折行（实测会被挤成「IDX_C / OL_A」这种中间断裂）');
  ok(/\.markdown-body pre,[\s\S]{0,150}?\.markdown-body pre code\.hljs\s*\{[^}]*white-space:\s*pre-wrap\s*!important/.test(t),
    'B17 代码块允许换行（打印没有横向滚动条，pre 会超出纸面）');
  ok(/\.markdown-body pre,[\s\S]{0,150}?\.markdown-body pre code\.hljs\s*\{[^}]*overflow:\s*visible\s*!important/.test(t),
    'B18 代码块取消 overflow（否则超宽部分直接印不出来）');
  const borderCount = (t.match(/border:\s*1px solid #dddddd/g) || []).length;
  eq(borderCount, 1, 'B19 边框只加在 pre 上（pre 与 code.hljs 各加一圈会成双线框）');
  ok(/\.markdown-body pre\s*\{[^}]*border:\s*1px solid #dddddd/.test(t),
    'B20 有边框的是 pre 这一条规则');
  ok(/\.markdown-body,\s*\n\s*\.markdown-body p,[\s\S]{0,300}?color:\s*#000000\s*!important/.test(t),
    'B21 正文统一黑字（深色主题打印出浅灰字会看不清）');
  ok(/\.markdown-body a\s*\{[^}]*color:\s*#000000\s*!important/.test(t),
    'B22 链接改黑字（打印后蓝色难以分辨）');
  ok(/\.markdown-body a\s*\{[^}]*text-decoration:\s*underline/.test(t),
    'B23 链接加下划线（黑白打印里颜色信息丢失，靠下划线区分）');
  ok(t.indexOf('print-color-adjust: exact') >= 0,
    'B24 保留底色（表头浅灰与代码块底色不被打印省墨选项去掉）');
  ok(/break-after:\s*avoid-page/.test(t), 'B25 标题后避免断页（标题不落在页尾、正文分到下一页）');
  ok(/page-break-after:\s*avoid/.test(t), 'B26 同时写 page-break-after（老引擎兼容写法）');
  ok(/break-inside:\s*avoid-page/.test(t), 'B27 代码块 / 表格 / 引用块整体不跨页');
  ok(/page-break-inside:\s*avoid/.test(t), 'B28 同时写 page-break-inside 兼容写法');
}

console.log('\nC. 不改变 PDF 导出与运行时行为');
{
  eq((bundled.match(/^  function buildPdfCss\(/gm) || []).length, 1,
    'C1 buildPdfCss 仍然只有一个定义（PDF 导出的唯一样式来源）');
  eq((bundled.match(/^  function buildPdfDocumentHtml\(/gm) || []).length, 1,
    'C2 buildPdfDocumentHtml 仍然只有一个定义');
  const printSeg = section ? section.text : '';
  const pdfCssFn = parseSrc.slice(parseSrc.indexOf('function buildPdfCss('),
    parseSrc.indexOf('function renderPdfLayoutEditor(') > 0 ? parseSrc.indexOf('function renderPdfLayoutEditor(') : parseSrc.length);
  ok(pdfCssFn.length > 500 && pdfCssFn.indexOf('style.css') < 0,
    'C3 buildPdfCss 函数体不读 css/style.css（导出是自包含产物，读页面样式会随界面改动漂移）');
  ok(parseSrc.indexOf('12mm 10mm') < 0 && bundled.indexOf('12mm 10mm') < 0,
    'C4 打印用的 @page 边距没有被抄进 JS（两处各写一份必然走偏）');
  eq((bundled.match(/@media print/g) || []).length, 0,
    'C5 拼接产物 js/app.js 里没有 @media print（打印规则只允许在 CSS 一处）');
  eq((bundled.match(/\bclassList\.add\('print-open'|print-open/g) || []).length, 0,
    'C6 没有新增「打印模式」body/class 开关（只靠 CSS 媒体查询覆盖全部打印入口）');
  eq((bundled.match(/beforeprint/g) || []).length, 0,
    'C7 没有 beforeprint 钩子（JS 在打印前改 DOM 会引入状态回滚问题）');
  eq((bundled.match(/matchMedia\(\s*['"]print['"]\s*\)/g) || []).length, 0,
    'C8 没有 matchMedia(print) 运行时探测（同样是多余的开关）');
  ok(htmlSrc.indexOf('print-stylesheet') < 0 && htmlSrc.indexOf('media="print"') < 0,
    'C9 index.html 没有另加打印专用 stylesheet（规则只在 css/style.css 一处）');
  ok(cssSrc.indexOf('@media print {') >= 0 && printSeg.length > 2000,
    'C10 打印段本身足够完整（不是只写了一两条占位规则）');
}

// ---------- D. 动态打印验收 ----------
function findBrowser() {
  for (const candidate of BROWSER_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch (err) { /* 权限 / 路径异常，继续找 */ }
  }
  return null;
}
function findPdftotext() {
  const names = ['pdftotext', 'pdftotext.exe'];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const name of names) {
      const p = path.join(dir, name);
      try { if (fs.existsSync(p)) return p; } catch (err) { /* ignore */ }
    }
  }
  return null;
}

function printToPdf(browser, htmlPath, pdfPath, profileDir) {
  const res = spawnSync(browser, [
    '--headless=new', '--disable-gpu', '--no-pdf-header-footer',
    '--user-data-dir=' + profileDir,
    '--print-to-pdf=' + pdfPath,
    'file:///' + htmlPath.replace(/\\/g, '/'),
  ], { encoding: 'utf8', timeout: 60000 });
  return { ok: fs.existsSync(pdfPath) && fs.statSync(pdfPath).size > 0, res };
}

function pageCount(pdfText) {
  return pdfText.split('\f').filter(function (p) { return p.trim().length > 0; }).length;
}

console.log('\nD. 动态打印验收（无头浏览器真打印 + 文本提取）');
{
  const browser = findBrowser();
  const pdftotext = findPdftotext();
  if (REVERSE) {
    skip('D 段动态打印验收', 'REVERSE=1 时只做静态取反，不重复跑浏览器');
  } else if (!browser) {
    skip('D 段动态打印验收', '本机找不到 Edge / Chrome，可用 PRINT_CHECK_BROWSER 指定路径');
  } else if (!pdftotext) {
    skip('D 段动态打印验收', 'PATH 里找不到 pdftotext（用于从 PDF 提取文字）');
  } else {
    let tmpDir = null;
    try {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdv-print-'));
      const BODY_MARKERS = ['PDF_H1_MARKER', 'PDF_PARA_MARKER', 'PDF_CELL_MARKER',
        'PDF_CODE_TAIL_MARKER', 'PDF_LAST_PARA_MARKER'];
      const UI_MARKERS = ['UI_TOOLBAR_MARKER', 'UI_SIDEBAR_MARKER', 'UI_DRAWER_MARKER',
        'UI_MENU_MARKER', 'UI_MODAL_MARKER', 'UI_TOAST_MARKER', 'UI_CODE_TOOLBAR_MARKER'];
      const tableRow = '<table><thead><tr><th>PDF_COL_A</th><th>PDF_COL_B</th></tr></thead>'
        + '<tbody><tr><td>PDF_CELL_MARKER</td><td>PDF_CELL_B</td></tr>'
        + '<tr><td>PDF_CELL_C</td><td>' + 'w'.repeat(170) + 'PDF_CELL_TAIL</td></tr></tbody></table>';
      const bodyHtml = '<h1>PDF_H1_MARKER</h1><p>PDF_PARA_MARKER</p>' + tableRow
        + '<pre><div class="code-toolbar"><span class="code-toolbar-lang">UI_CODE_TOOLBAR_MARKER</span></div>'
        + '<code class="hljs">PDF_CODE_HEAD ' + 'z'.repeat(200) + ' PDF_CODE_TAIL_MARKER</code></pre>'
        + '<p>PDF_LAST_PARA_MARKER</p>';
      const uiHtml = '<header class="toolbar">UI_TOOLBAR_MARKER</header>'
        + '<aside class="sidebar">UI_SIDEBAR_MARKER</aside>'
        + '<div class="theme-drawer">UI_DRAWER_MARKER</div>'
        + '<div class="context-menu">UI_MENU_MARKER</div>'
        + '<div class="pdf-modal">UI_MODAL_MARKER</div>'
        + '<div class="toast">UI_TOAST_MARKER</div>';
      function renderFixture(includePrintCss) {
        let css = cssSrc;
        if (!includePrintCss && section) {
          css = css.slice(0, section.start) + css.slice(section.end);
        }
        return '<!DOCTYPE html><html lang="zh-CN" data-app-theme="dark"><head><meta charset="UTF-8">'
          + '<style>' + css + '</style></head><body><div id="app">' + uiHtml
          + '<div class="layout"><main class="content"><div class="markdown-body">' + bodyHtml
          + '</div></main></div></div></body></html>';
      }
      const withCss = path.join(tmpDir, 'with-print.html');
      const withoutCss = path.join(tmpDir, 'without-print.html');
      fs.writeFileSync(withCss, renderFixture(true), 'utf8');
      fs.writeFileSync(withoutCss, renderFixture(false), 'utf8');
      const pdfWith = path.join(tmpDir, 'with-print.pdf');
      const pdfWithout = path.join(tmpDir, 'without-print.pdf');
      const printed = printToPdf(browser, withCss, pdfWith, path.join(tmpDir, 'profile-a'));
      ok(printed.ok, 'D1 无头浏览器打印出 PDF（有打印段）', printed.res && printed.res.stderr);
      if (printed.ok) {
        const textOf = function (pdf) {
          const res = spawnSync(pdftotext, ['-layout', pdf, '-'], { encoding: 'utf8', timeout: 60000 });
          return res.stdout || '';
        };
        // 去空白后再匹配：单元格内容会被 overflow-wrap: anywhere 折行，
        // 「PDF_CELL_MARKER」在 PDF 文本里可能是「PDF_CELL_M\nARKER」——只看文字在不在。
        function squash(text) { return text.replace(/\s+/g, ''); }
        const withText = textOf(pdfWith);
        const withFlat = squash(withText);
        const uiLeak = UI_MARKERS.filter(function (m) { return withFlat.indexOf(m) >= 0; });
        eq(uiLeak, [], 'D2 界面标记词一个都没进 PDF（工具栏 / 侧栏 / 抽屉 / 菜单 / 弹层 / toast / 代码块工具条）');
        const bodyMissing = BODY_MARKERS.filter(function (m) { return withFlat.indexOf(m) < 0; });
        eq(bodyMissing, [], 'D3 正文标记词全在（标题 / 段落 / 表格 / 代码块 / 末段）');
        ok(/PDF_CODE_HEAD[\s\S]*PDF_CODE_TAIL_MARKER/.test(withText),
          'D4 超长代码行折行后首尾都在（没被纸宽裁掉）');
        ok(withText.indexOf('PDF_CELL_TAIL') >= 0,
          'D5 超长单元格（170 个无空格字符）折行后尾部仍在（没被纸宽裁掉）');
        eq(pageCount(withText), 1, 'D6 单页内容确实只印一页');
        // 对照组：剥掉打印段后，界面元素必须真的出现在 PDF 里（证明夹具本身有效、
        // 也证明 D2 的「没泄漏」是打印段的功劳，不是夹具里根本没写那些标记）
        const printedBase = printToPdf(browser, withoutCss, pdfWithout, path.join(tmpDir, 'profile-b'));
        ok(printedBase.ok, 'D7 对照组（剥掉打印段）也能打印出 PDF', printedBase.res && printedBase.res.stderr);
        if (printedBase.ok) {
          const baseFlat = squash(textOf(pdfWithout));
          const baseLeak = UI_MARKERS.filter(function (m) { return baseFlat.indexOf(m) >= 0; });
          ok(baseLeak.length > 0, 'D8 对照组里界面标记词确实会进 PDF（说明打印段是真的在起作用）');
          ok(BODY_MARKERS.every(function (m) { return baseFlat.indexOf(m) >= 0; }),
            'D9 对照组正文同样完整（差异只在界面元素是否进纸）');
        }
      }
      // 分页：多段内容跨多页，且页页都不带界面元素
      const many = [];
      for (let i = 1; i <= 40; i++) {
        many.push('<h2>PAGE_SEC_' + i + '</h2><p>' + '分页测试段落 '.repeat(12) + '</p>');
      }
      const pagesHtml = path.join(tmpDir, 'many-pages.html');
      fs.writeFileSync(pagesHtml,
        '<!DOCTYPE html><html data-app-theme="light"><head><meta charset="UTF-8"><style>' + cssSrc
        + '</style></head><body><div id="app">' + uiHtml + '<div class="layout"><main class="content">'
        + '<div class="markdown-body">' + many.join('') + '</div></main></div></div></body></html>', 'utf8');
      const pagesPdf = path.join(tmpDir, 'many-pages.pdf');
      const printedPages = printToPdf(browser, pagesHtml, pagesPdf, path.join(tmpDir, 'profile-c'));
      ok(printedPages.ok, 'D10 多页文档打印出 PDF', printedPages.res && printedPages.res.stderr);
      if (printedPages.ok) {
        const pagesText = spawnSync(pdftotext, ['-layout', pagesPdf, '-'], { encoding: 'utf8', timeout: 60000 }).stdout || '';
        ok(pageCount(pagesText) >= 2, 'D11 内容确实跨页（不是把全部内容挤在一页）');
        ok(pagesText.indexOf('PAGE_SEC_1') >= 0 && pagesText.indexOf('PAGE_SEC_40') >= 0,
          'D12 首页与末页内容都在（分页没吞掉内容）');
        ok(pagesText.indexOf('UI_TOOLBAR_MARKER') < 0 && pagesText.indexOf('UI_SIDEBAR_MARKER') < 0,
          'D13 每一页都不带工具栏 / 侧栏');
      }
    } catch (err) {
      failures++;
      checks++;
      console.log('  ✗ D 段执行异常 ← ' + (err && err.message));
    } finally {
      if (tmpDir) {
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (err) { /* ignore */ }
      }
    }
  }
}

if (REVERSE && failures === 0) {
  // REVERSE=1 时断言全部取反：实现是对的，就必然出现失败。零失败 = 取反没生效。
  console.log('\n✗ REVERSE=1 下没有失败项 —— 断言取反没生效，反向验证无效');
  process.exit(1);
}
console.log('\n' + (failures
  ? '✗ 失败 ' + failures + ' / ' + checks + ' 项'
  : '✓ 全部通过（共 ' + checks + ' 项' + (skipped ? '，跳过 ' + skipped + ' 项' : '') + '）'));
process.exit(failures ? 1 : 0);
