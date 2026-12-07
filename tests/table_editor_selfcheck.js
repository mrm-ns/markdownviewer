#!/usr/bin/env node
/* ============================================================
 * v1.1.33 自测：表格可视化编辑（对用户隐藏源码，可加行列）
 *
 * 运行：node tests/table_editor_selfcheck.js      退出码 0 = 通过
 *
 * 验的是「用户看不见源码」这件事本身：
 *   1. 面板里**没有任何 textarea / Markdown 源码**，只有渲染样式的 <table> + <input>；
 *   2. 加行 / 加列 / 删行 / 删列后，表头与分隔行列数始终一致、每行列数相同；
 *   3. 单元格里的裸 `|` 落盘时被转义成 `\|`，渲染回去仍然只占一列；
 *   4. 生成出来的源码喂回真渲染器，得到的列数 / 格数与面板一致。
 *
 * 做法与 insert_kinds_selfcheck.js 一致：从 src/ 片段里抽纯函数直接求值；
 * 渲染器那一关则整份 js/app.js 求值（在 IIFE 收尾前插一行导出 builtinMarkdown）。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const blockSrc = fs.readFileSync(path.join(ROOT, 'src', '31-core-block.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let checks = 0;
let failures = 0;
function ok(cond, name, extra) {
  checks++;
  if (cond) {
    console.log('  ✓ ' + name);
  } else {
    failures++;
    console.log('  ✗ ' + name + (extra == null ? '' : '  ← ' + extra));
  }
}
function eq(actual, expected, name) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  ok(a === b, name, 'expected ' + b + ' got ' + a);
}

// ---------- 抽取纯函数 ----------
// 一个片段里的顶层函数：从 `  function name(` 开始，到同缩进的 `  }` 结束。
function sliceFunction(src, name) {
  const re = new RegExp('^  function ' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('找不到函数 ' + name);
  const start = m.index;
  const bodyStart = src.indexOf('\n', start);
  let i = bodyStart + 1;
  let depth = 1;
  while (i < src.length && depth > 0) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    i++;
  }
  return src.slice(start, i);
}

// TABLE_CELL_ENTITY_MAP 是 const 声明，sliceFunction 抽不了，这里显式补一个切片用的名字
const NEEDED_CONST = ['TABLE_CELL_ENTITY_MAP'];
const NEEDED = ['splitTableCells', 'tableCellEscapeInline', 'tableCellUnescapeEntities',
  'tableCellNeedsCodeWrap', 'stripTableCellCode', 'sanitizeTableCell', 'tableSeparatorCells', 'formatTableRow',
  'readTableGridFromLines', 'tableGridToLines', 'cloneTableGrid', 'applyInsertTableOp', 'blankTableGrid'];
const api = (function () {
  const parts = [];
  NEEDED_CONST.forEach(function (n) {
    const i = blockSrc.indexOf('  const ' + n + ' =');
    if (i < 0) throw new Error('找不到常量 ' + n);
    const end = blockSrc.indexOf(';\n', i);
    parts.push(blockSrc.slice(i, end + 2));
  });
  NEEDED.forEach(function (n) { parts.push(sliceFunction(blockSrc, n)); });
  parts.push('return { ' + NEEDED.join(', ') + ' };');
  return new Function(parts.join('\n'))();
})();

// ---------- 1) 单元格切分与转义 ----------
console.log('\n[1] 单元格切分 / 转义');
eq(api.splitTableCells('| a | b |'), ['a', 'b'], 'splitTableCells 去掉首尾竖线');
eq(api.splitTableCells('| a \\| b | c |'), ['a | b', 'c'], 'splitTableCells 把 \\| 当作内容而不是分隔符');
eq(api.splitTableCells('a | b'), ['a', 'b'], 'splitTableCells 允许首尾不带竖线');
eq(api.sanitizeTableCell('a|b'), 'a\\|b', 'sanitizeTableCell 转义裸 |');
eq(api.sanitizeTableCell('a|b'), 'a\\|b', 'sanitizeTableCell 把裸 | 转义成反斜杠加竖线（渲染器只认这种写法）');
eq(api.sanitizeTableCell('第一行\n第二行'), '第一行 第二行', 'sanitizeTableCell 把换行折成空格（单元格里不能有换行）');
eq(api.sanitizeTableCell('  两边空格  '), '两边空格', 'sanitizeTableCell 去首尾空格');

// ---------- 2) grid ↔ 源码 ----------
console.log('\n[2] grid ↔ 源码');
const g0 = api.blankTableGrid();
eq(g0.header.length, 3, '空白表格是 3 列');
eq(g0.rows.length, 1, '空白表格有 1 行数据行');
const lines0 = api.tableGridToLines(g0);
eq(lines0.length, 3, '源码 = 表头 + 分隔行 + 1 行 = 3 行');
eq(lines0[0], '| 列 1 | 列 2 | 列 3 |', '表头行格式与 v1.1.32 模板一致');
eq(lines0[1], '| --- | --- | --- |', '分隔行格式与 v1.1.32 模板一致');
eq(lines0[2], '| 内容 | 内容 | 内容 |', '数据行格式与 v1.1.32 模板一致');

// 回读：生成的源码能被解析回同一张 grid
const back = api.readTableGridFromLines(lines0, 0);
ok(!!back, 'readTableGridFromLines 能认出自己生成的表格');
eq(back.header, g0.header, '回读表头一致');
eq(back.rows, g0.rows, '回读数据行一致');
eq(back.start, 0, '回读 start = 0');
eq(back.end, 2, '回读 end = 表末行');

// 对齐全保留
const aligned = api.tableGridToLines({ header: ['a', 'b'], rows: [['1', '2']], align: ['center', 'right'] });
eq(aligned[1], '| :---: | ---: |', '对齐全标记原样保留');

// ---------- 3) 加 / 删行列（纯函数层） ----------
console.log('\n[3] 加 / 删行列');
let r = api.applyInsertTableOp(g0, { type: 'add-col', index: 3 });
ok(r.changed, 'add-col 生效');
eq(r.grid.header.length, 4, '加列后表头 4 列');
eq(r.grid.rows[0].length, 4, '加列后数据行也是 4 列（行与表头列数必须一致）');
eq(r.grid.align.length, 4, '加列后 align 也是 4 项（否则分隔行会比表头短）');
eq(r.focus, { row: 0, col: 3 }, '加列后聚焦新列的某个格子');
const addColLines = api.tableGridToLines(r.grid);
eq(addColLines[0].split(/(?<!\\)\|/).length - 2, 4, '加列后源码表头是 4 列');
eq(addColLines[1], '| --- | --- | --- | --- |', '加列后分隔行同步变成 4 列');

r = api.applyInsertTableOp(g0, { type: 'add-row', index: 1 });
ok(r.changed, 'add-row 生效');
eq(r.grid.rows.length, 2, '加行后 2 行数据行');
eq(r.grid.rows[1].length, 3, '新行有 3 个空格子');

r = api.applyInsertTableOp(g0, { type: 'del-col', index: 0 });
ok(r.changed, 'del-col 生效');
eq(r.grid.header, ['列 2', '列 3'], '删列后表头少一列');
eq(r.grid.rows[0], ['内容', '内容'], '删列后数据行同步少一列');

r = api.applyInsertTableOp(g0, { type: 'del-row', index: 0 });
ok(!r.changed, '只剩一行时拒绝删行');
ok(/至少要保留一行/.test(r.error), '拒绝删行时给出原因', r.error);

const oneCol = { header: ['唯一'], rows: [['1'], ['2']], align: [''] };
r = api.applyInsertTableOp(oneCol, { type: 'del-col', index: 0 });
ok(!r.changed, '只剩一列时拒绝删列');
ok(/至少要保留一列/.test(r.error), '拒绝删列时给出原因', r.error);

// 原 grid 不被修改（纯函数不改入参）
eq(g0.header.length, 3, 'applyInsertTableOp 不改动入参 grid（克隆后才动）');

// ---------- 4) 单元格里的裸 | 不会把表格切坏 ----------
console.log('\n[4] 含 | 的单元格');
let g1 = api.blankTableGrid();
g1 = api.applyInsertTableOp(g1, { type: 'set-cell', row: 0, col: 0, text: 'a|b' }).grid;
const pipeLines = api.tableGridToLines(g1);
eq(pipeLines[2], '| a\\|b | 内容 | 内容 |', '裸 | 写成反斜杠加竖线，不会多切出一列');
ok(pipeLines[2].indexOf('&#') < 0, '纯 | 的格子落盘不走实体（源码保持可读）');
const pipeBack = api.readTableGridFromLines(pipeLines, 0);
eq(pipeBack.cols, 3, '回读仍然是 3 列');
eq(pipeBack.rows[0][0], 'a|b', '回读出的单元格文字原样是 a|b');

// ---------- 5) 真渲染器：生成的源码必须是 <table> 且列数正确 ----------
console.log('\n[5] 真渲染器');
function makeWindowStub() {
  const els = [];
  function el(tag) {
    const attrs = {};
    const node = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      style: { cssText: '', setProperty: function () {}, removeProperty: function () {} },
      dataset: {}, childNodes: [], attributes: attrs,
      value: '', hidden: false, disabled: false, checked: false,
      scrollTop: 0, offsetWidth: 0, offsetHeight: 0, clientWidth: 0, clientHeight: 0, scrollHeight: 0,
      parentNode: null, firstChild: null, nextSibling: null,
      setAttribute: function (k, v) { attrs[k] = String(v); },
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      removeAttribute: function (k) { delete attrs[k]; },
      hasAttribute: function (k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      appendChild: function (c) { if (c) c.parentNode = node; return c; },
      insertBefore: function (c) { if (c) c.parentNode = node; return c; },
      removeChild: function () {}, remove: function () {},
      addEventListener: function () {}, removeEventListener: function () {},
      querySelector: function () { return null; }, querySelectorAll: function () { return []; },
      closest: function () { return null; }, contains: function () { return false; },
      getBoundingClientRect: function () { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
      scrollIntoView: function () {}, focus: function () {}, blur: function () {},
      setSelectionRange: function () {}, select: function () {}, click: function () {},
      cloneNode: function () { return el(tag); }, dispatchEvent: function () { return true; }
    };
    node.classList = {
      add: function () {}, remove: function () {}, contains: function () { return false; },
      toggle: function () {}
    };
    // escapeHtml 依赖 textContent → innerHTML 的转义语义（渲染器就是靠 DOM 转义的）
    let text = '';
    Object.defineProperty(node, 'textContent', {
      get: function () { return text; },
      set: function (v) { text = String(v); }
    });
    Object.defineProperty(node, 'innerHTML', {
      get: function () { return text; },
      set: function (v) { text = String(v); }
    });
    els.push(node);
    return node;
  }
  const document = {
    documentElement: el('html'), head: el('head'), body: el('body'),
    readyState: 'loading', createElement: el,
    createTextNode: function (t) { return { nodeType: 3, nodeValue: String(t), textContent: String(t) }; },
    createDocumentFragment: function () { return el('fragment'); },
    getElementById: function () { return null; },
    querySelector: function () { return null; }, querySelectorAll: function () { return []; },
    addEventListener: function () {}, removeEventListener: function () {},
    execCommand: function () { return false; }, cookie: ''
  };
  return {
    document: document,
    addEventListener: function () {}, removeEventListener: function () {},
    matchMedia: function () { return { matches: false, addEventListener: function () {}, removeEventListener: function () {} }; },
    innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0, devicePixelRatio: 1,
    requestAnimationFrame: function (cb) { return setTimeout(cb, 0); },
    cancelAnimationFrame: function () {},
    getComputedStyle: function () { return { fontSize: '14px', fontFamily: 'monospace' }; },
    location: { href: 'http://localhost/', search: '', hash: '' },
    localStorage: (function () {
      const map = {};
      return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
        setItem: function (k, v) { map[k] = String(v); },
        removeItem: function (k) { delete map[k]; },
        clear: function () {}, key: function () { return null; }
      };
    })(),
    MD_SYNTAX_RULES: {},
    console: console
  };
}

let render = null;
try {
  const bundle = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
  const tailIdx = bundle.lastIndexOf('})();');
  if (tailIdx < 0) throw new Error('js/app.js 未见 IIFE 收尾');
  // 在 IIFE 收尾前把 builtinMarkdown 挂到 window 上（只改内存字符串，不动源文件）
  const patched = bundle.slice(0, tailIdx) + 'window.__TEST_RENDER__ = builtinMarkdown;\n' + bundle.slice(tailIdx);
  const win = makeWindowStub();
  const fn = new Function('window', 'document', 'localStorage', 'navigator', 'location', 'history',
    'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle',
    'setTimeout', 'clearTimeout', 'alert', 'fetch', patched);
  fn(win, win.document, win.localStorage, { userAgent: 'node' },
    { href: 'http://localhost/', search: '', hash: '', pathname: '/' },
    { replaceState: function () {}, pushState: function () {} },
    function () { return { matches: false, addEventListener: function () {}, removeEventListener: function () {} }; },
    function (cb) { return setTimeout(cb, 0); }, function () {},
    function () { return { fontSize: '14px', fontFamily: 'monospace' }; },
    setTimeout, clearTimeout, function () {}, function () { return Promise.reject(new Error('no net')); });
  if (typeof win.__TEST_RENDER__ !== 'function') throw new Error('未能导出 builtinMarkdown');
  render = function (text) { return win.__TEST_RENDER__(text, 0); };
} catch (e) {
  console.error('  ! 渲染器抽取失败（第 5 段跳过）：' + e.message);
  failures++;
}

if (typeof render === 'function') {
  // 表格前必须有块边界，否则会被并进上一段（这正是 computeInsertPadding 补空行的理由）
  const html = render('前言段落\n\n' + api.tableGridToLines(g0).join('\n') + '\n\n后记段落');
  ok(/<table[\s>]/.test(html), '空白表格源码渲染出 <table>');
  ok(/<th[\s>]/.test(html), '有表头单元格');
  ok(/<td[\s>]/.test(html), '有数据单元格');
  const cols = (html.match(/<th[\s>]/g) || []).length;
  eq(cols, 3, '渲染出的表头是 3 列（与面板一致）');
  ok(html.indexOf('</table>') > 0 && html.indexOf('</table>') < html.indexOf('后记段落'),
    '表格没有吞掉后面的段落');

  // 含 | 的单元格：渲染后仍然只有 3 列（说明 \| 真的被当内容）
  const htmlPipe = render('前言段落\n\n' + pipeLines.join('\n'));
  eq((htmlPipe.match(/<td[\s>]/g) || []).length, 3, '含 | 的单元格渲染后仍是 3 列（没被切成 4 列）');
  if (process.env.DBG_PIPE) console.log('PIPE_HTML=' + JSON.stringify(htmlPipe.slice(0, 900)));
  ok(htmlPipe.indexOf('a\\|b') >= 0, '单元格文字里的 | 原样显示（渲染器不会把 \| 吃掉）');

  // 含内联记号（* _ ` ~）的格子：落盘走 HTML 实体，渲染后显示原文而不是格式
  let gText = api.blankTableGrid();
  gText = api.applyInsertTableOp(gText, { type: 'set-cell', row: 0, col: 0, text: 'a|b*c' }).grid;
  const textLines = api.tableGridToLines(gText);
  const htmlText = render('前言段落\n\n' + textLines.join('\n'));
  ok(htmlText.indexOf('a' + String.fromCharCode(92) + '|b&#42;c') >= 0, '含 * 的格子渲染成字面 a|b*c（不当成斜体）', htmlText.slice(0, 300));
  ok(textLines[2].indexOf('&#42;') >= 0, '含内联记号时落盘用 HTML 实体写法');

  // 两列对齐表格：渲染后仍 2 列，且对齐样式可辨（这里只验列数，样式由 CSS 决定）
  const htmlAlign = render('前言段落\n\n' + api.tableGridToLines({ header: ['a', 'b'], rows: [['1', '2']], align: ['center', 'right'] }).join('\n'));
  eq((htmlAlign.match(/<th[\s>]/g) || []).length, 2, '对齐表格渲染出 2 列表头');

  // 加列之后再渲染：列数跟着变
  const g2 = api.applyInsertTableOp(g0, { type: 'add-col', index: 3 }).grid;
  const html2 = render('前言段落\n\n' + api.tableGridToLines(g2).join('\n'));
  eq((html2.match(/<th[\s>]/g) || []).length, 4, '加一列后渲染出 4 列表头');
}

// ---------- 6) 面板里看不到源码（结构断言） ----------
console.log('\n[6] 面板结构：对用户隐藏源码');
ok(/function buildInsertTableEditor\(ctx, wrap\)/.test(blockSrc), '存在 buildInsertTableEditor');
const editorSrc = sliceFunction(blockSrc, 'buildInsertTableEditor');
ok(!/textarea/.test(editorSrc), '表格面板里没有 textarea（不暴露源码）');
ok(/class(Name)? = 'insert-table-panel'/.test(editorSrc), '面板容器类名存在');
ok(/'insert-table-cell'/.test(editorSrc), '单元格用 input.insert-table-cell');
ok(!/contenteditable/.test(editorSrc), '不用 contenteditable（避免富文本残留）');
// startInsertEditor 里表格分支不建 textarea
const startSrc = sliceFunction(blockSrc, 'startInsertEditor');
ok(/kind === 'table'[\s\S]{0,200}buildInsertTableEditor\(ctx, wrap\)/.test(startSrc),
  'startInsertEditor 在 kind=table 时走可视化面板');
ok(/tableGridToLines\(grid\)/.test(startSrc), 'commit 用 tableGridToLines(grid) 生成源码');
ok(/tableEditor\.flush\(\)/.test(startSrc), 'commit 前先 flush（不依赖失焦顺序）');

// CSS 钩子：面板样式必须存在，否则「渲染格式呈现」无从谈起
['.insert-table-panel', '.insert-table-cell', '.insert-table-cell.is-header', '.insert-table-tool',
  '.insert-table-addrow', '.insert-table-addcol', '.insert-table-status'].forEach(function (sel) {
  ok(cssSrc.indexOf(sel) >= 0, 'CSS 钩子存在：' + sel);
});
// 列多时要能横向滚动，而且不能把插入框撑破
ok(/\.insert-table-scroll \{[^}]*overflow-x: auto/.test(cssSrc), '表格区可横向滚动（列多时不撑破布局）');
// 表头灰底：一眼看出「这是渲染后的表格」
ok(/\.insert-table-cell\.is-header \{[^}]*background:/.test(cssSrc), '表头单元格有底色（渲染样式）');

// ------------------------------------------------------------
// v1.1.36：单元格就地编辑里的结构增删控件（加行/删行、加列/删列）
// 与 v1.1.33 面板同源：同一套 ＋ / － 符号与「危险动作 is-danger + 置灰」口径。
// ------------------------------------------------------------
const cellsSrc = sliceFunction(blockSrc, 'startEditTableCells');
const structSrc = sliceFunction(blockSrc, 'applyTableStructOp');
ok(/applyTableStructOp\s*\(/.test(cellsSrc), '单元格编辑接到 applyTableStructOp（不另写一套行列运算）');
ok(/table-edit-colbar/.test(cellsSrc), '有列头 ＋/－ 行（.table-edit-colbar）');
ok(/table-edit-rowops/.test(cellsSrc), '每行有行尾 ＋/－（.table-edit-rowops）');
ok(/table-edit-addrow/.test(cellsSrc), '底部有「＋ 加行 / ＋ 加列」行');
ok(/'＋'/.test(cellsSrc) && /'－'/.test(cellsSrc), '符号与插入表格面板一致：＋ / －');
ok(/colSpan = cols \+ 1/.test(cellsSrc), '「加行」行横跨整表（含行尾控件列）');
ok(/cols <= 1/.test(cellsSrc) && /rowCount <= 1/.test(cellsSrc), '只剩一行 / 一列时删除按钮置灰');
// 结构操作只能写一次源码（撤销栈只有 20 步，DOM 单改会在重渲染后消失）
ok((cellsSrc.match(/applySourceChange\(/g) || []).length === 2,
  '结构操作与保存各只有一处 applySourceChange');
ok(/function doStructOp\(kind, index\)[\s\S]{0,400}applySourceChange\(res\.lines\.join/.test(cellsSrc),
  '结构变化走 applySourceChange(res.lines.join(...))');
ok(/res\.error\) \{ toast\(res\.error\); return; \}/.test(cellsSrc), '被拒绝时留在编辑态并 toast 原因');
ok(/startEditTableCells\(nextTable, res\.focus\)/.test(cellsSrc), '结构变化后按行号重进编辑并把焦点落到新格');
// 文档捕获阶段的 pointerdown：控件与表格内部都不能算「点了表格外」
ok(/table\.contains\(t\)\) return;/.test(cellsSrc), '点表格内部不算「点表格外」（含新控件）');
ok(/pointerdown[\s\S]{0,200}preventDefault\(\)[\s\S]{0,80}stopPropagation\(\)/.test(cellsSrc),
  '控件 pointerdown 拦住冒泡，避免立刻保存退出');
// 空格子必须能进编辑（结构操作造出来的就是空格子）
ok(!/if \(!pad\.value\.trim\(\)\) \{\s*bail = true/.test(cellsSrc),
  '空格子不再退回源码编辑（结构操作后能接着填）');
// 纯函数侧的硬约束
ok(/表格至少要保留一列/.test(structSrc) && /表格至少要保留一行数据行/.test(structSrc),
  '拒绝删最后一列 / 最后一行数据行，且给出原因');
ok(/ln === sepLine \? sepTextFor/.test(structSrc), '加列时分隔行沿用相邻对齐标记（表头/分隔行/数据行同步）');
ok(!/sanitizeTableCell\(/.test(structSrc), '结构操作不改写既有格文本（格式与转义逐字节保留）');

// CSS 钩子
['.table-edit-colbar', '.table-edit-colops', '.table-edit-rowops', '.table-edit-addrow',
  '.table-edit-tool', '.table-edit-corner'].forEach(function (sel) {
  ok(cssSrc.indexOf(sel) >= 0, 'CSS 钩子存在：' + sel);
});
ok(/\.table-edit-tool:disabled \{[^}]*opacity/.test(cssSrc), '置灰按钮有视觉反馈');
ok(/\.markdown-body table td\.is-cell-editing[^{]*\{[^}]*min-width/.test(cssSrc),
  '编辑态空格子有最小宽度（空格子仍可点进去）');

// v1.1.37 修复：排版（控件格不能自己变 flex 容器）+ 「不改就保存把首列清空」的根因
ok(!/style\.display\s*=\s*'\s*(?:flex|grid)'/.test(cellsSrc) && !/style\.flexDirection/.test(cellsSrc),
  '不给 th/td 控件格写内联 flex（否则退出表格布局、整行错位）');
ok(/structOps\(\[/.test(cellsSrc), '行尾与列头控件都经 structOps() 包装');
// 角格必须追加在最后：行尾 ＋/－ 在表格最右，列头角格放最左会整体错一列
ok(/corner\.textContent = '#';\s*colbar\.appendChild\(corner\)/.test(cellsSrc),
  '角格追加在列头末尾（与行尾控件同列）');
ok(/function directTextNodes\(el\)/.test(cellsSrc), '有直属文本节点收集函数');
ok(!/else if \(ch\.nodeType === 1 && String\(ch\.tagName\)\.toUpperCase\(\) !== 'BR'\) walk\(ch\)/.test(cellsSrc),
  '不再递归收集格内文本节点（否则 <strong> 里的节点被当 host，保存即清空该格）');
// CSS 侧的对应约束
ok(/\.table-edit-ops \{[^}]*display: flex/.test(cssSrc), 'flex 只加在内层 .table-edit-ops 上');
ok(!/\.table-edit-colops[^{]*\{[^}]*display: flex/.test(cssSrc), '.table-edit-colops 不是 flex 容器');
ok(!/\.table-edit-rowops[^{]*\{[^}]*display: flex/.test(cssSrc), '.table-edit-rowops 不是 flex 容器');

console.log('\n' + (failures === 0 ? '  ✓ 共 ' + checks + ' 项断言，失败 0 项' : '  ✗ 共 ' + checks + ' 项断言，失败 ' + failures + ' 项'));
process.exit(failures === 0 ? 0 : 1);
