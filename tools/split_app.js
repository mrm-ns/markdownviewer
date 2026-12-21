/* ============================================================
 * 拆分工具：把 js/app.js 的顶层单元搬到指定模块
 *
 * 为什么需要工具而不是手工搬：
 *   js/app.js 有 6731 行 / 232 个顶层单元，其中 2 个函数名重复
 *   （resolveWorkspacePath、scrollToAnchor —— 历史遗留的死代码副本）。
 *   手工复制粘贴极易漏行、错行、把注释归错单元。
 *
 * 本工具的核心保证（每次搬完立刻验证）：
 *   1. 无损：所有单元按顺序拼接后的「非空行序列」与原文件逐行一致；
 *   2. 零改动：每个单元的 SHA-256 搬运前后不变（只搬家、不改逻辑）；
 *   3. 全覆盖：232 个单元覆盖全部 6731 行，没有一行落在单元之外。
 *
 * 用法：
 *   node tools/split_app.js --list              列出全部单元
 *   node tools/split_app.js --verify            校验当前 js/ 目录整体无损
 *   node tools/split_app.js --move <模块名> <单元名...>
 *
 * 单元名可用 "@<行号>" 形式指定，用于重名函数（如 @1240）。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'js', 'app.js');
const UNITS_FILE = path.join(__dirname, 'units.json');

const TOP_RE = /^  (?:async\s+)?function [A-Za-z_$][\w$]*\s*\(/;
const DECL_RE = /^  (?:const|let|var) [A-Za-z_$][\w$]*/;

// 语言高亮子配置：它们是既有的独立模块，不属于 js/app.js 的拆分范围，
// 比对时必须排除，否则会被当成「多出来的单元」误报。
const LANG_FILES = new Set([
  'bash.js', 'ini.js', 'conf.js', 'keepalived.js', 'python.js', 'javascript.js',
  'json.js', 'yaml.js', 'nginx.js', 'xml.js', 'dockerfile.js', 'promql.js',
  'apache.js', 'text.js', 'sql.js'
]);

function readLines(file) {
  return fs.readFileSync(file, 'utf8').split('\n').map(function (l) { return l.replace(/\r$/, ''); });
}

function sha256(s) {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

// 单元划分：顶层声明 + 其紧邻的前导注释（属于它自己），
// 尾随空行留给下一个单元，避免注释被上一个函数吞掉。
//
// 重要：前导注释只吃「注释行」，遇到另一个顶层声明就立刻停。
// 否则像
//     let md = null;
//     function initMarkdown() {   ← 中间没有空行
// 这种相邻声明会把下一个声明吞进上一个单元，导致比对时哈希不符（踩过）。
function buildUnits(lines) {
  const tops = [];
  lines.forEach(function (l, i) {
    if (TOP_RE.test(l) || DECL_RE.test(l)) tops.push(i);
  });
  const topSet = new Set(tops);
  function leadingComments(idx) {
    let s = idx;
    while (s - 1 >= 0) {
      if (topSet.has(s - 1)) break; // 上一条是声明本身，不是注释
      const t = lines[s - 1].trim();
      if (t === '') break;
      if (/^(\/\/|\/\*|\*)/.test(t)) { s--; continue; }
      break;
    }
    return s;
  }
  const units = [];
  units.push({
    name: '<<HEADER>>',
    kind: 'header',
    start: 0,
    end: leadingComments(tops[0]),
  });
  tops.forEach(function (line, k) {
    const m = lines[line].match(/^  (?:async\s+)?function ([A-Za-z_$][\w$]*)\s*\(/) ||
              lines[line].match(/^  (?:const|let|var) ([A-Za-z_$][\w$]*)/);
    units.push({
      name: m ? m[1] : '?',
      kind: TOP_RE.test(lines[line]) ? 'function' : 'decl',
      start: leadingComments(line),
      end: k + 1 < tops.length ? leadingComments(tops[k + 1]) : lines.length,
    });
  });
  units.forEach(function (u) { u.lines = u.end - u.start; u.text = null; });
  return units;
}

function attachText(units, lines) {
  units.forEach(function (u) { u.text = lines.slice(u.start, u.end).join('\n'); });
}

// 无损校验：按顺序拼接所有单元的非空行，必须与原文件逐行一致
function verifyLossless(lines, units) {
  const seqOf = function (arr) { return arr.filter(function (l) { return l.trim() !== ''; }); };
  const orig = seqOf(lines);
  const rebuilt = [];
  units.forEach(function (u) {
    seqOf(lines.slice(u.start, u.end)).forEach(function (l) { rebuilt.push(l); });
  });
  if (orig.length !== rebuilt.length) {
    return { ok: false, reason: '非空行数不同: 原文 ' + orig.length + ' vs 单元 ' + rebuilt.length };
  }
  for (let i = 0; i < orig.length; i++) {
    if (orig[i] !== rebuilt[i]) {
      return { ok: false, reason: '第 ' + i + ' 行不同\n  原: ' + orig[i] + '\n  拼: ' + rebuilt[i] };
    }
  }
  // 覆盖检查
  const covered = new Array(lines.length).fill(false);
  units.forEach(function (u) { for (let i = u.start; i < u.end; i++) covered[i] = true; });
  for (let i = 0; i < lines.length; i++) {
    if (!covered[i]) return { ok: false, reason: '第 ' + (i + 1) + ' 行未被任何单元覆盖: ' + lines[i] };
  }
  return { ok: true };
}

function cmdList() {
  const lines = readLines(APP);
  const units = buildUnits(lines);
  attachText(units, lines);
  console.log('单元总数: ' + units.length + '（覆盖 ' + lines.length + ' 行）');
  units.forEach(function (u, i) {
    console.log('  ' + String(i).padStart(3) + '.  L' + String(u.start + 1).padStart(5) + '-' + String(u.end).padEnd(5) +
      '  ' + String(u.lines).padStart(4) + ' 行  ' + u.name);
  });
}

function cmdVerify() {
  const files = fs.readdirSync(path.join(ROOT, 'js')).filter(function (f) { return f.endsWith('.js'); });
  console.log('js/ 目录下的文件: ' + files.length);
  let total = 0;
  files.forEach(function (f) {
    const n = readLines(path.join(ROOT, 'js', f)).length;
    total += n;
    console.log('  ' + f.padEnd(24) + n + ' 行');
  });
  console.log('  合计 ' + total + ' 行');
}

// 生成基线清单：记录每个单元的 SHA-256，用于拆分过程中随时比对
function cmdSnapshot() {
  const lines = readLines(APP);
  const units = buildUnits(lines);
  attachText(units, lines);
  const v = verifyLossless(lines, units);
  if (!v.ok) { console.log('无损校验失败: ' + v.reason); process.exitCode = 1; return; }
  const manifest = units.map(function (u) {
    return { name: u.name, kind: u.kind, start: u.start + 1, end: u.end, lines: u.lines, sha: sha256(u.text) };
  });
  fs.writeFileSync(UNITS_FILE, JSON.stringify(manifest, null, 1), 'utf8');
  console.log('\u2713 已生成基线 ' + UNITS_FILE);
  console.log('  单元 ' + manifest.length + ' 个，无损校验通过，覆盖 ' + lines.length + ' 行');
}

// 核心校验：把 src/ 片段拼接起来，与「拆分前的原始 app.js」比对。
//
// 为什么以原文件为准而不是比对单元哈希：
//   单元边界取决于「前导注释归属」这类启发式，两处顶层声明之间没有空行时
//   （例如 `let md = null;` 紧跟 `function initMarkdown()`）边界会漂移，
//   产生假警报。直接比对「拼接产物 vs 原始文件」才可靠。
//
// 两种校验口径（自动判定）：
//   A. 纯搬家（只切分文件、未改任何逻辑）：拼接结果应与原文件**逐行一致**。
//   B. 含重构（例如 bindEvents 拆成 7 个子函数）：原文件的非空行必须**全部保留且顺序不变**，
//      只允许新增结构行（函数签名 / 注释 / 调度调用），不允许丢失或改写原有行。
//      此时用「子序列包含」判定，并报告被替换的 bindEvents 原签名行。
//
// 原始文件来源：backup/_orig_check/js/app.js（从拆分前的版本备份解压得到）。
// 解析比对基线，返回「js/app.js 内容的文件路径」；找不到返回 null。
// 支持两种来源：
//   1. --baseline <zip>   直接从备份 zip 里读出 js/app.js（无需解压）
//   2. 默认               backup/_orig_check/js/app.js（传统用法，已解压的目录）
function resolveBaseline() {
  const idx = process.argv.indexOf('--baseline');
  const spec = idx >= 0 ? process.argv[idx + 1] : null;
  if (!spec) {
    const p = path.join(ROOT, 'backup', '_orig_check', 'js', 'app.js');
    return fs.existsSync(p) ? p : null;
  }
  const abs = path.isAbsolute(spec) ? spec : path.join(ROOT, spec);
  if (!fs.existsSync(abs)) return null;
  // zip：解出 js/app.js 到临时文件后再读
  if (/\.zip$/i.test(abs)) {
    const os = require('os');
    const tmp = path.join(os.tmpdir(), 'md_baseline_' + process.pid + '.js');
    // 用 PowerShell 解压（项目不引入第三方 zip 库；Windows 自带 Expand-Archive）
    const r = require('child_process').spawnSync('powershell', [
      '-NoProfile', '-Command',
      "Expand-Archive -LiteralPath '" + abs.replace(/'/g, "''") + "' -DestinationPath '" +
      path.join(os.tmpdir(), 'md_baseline_' + process.pid) + "' -Force"
    ], { stdio: 'ignore' });
    const extracted = path.join(os.tmpdir(), 'md_baseline_' + process.pid, 'js', 'app.js');
    if (r.status === 0 && fs.existsSync(extracted)) {
      fs.copyFileSync(extracted, tmp);
      try { fs.rmSync(path.dirname(extracted), { recursive: true, force: true }); } catch (e) { /* 清理失败不影响结果 */ }
      return tmp;
    }
    return null;
  }
  return abs;   // 直接给的 .js 文件
}

function cmdCheckAll() {
  const frags = fs.existsSync(SRC_DIR)
    ? fs.readdirSync(SRC_DIR).filter(function (f) { return f.endsWith('.js'); }).sort()
    : [];
  if (!frags.length) { console.log('src/ 下没有片段'); process.exitCode = 1; return; }
  const parts = frags.map(function (f) {
    return fs.readFileSync(path.join(SRC_DIR, f), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  });
  const bundled = parts.join('\n') + '\n';
  // 基线可以是解压出来的目录，也可以直接指一个 zip（--baseline 指定；默认 v1.0.72）。
  // 允许换基线是为了让校验聚焦「本次改动」：项目已经改了多个版本后，
  // 拿最早的 v1.0.72 当基线会把历次有意修改都报成「找不到」，噪声淹没真问题。
  const origPath = resolveBaseline();
  if (!origPath) {
    console.log('找不到原始文件基线。');
    console.log('默认位置: backup/_orig_check/js/app.js');
    console.log('（从拆分前的备份解压得到，例如 Expand-Archive backup/markdown-viewer-v1.0.72.zip）');
    console.log('也可以直接指定 zip: node tools/split_app.js --checkall --baseline backup/markdown-viewer-v1.1.08.zip');
    process.exitCode = 1;
    return;
  }
  const orig = fs.readFileSync(origPath, 'utf8').replace(/\r\n/g, '\n');
  const ne = function (s) { return s.split('\n').filter(function (l) { return l.trim() !== ''; }); };
  const a = ne(orig), b = ne(bundled);
  console.log('  片段数: ' + frags.length + '（拼接后 ' + bundled.split('\n').length + ' 行）');
  console.log('  原始文件: ' + orig.split('\n').length + ' 行，非空 ' + a.length);
  console.log('  拼接产物: 非空 ' + b.length);

  // 口径 A：逐行一致
  if (a.length === b.length) {
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        console.log('  \u2717 \u7B2C ' + i + ' \u4E2A\u975E\u7A7A\u884C\u4E0D\u540C:');
        console.log('    \u539F\u59CB: ' + a[i].slice(0, 110));
        console.log('    \u62FC\u63A5: ' + b[i].slice(0, 110));
        process.exitCode = 1;
        return;
      }
    }
    console.log('  \u2713 \u4E0E\u62C6\u5206\u524D\u539F\u59CB\u6587\u4EF6\u9010\u884C\u4E00\u81F4\uFF08' + a.length + ' \u975E\u7A7A\u884C\uFF0C\u96F6\u6539\u52A8\uFF09');
    return;
  }

  // 口径 B：原文件非空行必须是拼接结果的「顺序子序列」（允许新增结构行）
  console.log('  \u975E\u7A7A\u884C\u6570\u4E0D\u540C\uFF08' + a.length + ' \u2192 ' + b.length + '\uFF0C\u65B0\u589E ' + (b.length - a.length) + ' \u884C\uFF09\uFF0C\u6309\u300C\u539F\u5185\u5BB9\u5B8C\u6574\u4FDD\u7559\u300D\u6821\u9A8C\uFF1A');
  // 匹配窗口：原先是写死的 60 行，太小 —— 一次改动若新增了超过 60 行的新代码
  // （例如 v1.1.04 新增的水印 logo 区块），基线行就会落在窗口之外，匹配失败后不同步。
  // 改为「产物比基线多出的行数 + 余量」。
  const lookahead = Math.max(60, (b.length - a.length) + 200);
  // 判定「某行是否真的消失了」时，用整篇 b 的集合来查，而不是只看窗口内 ——
  // 否则一次「删除/改写了一行」会让指针错位，后面每一行都被误报为找不到
  // （曾一次报出 3236 行，其中 98% 是错位误报）。
  const bSet = new Set(b);
  let i = 0, j = 0;
  const unmatched = [];   // { line, srcIdx }：srcIdx 是该行在原始文件里的下标
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    let k = j + 1, found = -1;
    while (k < b.length && k < j + lookahead) { if (b[k] === a[i]) { found = k; break; } k++; }
    if (found < 0) {
      // 窗口内找不到：只有在整篇产物里都没有这一行时，才算是「真的缺了」；
      // 否则说明只是被后面的内容挤开了，靠指针同步纠正即可，不计入差异。
      if (!bSet.has(a[i])) unmatched.push({ line: a[i], srcIdx: i });
      i++;
    } else { j = found; }
  }
  while (i < a.length) {
    if (!bSet.has(a[i])) unmatched.push({ line: a[i], srcIdx: i });
    i++;
  }
  // 版本号行是唯一「允许被改写」的行（发布时必然要从旧版本号改成新版本号）。
  // 把它从差异里剔除，但要求「拼接结果里确实存在一行同结构的版本号行」。
  const isVersionLine = function (l) { return /离线渲染器已启用\s*\(v[\d.]+\)/.test(l); };
  // 已修复的缺陷行：这些是历史上写死、后被有意替换掉的行（保留清单，便于审计每次放行的改动）。
  //   - 右键菜单定位写死 innerHeight - 120 → 改为 clampMenuIntoViewport 按实测高度夹取（v1.1.0）
  //   - 「删除」误用 hasBlockTarget 判据 → 拆成独立的 canDelete，
  //     否则非 Markdown 文件的「复制 / 编辑」会跟着一起消失（v1.1.0）
  const KNOWN_FIXED = [
    // v1.1.41 代码块工具条观感：这两行是 v1.1.40 的原样被有意替换 ——
    //   · 复制按钮去掉 📋 emoji（纯文字「复制」，图标不美观）；
    //   · 折行按钮去掉 is-on 强调色（配色改成和复制一样，删掉整行 toggle）。
    /^\s{4}if \(btn\.classList\) btn\.classList\.toggle\('is-on', on\);$/,
    /^\s{4}const copyBtn = makeCodeToolbarBtn\('copy', '📋 复制'\);$/,
    // v1.1.40：settings / loadSettings 末尾追加 codeWrap（代码块自动折行），
    // 原来的「最后一个字段」行尾补逗号 —— 内容一字未动。
    /^\s{6}editMode: 'block'$/,
    /^\s{10}editMode: normalizeEditMode\(parsed\.editMode\)$/,
    // v1.1.40 外部链接 BUG 修复（BUG.md：新窗口打开后本窗口也被导航）：
    //   noopener 下 window.open 恒返回 null，`if (!opened) location.href = href`
    //   等于每次点击都把当前页面跳走。这 4 行被整段替换成「只 window.open、不读返回值」。
    /^\s{12}\/\/ noopener\/noreferrer：不把本页 window 交给目标页（安全），且不发送 Referer$/,
    /^\s{12}const opened = window\.open\(href, '_blank', 'noopener,noreferrer'\);$/,
    /^\s{12}\/\/ 弹窗被拦截时的兜底：退化为当前窗口打开，避免「点了没反应」$/,
    /^\s{12}if \(!opened\) window\.location\.href = href;$/,
    // v1.1.39：弹层状态变量随骨架抽取消掉「只服务重命名」的旧名
    /^\s{2}let renameDialogOpen = false;$/,
    // v1.1.39：缓存快照多存一份空目录（否则快照模式重启后新建的空文件夹消失）
    /^\s{4}const snapshot = \{ files: \[\], images: \[\], savedAt: Date\.now\(\) \};$/,
    /'top:' \+ Math\.min\(y, window\.innerHeight - 120\) \+ 'px;' \+/,
    /\/\/ 空白处右键（hasBlockTarget=false）没有块可删，不渲染；整份代码文件也不提供/,
    /const deleteHtml = o\.hasBlockTarget/,
    /hasBlockTarget: canDeleteBlock,/,
    // IIFE 启动尾部（DOMContentLoaded → init）：拆分后随 init 一起移到
    // src/60-ui-init.js 末尾，内容未改，逐行比对会当成差异。
    /^\s{2}if \(document\.readyState === 'loading'\) \{$/,
    /^\s{4}document\.addEventListener\('DOMContentLoaded', init\);$/,
    /^\s{2}\} else \{$/,
    /^\s{4}init\(\);$/,
    /^\s{2}\}$/,          // 上面那个 else 块的收尾大括号
    // v1.1.01 图片背景（新增功能，替换了 3 行原样）：
    //   - state.settings 拆成多行以加入 imageBackground / imageBackgroundColor
    //   - 导出 HTML 的 img 规则加上背景色与内边距
    //     （基线里有两行内容相同：导出 HTML 与 PDF CSS 各一处；
    //      只改了导出 HTML 那处，PDF 那处保持原样 —— 白底页面无需处理）
    //   - loadSettings 里补 inlineCodeSize 后的逗号（为追加新字段）
    /^\s{4}settings: \{ textSize: 16, codeSize: 13\.5, inlineCodeSize: 12 \},$/,
    /^\s{6}'\.markdown-body img \{ max-width: 100%; height: auto; border-radius: 4px; \}',$/,
    /^\s{12}inlineCodeSize: Number\(parsed\.inlineCodeSize\) \|\| 12$/,
    // v1.1.46 界面视觉整理：导出 HTML 的标题节奏与阅读界面同步（上方留白恒大于下方），
    // 原来的 6 行 h1–h6 规则被有意替换。PDF 那份（buildPdfCss）用的是另一套写法
    // （scaled(n) + C.pdfHeading），不受影响、仍是原样。
    /^\s{6}'\.markdown-body h[1-6] \{ font-size: [0-9.]+em; margin: [0-9.]+em 0; \}',$/,
    /^\s{6}'\.markdown-body h6 \{ font-size: 0\.85em; margin: 2\.33em 0; color: var\(--muted\); \}',$/,
    // v1.1.04 PDF 水印 logo：这些行都因「加装 logo 水印」被有意改写/移位
    //   - inlineImagesForExport 上方插入 loadPdfLogo/downscaleLogoBlob 新区块，
    //     其后的注释与函数签名行位置变化
    //   - buildPdfCss 里加了两条 .pdf-logo 规则，标题不跨页那两行的注释改了措辞
    //   - buildPdfDocumentHtml 多接一个 logoDataUrl 参数并输出 .pdf-logo 节点
    //   - 两个调用点（导出、预览）外面多包一层 loadPdfLogo 回调，整段缩进+2
    /^\s{2}\/\/ 导出前把 blob:\/相对路径 图片内联为 data URL/,
    /^\s{6}\/\* prince 专用：标题避免跨页 \*\/$/,
    /^\s{6}'h1, h2, h3, h4, h5, h6 \{ page-break-after: avoid; \}'$/,
    /^\s{2}\/\/ 完整独立 HTML 文档（导出给 prince 的/,
    /^\s{2}function buildPdfDocumentHtml\(bodyHtml, title, layout, colors\) \{$/,
    // v1.1.06 水印 logo 定位修复：
    //   - body 规则加 padding（= @page 页边距）+ position:relative + box-sizing，
    //     让 logo 的定位基准落在「内容区/留白区」分界线上（见 AGENTS.md §6.16）
    //   - .pdf-logo 的 top/right 由 0 改为 top:2mm right:0
    /^\s{6}'body \{ margin: 0; padding: 0; background: ' \+ C\.pdfPageBg \+ '; color: ' \+ C\.pdfText \+ '; \}',$/,
    // v1.1.22 锚点宽容匹配：`if (!pathPart) return;`（纯页内锚点一律交回浏览器）
    // 改为「精确 id 命中才交回浏览器，否则先试 findAnchorElement 的宽容匹配」，
    // 原行被有意替换（见 AGENTS.md §6.21）
    /^\s{10}if \(!pathPart\) return;$/,
    // v1.1.24 链接开关拆成两个（外部链接 / 工作区文档链接）：
    //   - state.settings 与 loadSettings 追加 openInternalLinksInNewTab，原 last 字段行补逗号
    //   - 唯一的开关 id 改为 open-external-links-new-tab-toggle（两个开关各一个 id）
    //   - 绑定处的注释与点击处理里的注释同步改成「外部链接」
    // 这些都是「为加第二个开关而有意改写」的原行，行为本身未变。
    /^\s{6}\/\/ 正文里的外部链接是否在新窗口打开。$/,
    /^\s{6}openLinksInNewTab: false$/,
    /^\s{10}openLinksInNewTab: parsed\.openLinksInNewTab === true$/,
    /^\s{4}const openLinksToggle = document\.getElementById\('open-links-new-tab-toggle'\);$/,
    /^\s{4}\/\/ 外部链接是否在新窗口打开：纯行为开关，不需要重渲染 ——$/,
    /^\s{10}\/\/ 「设置 → 链接在新窗口打开」开启时，用 window\.open 在新窗口打开。$/,
    // v1.1.26 编辑模式（分块 / 整页）：settings 与 loadSettings 的**末尾**追加 editMode，
    //   于是原先的「最后一个字段」补了逗号 —— 原文一字未动，只是行尾多了 `,`。
    /^\s{6}openInternalLinksInNewTab: false$/,
    /^\s{10}openInternalLinksInNewTab: parsed\.openInternalLinksInNewTab === true$/,
    // v1.1.28 主题槽：「一键深色（v1.1.25）」那两行注释随 toggleDarkMode 语义改写而更新
    //   （现在不是「只翻转 isDark」，而是应用另一个主题槽里的主题），原措辞已不成立。
    /^\s{2}\/\/ ---------- 一键深色（v1\.1\.25） ----------$/,
    /^\s{2}\/\/ 只翻转 isDark（不动配色方案），等价于主题抽屉里的那个复选框，但一次点击完成。$/,
    // v1.1.31：startEditForTarget 上方「两种编辑面」注释里的函数名清单，startEditTable → startEditTableCells
    /^\s{2}\/\/     startEditTextElement \/ startEditCodeBlock \/ startEditTable \/ startEditCodeFile，\*\*失焦即保存\*\*；$/,
    // v1.1.42 回收站：state 的**最后一个字段** lastInsertLang 追加了逗号（后面加了
    // trashEntries / trashView 两个字段），该行内容一字未动 —— 与原口径一致。
    /^\s{4}lastInsertLang: '' \/\/ 上次插入代码块时填写的语言（下次插入默认沿用）$/,
    // v1.1.43 复制忽略 shell 提示符：复制按钮 title 的措辞改了（说明 bash 块会剥掉「$ 」），
    // 属于「用户可见文案」的有意变更，行为（读 code.textContent）不变。
    /^\s{4}copyBtn\.title = '复制这段代码（读 code\.textContent，与源码逐字节一致）';$/,
    // v1.1.43 复制改走 copyCodeTextFor(codeEl)：原来直接抄 codeEl.textContent，
    // 现在先按语言决定是否剥掉列 0 的「$ 」提示符（非 bash 语言仍逐字节原样）。
    /^\s{8}copyTextToClipboard\(codeEl\.textContent\);$/,
    // v1.1.43 Esc 层栈：这两行是**模块级**的旧 Esc 兜底监听（在 startInsertEditor 之外，
    // 不属于任何函数区间），整段删除 —— 合并进 10-core-util 的 layerStack 唯一监听。
    /^\s{2}document\.addEventListener\('keydown', function \(e\) \{$/,
    /^\s{4}if \(e\.key === 'Escape' && activeInsertEditor\) activeInsertEditor\.cancel\(\);$/,
    // v1.1.43 Esc 层栈：弹层骨架上方那段「Esc 挂在 document 捕获阶段」的注释已不成立
    // （现在统一由 layerStack 分发），两行注释被有意改写。
    /^\s{2}\/\/ Esc 挂在 document \*\*捕获阶段\*\*并 stopPropagation：一次 Esc 只关最上面这一层$/,
    /^\s{2}\/\/ （抽屉 \/ 灯箱 \/ 正文菜单的 Esc 处理器各自挂在 document 冒泡阶段，不会再跟着响）。$/,
    /^\s{2}\/\/ Esc 在 document 捕获阶段收口并 stopPropagation：一次 Esc 只关最上面这一层$/,
  ];
  // 整函数重写的白名单：当一次修改是「整段重写」某个函数而不是改几行时，
  // 逐行白名单会膨胀到几十条、失去审计意义。这里按「函数体范围」放行：
  // 只要差异行在**原始基线里**落在该函数区间内，就算有意修改。
  // 用原始文件的下标判定（而不是在拼接产物里按内容反查），因为
  // `} else {`、空行这类重复内容在全文里出现多次，按内容反查会定位错。
  //   - openDefaultDirectoryManually / restoreDefaultDirectory：句柄未授权时
  //     原先直接 return、不尝试缓存快照，导致 file:// 下「打开默认目录」功能等同失效（v1.1.0）
  //   - bindContentMenuEvents：把误埋在内的 closeExportMenu / toggleExportMenu
  //     提到 IIFE 顶层（拆分时它们被留在子函数里，bindFileOpenEvents 调用会
  //     ReferenceError），提取导致该函数余下部分缩进整体变化（v1.1.0）
  //   - bindEvents：v1.1.0 把它拆成 7 个功能域子函数（bindFileOpenEvents 等），
  //     基线里它是单个 1422 行的大函数、内部缩进 4~10，拆分后缩进整体减 2，
  //     所以基线中该函数区间内的行都会被判为「找不到」——整段登记为有意重写。
  const REWRITTEN_FUNCS = [
    'openDefaultDirectoryManually',
    'restoreDefaultDirectory',
    'bindContentMenuEvents',
    'bindEvents',
    // restoreTheme / init：拆分后在它们之前新增了子函数与 closeExportMenu，
    // 内容一字未改但位置后移，逐行顺序比对会当成「找不到」——一并放行。
    'restoreTheme',
    'init',
    // exportCurrentPdf / refreshPdfPreview / generatePdfPreview：
    // v1.1.04 加水印 logo 时，三处调用 buildPdfDocumentHtml 的地方都多包了一层
    // loadPdfLogo 回调，函数体整体缩进 +2，逐行比对必然全部对不上 —— 整函数放行。
    'exportCurrentPdf',
    'refreshPdfPreview',
    'generatePdfPreview',
    // v1.1.28 主题槽（light/dark 各记一套主题 + 一键切换）：
    //   · toggleDarkMode 从「只翻 isDark」改成 applyThemeSlot 的别名；
    //   · renderThemePresets 改为 optgroup 分组（浅色 / 深色 / 其它）；
    //   · saveCurrentTheme / setTheme 增删了主题槽记忆与 #theme-dark-toggle 的读写；
    //   · renderThemeEditor 不再回填那个已删除的复选框，改为刷新外观切换条；
    //   · bindThemeDrawerEvents 删掉 #theme-dark-toggle 的 change 监听、新增三个外观按钮绑定。
    // 这些函数是整段重写（不是零散修补），逐行登记既啰嗦又失去审计意义 —— 整函数放行。
    'updateDarkModeButton',
    'toggleDarkMode',
    'renderThemePresets',
    'setTheme',
    'saveCurrentTheme',
    'renderThemeEditor',
    'bindThemeDrawerEvents',
    // v1.1.29「🎨 主题」并入「⚙ 设置」抽屉：
    //   · openDrawer / closeDrawer 从「操作 #theme-drawer」改成转调设置抽屉（别名保留）；
    //   · openSettingsDrawer 补上主题 / PDF 编辑器的回填与按需刷新 PDF 预览。
    // 同样是整段重写 —— 整函数放行。
    'openDrawer',
    'closeDrawer',
    'openSettingsDrawer',
    // setThemeMode：不再有 tab，只有 tab 按钮存在时才切面板 hidden（避免把折叠区变空白）
    'setThemeMode',
    // v1.1.31 表格单元格就地编辑：
    //   · builtinTableRow 改为复用 cutRowCells（渲染与写回同口径）；
    //   · startEditForTarget 的 TABLE 分支改调 startEditTableCells；
    //   · 旧 startEditTable 整段（函数头注释 + 签名行）被改名重写为 startEditTableSource，
    //     其原始行号区间按区间放行，逐行比对必然对不上。
    ['builtinTableRow', 'startEditForTarget', 'startEditTable'],
    // v1.1.32「右键插入」新增表格 / 注释块两种类型：
    //   · computeInsertPadding 多了一个 opts.kind 参数，补空行判据按类型分支；
    //   · startInsertEditor 的文案、占位符、提交分支、toast 全部按 kind 走。
    // 两者都是整段重写 —— 整函数放行。
    ['computeInsertPadding', 'startInsertEditor'],
    // v1.1.34 代码块类型选择面板：
    //   · 旧的 showCodeLangPicker 是 input + datalist（候选按输入内容筛选，当前语言不在
    //     候选表里时就不出选项），整段换成固定分组面板，一行都对不上；
    //   · 紧邻的 CODE_LANG_SUGGESTIONS 也从平铺数组改成由 CODE_LANG_GROUPS 派生的 IIFE。
    // 函数区间的起点会向上扩到「上一条非空行之后」，正好把旧常量与它的两行注释一起覆盖。
    'showCodeLangPicker',
    // v1.1.36 表格结构增删（加行 / 删行、加列 / 删列）：
    //   · startEditTableCells 整段重写 —— 去掉空单元格的 bail（结构操作造出来的正是空格子，
    //     不能一进就退源码编辑）、列数改成「表头段数 ∪ 最大 data-col」、新增行首/列头 ＋－ 控件
    //     与「改一次源码 → 重进编辑」的会话重入；签名、bail、焦点、入口 toast 全部变动，
    //     基线里这 7 行一行都对不上。
    //   · 新增的顶层 applyTableStructOp 是纯新增函数，不进本清单（基线里没有它）。
    'startEditTableCells',
    // v1.1.38 文档列表右键菜单 + 重命名真改磁盘：
    //   · renameFile 整段重写 —— 旧实现只有一个 fileHandle.move() 分支（该 API 只为 OPFS 实现，
    //     普通目录句柄恒无此方法 → 磁盘一字未动），现在改成「读旧字节 → 建新 → 写 → close → 删旧名」，
    //     并且把权限、失败回退、阅读现场迁移都补上，基线里那 20 多行一行都对不上；
    //   · bindSidebarMenuEvents 里的菜单逻辑整段重写 —— 写死窗口常数的 cssText 摆放换成
    //     clampMenuIntoViewport，window.prompt 换成页面内弹层，re新增「复制文件路径」，
    //     条目改由 buildFileMenuHtml 生成（index.html 里的两个按钮随之删掉）。
    // 新增的顶层函数（clampMenuIntoViewport / validateRenameName / buildFileMenuHtml /
    // showRenameDialog / isRenameOpen / renameEntryOnDisk / migrateReadingStatePath）
    // 都是纯新增，基线里没有它们，不需要登记。
    ['renameFile', 'bindSidebarMenuEvents'],
    // v1.1.39 笔记库写操作（新建文档 / 新建文件夹 / 移动到…）：
    //   · buildTree 加了 extraFolders 形参、renderTree 改成把 state.folders 一起传下去；
    //   · renameEntryOnDisk 里的内联权限块抽成 ensureWritePermission（复用一处，别抄两份）；
    //   · validateRenameName 的形状规则抽成 validateEntryNameShape，函数体整段换掉；
    //   · buildFileMenuHtml 换成「分组 + 独立布尔」写法（menuItemHtml / joinMenuGroups）。
    // 新增的顶层函数（ensureWritePermission / createEntryOnDisk / moveEntryOnDisk /
    // describeDiskReason / createNewEntry / moveFile / listWorkspaceDirs / sortWorkspaceFiles /
    // validateEntryNameShape / validateCreateName / menuItemHtml / joinMenuGroups /
    // buildFolderMenuHtml / showPromptDialog / buildDialogShell / showCreateDialog / showMoveDialog）
    // 都是纯新增，基线里没有它们，不需要登记。
    //   · showRenameDialog / isRenameOpen 整段重写 —— 弹层骨架抽成 buildDialogShell（重命名 /
    //     新建 / 移动到… 三处共用），showRenameDialog 退化成薄壳，isRenameOpen 改为返回
    //     promptDialogOpen（语义扩成「任意输入弹层是否打开」，调用点契约不变）。
    ['buildTree', 'renderTree', 'renameEntryOnDisk', 'validateRenameName', 'buildFileMenuHtml',
     'showRenameDialog', 'isRenameOpen'],
    // v1.1.42 删除文件走 .trash/ 回收站：
    //   · moveEntryOnDisk 新增可选第 5 参 dstName（回收站要存成 <时间戳>-<原名>、
    //     还原要按原名或 `a (2).md`）—— 内部三处 dest 判定全换，基线里这几行一行都对不上；
    //   · listWorkspaceDirs 过滤 .trash（否则「移动到…」能把文件挪进回收站）；
    //   · setSidebarTab 从两页签扩成三页签（多出「🗑️ 回收站」面板与磁盘重读），整段重写；
    //   · restoreFromSnapshot 的 dirs 过滤加 isTrashPath（旧快照可能混进 .trash，整段重写）。
    // 新增的顶层函数（isTrashPath / trashPathOf / trashTimestamp / buildTrashName /
    // parseTrashName / parseTrashIndexText / buildRestoreName / ensureTrashDirHandle /
    // readTrashIndex / writeTrashIndex / listTrashEntries / makeUniqueTrashName /
    // refreshTrashEntries / formatTrashSize / renderTrashPanel / moveToTrash /
    // restoreFromTrash / emptyTrash / bindTrashEvents）都是纯新增，基线里没有，无需登记。
    ['moveEntryOnDisk', 'listWorkspaceDirs', 'setSidebarTab', 'restoreFromSnapshot'],
    // v1.1.43 键盘 / Esc 统一层栈（技术债）：
    //   · 每个弹层的 openXxx/closeXxx 多了一行 pushLayer/popLayer，原来「让位给上层」的手写
    //     `if (isPageEditorOpen()) return;` 全部删掉 —— 整段逻辑被替换，逐行对不上；
    //   · 各弹层删掉自己的 document 级 Esc 监听（正是本次要消掉的 20 处 keydown / 22 处分支）；
    //   · bindContentJumpEvents / bindGlobalEvents / bindPageEditorEvents 收缩成只处理非 Esc 键。
    // 新增的顶层函数（layerStack / layerIndex / pushLayer / popLayer / topLayer /
    // handleEscapeKey / bindEscapeLayerStack）是纯新增，基线里没有，无需登记。
    ['openSettingsDrawer', 'closeSettingsDrawer', 'openPdfPreviewModal', 'closePdfPreviewModal',
     'openImageLightbox', 'closeImageLightbox', 'openPageEditor', 'closePageEditorNow',
     'startEditTableCells', 'buildDialogShell', 'bindContentJumpEvents', 'bindGlobalEvents',
     'bindPageEditorEvents'],
    // v1.1.46 界面视觉整理：欢迎页空状态加了两个行动入口，为了不复制打开逻辑，
    // 「打开文件夹」的匿名 click 处理器被提成局部 openFolderFlow，再让
    // #btn-open-folder / #welcome-open-folder 共用 —— 原来是
    //   document.getElementById('btn-open-folder').addEventListener('click', async function () {
    // 这一行连同函数体缩进整体变了，逐行比对必然对不上（功能一字未改）。
    'bindFileOpenEvents',
    // v1.1.47 系统绝对路径（BUG.md BUG-01）：复制路径的 toast 文案要能区分
    // 「复制了系统绝对路径」与「未设根路径，复制的是相对路径」——
    // copyTextToClipboard 加了第二参 okMessage（签名变了）、两处写死的 toast('已复制')
    // 改成 toast(doneMessage)，逐行都对不上（别人的调用点保持旧行为不变）。
    'copyTextToClipboard',
    // v1.1.47 系统绝对路径（BUG.md BUG-02）：「📁 选择目录」交给本地服务器弹系统原生对话框，
    // 手输框降级为兜底。以下三个已有函数是**整段重写**，基线段落一行都对不上：
    //   · showWorkspaceRootDialog —— 输入框外面多包了一层 .inline-row（与「选择目录」并排）、
    //     文案从「必须手动填写」改成「可以用系统对话框，也可以手动填写」，并挂上按钮事件；
    //   · bindThemeDrawerEvents —— 抽屉新增 #btn-workspace-root-pick 的绑定与初始可用性标记；
    //   · showWorkspaceRootDialog 之外无其它改动，故只登记这两个。
    // 新增的顶层函数（workspacePickerAvailable / describeWorkspacePickFailure / fetchWithTimeout /
    // getWorkspacePickHeaders / readWorkspacePickToken / requestWorkspaceRootPick /
    // markWorkspacePickButton / runWorkspaceRootPick）都是纯新增，基线里没有，无需登记。
    ['showWorkspaceRootDialog', 'bindThemeDrawerEvents'],
  ];
  // 条目可以是字符串，也可以是名字数组（同一处改动涉及多个函数 / 旧函数名已在基线里消失）。
  // 每个名字都独立在基线里找一次，各自成一条区间。
  const rewrittenRanges = [];
  REWRITTEN_FUNCS.forEach(function (entry) {
    const names = Array.isArray(entry) ? entry : [entry];
    names.forEach(function (name) {
      const re = new RegExp('^\\s*(?:async\\s+)?function ' + name + '\\s*\\(');
      for (let s = 0; s < a.length; s++) {
        if (!re.test(a[s])) continue;
        const indent = a[s].match(/^ */)[0];
        for (let e = s + 1; e < a.length; e++) {
          if (a[e] === indent + '}') { rewrittenRanges.push({ name: name, start: s, end: e }); break; }
        }
        break;      // 同名函数只取第一处定义
      }
    });
  });
  // 区间命中：函数本体的「头注释 + 签名行」在基线里属于上一个函数（注释紧贴函数），
  // 因此把每条区间的起点向前扩到「上一条非空行之后」，确保注释行也被覆盖。
  // 注释紧贴函数时，基线里它的上面通常是 `}` 或空行 —— 一路向上扩到这样的行为止。
  rewrittenRanges.forEach(function (rg) {
    while (rg.start > 0) {
      const prev = a[rg.start - 1].trim();
      if (prev === '}' || prev === '{' || prev === '' || prev === '};' || prev === ');') break;
      rg.start--;
    }
  });
  const inRewrittenFunc = function (srcIdx) {
    return rewrittenRanges.some(function (rg) { return srcIdx >= rg.start && srcIdx <= rg.end; });
  };
  const isKnownFixed = function (l) { return KNOWN_FIXED.some(function (re) { return re.test(l); }); };
  const versionDiffs = unmatched.filter(function (u) { return isVersionLine(u.line); }).length;
  const rewrittenDiffs = unmatched.filter(function (u) {
    return !isVersionLine(u.line) && !isKnownFixed(u.line) && inRewrittenFunc(u.srcIdx);
  }).length;
  const fixedDiffs = unmatched.filter(function (u) { return !isVersionLine(u.line) && isKnownFixed(u.line); }).length;
  const real = unmatched.filter(function (u) {
    return !isVersionLine(u.line) && !isKnownFixed(u.line) && !inRewrittenFunc(u.srcIdx);
  }).map(function (u) { return u.line; });
  if (versionDiffs > 0) {
    const inBundle = b.filter(isVersionLine).length;
    console.log('  \u2139 \u7248\u672C\u53F7\u884C\u53D8\u66F4\uFF1A' + versionDiffs + ' \u884C\uFF08\u62FC\u63A5\u7ED3\u679C\u4E2D\u5171 ' + inBundle + ' \u884C\u7248\u672C\u53F7\uFF0C\u5C5E\u9884\u671F\u5185\u7684\u53D1\u5E03\u6539\u52A8\uFF09');
  }
  if (fixedDiffs > 0) {
    console.log('  \u2139 \u5DF2\u4FEE\u590D\u7F3A\u9677\u884C\u88AB\u66FF\u6362\uFF1A' + fixedDiffs + ' \u884C\uFF08\u5C5E\u6709\u610F\u4FEE\u6539\uFF0C\u89C1 KNOWN_FIXED \u6E05\u5355\uFF09');
  }
  if (rewrittenDiffs > 0) {
    console.log('  \u2139 \u6574\u51FD\u6570\u91CD\u5199\uFF1A' + rewrittenDiffs + ' \u884C\uFF08' + REWRITTEN_FUNCS.join('\u3001') + '\uFF09');
  }
  if (real.length === 0) {
    console.log('  \u2713 \u539F\u59CB ' + a.length + ' \u4E2A\u975E\u7A7A\u884C\u5168\u90E8\u4FDD\u7559\u4E14\u987A\u5E8F\u4E00\u81F4\uFF08\u65B0\u589E\u884C\u4EC5\u4E3A\u7ED3\u6784\u884C' +
      (versionDiffs ? ' + 1 \u884C\u7248\u672C\u53F7' : '') + (fixedDiffs ? ' + ' + fixedDiffs + ' \u884C\u6709\u610F\u4FEE\u6539' : '') +
      (rewrittenDiffs ? ' + ' + rewrittenDiffs + ' \u884C\u6574\u51FD\u6570\u91CD\u5199' : '') + '\uFF09');
    return;
  }
  console.log('  \u2717 \u6709 ' + real.length + ' \u884C\u5728\u62FC\u63A5\u7ED3\u679C\u4E2D\u627E\u4E0D\u5230\uFF1A');
  real.slice(0, 20).forEach(function (l) { console.log('    ' + l.slice(0, 110)); });
  process.exitCode = 1;
}

const argv = process.argv.slice(2);

// ============================================================
// 拼接（方案 A 的核心）：把 src/ 下的功能片段按顺序合成 js/app.js
//
// 为什么用「片段 + 拼接」而不是独立 IIFE 模块：
//   js/app.js 里涉及顶层函数的调用点有 838 处（如 toast 110 次、escapeHtml 55 次）。
//   若让每个模块成为独立 IIFE，这些裸调用全部要改成 MD.xxx，回归风险极高。
//   改成「片段拼接」后函数体一个字都不用动，产物仍是单文件 app.js，双击即用。
//
// 片段约定：
//   - src/00-header.js  … src/NN-xxx.js，按文件名排序拼接
//   - 第 1 个片段负责 (function () { 'use strict';  开场
//   - 最后一个片段负责 })(); 收尾 + 启动代码
//   - 片段内部就是原 app.js 的「2 空格缩进」正文，不加任何包装
// ============================================================
const SRC_DIR = path.join(ROOT, 'src');

function listFragments() {
  return fs.readdirSync(SRC_DIR)
    .filter(function (f) { return /^\d+.*\.js$/.test(f); })
    .sort();
}

function cmdBundle(write) {
  const frags = listFragments();
  if (!frags.length) { console.log('src/ 下没有片段'); process.exitCode = 1; return; }
  const parts = frags.map(function (f) {
    const p = path.join(SRC_DIR, f);
    // 统一 LF，末尾去掉多余换行，拼接时再补一个
    let t = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
    t = t.replace(/\n+$/, '');
    return { name: f, text: t, lines: t.split('\n').length };
  });
  const out = parts.map(function (p) { return p.text; }).join('\n\n') + '\n';
  console.log('拼接顺序（' + parts.length + ' 个片段）:');
  parts.forEach(function (p) { console.log('  ' + p.name.padEnd(28) + String(p.lines).padStart(5) + ' 行'); });
  console.log('  合计 ' + out.split('\n').length + ' 行 / ' + (Buffer.byteLength(out, 'utf8') / 1024).toFixed(1) + ' KB');
  if (write) {
    fs.writeFileSync(APP, out, 'utf8');
    console.log('');
    console.log('\u2713 已生成 ' + path.relative(ROOT, APP));
  }
  return out;
}

// 用 --diff 确认「拼接结果 == 当前 app.js」（拆分前必须通过，作为工具的自我验证）
function cmdDiff() {
  const out = cmdBundle(false);
  const cur = fs.readFileSync(APP, 'utf8').replace(/\r\n/g, '\n');
  const a = cur.split('\n').filter(function (l) { return l.trim() !== ''; });
  const b = out.split('\n').filter(function (l) { return l.trim() !== ''; });
  console.log('');
  console.log('=== 拼接结果 vs 当前 js/app.js ===');
  if (a.length !== b.length) {
    console.log('  \u2717 \u975E\u7A7A\u884C\u6570\u4E0D\u540C: app.js ' + a.length + ' vs \u62FC\u63A5 ' + b.length);
    process.exitCode = 1; return;
  }
  let bad = -1;
  for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) { bad = i; break; } }
  if (bad < 0) {
    console.log('  \u2713 \u5B8C\u5168\u4E00\u81F4\uFF08' + a.length + ' \u975E\u7A7A\u884C\uFF09');
  } else {
    console.log('  \u2717 \u7B2C ' + bad + ' \u884C\u4E0D\u540C:');
    console.log('    app.js: ' + a[bad]);
    console.log('    \u62FC\u63A5  : ' + b[bad]);
    process.exitCode = 1;
  }
}

if (argv[0] === '--list') {
  cmdList();
} else if (argv[0] === '--verify') {
  cmdVerify();
} else if (argv[0] === '--snapshot') {
  cmdSnapshot();
} else if (argv[0] === '--checkall') {
  cmdCheckAll();
  // 作用域检查一并跑：node --check 查不出「辅助函数被埋进子函数」这类
  // 运行时会 ReferenceError 的问题（语法完全合法）。详见 tools/scope_check.js
  console.log('');
  try {
    require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'scope_check.js')], { stdio: 'inherit' });
  } catch (e) {
    process.exitCode = 1;
  }
} else if (argv[0] === '--bundle') {
  cmdBundle(true);
} else if (argv[0] === '--diff') {
  cmdDiff();
} else {
  console.log('用法:');
  console.log('  node tools/split_app.js --list       列出 js/app.js 的全部顶层单元');
  console.log('  node tools/split_app.js --snapshot   生成基线清单 tools/units.json');
  console.log('  node tools/split_app.js --checkall   比对当前 js/ 与基线（零丢失/零改动）+ 作用域检查');
  console.log('  node tools/split_app.js --bundle     由 src/ 片段拼接生成 js/app.js');
  console.log('  node tools/split_app.js --diff       校验拼接结果与当前 app.js 一致');
  console.log('  node tools/split_app.js --verify     列出 js/ 各文件行数');
  console.log('  node tools/scope_check.js            单独跑作用域检查（防止跨子函数 ReferenceError）');
}

module.exports = { readLines: readLines, buildUnits: buildUnits, attachText: attachText, verifyLossless: verifyLossless, sha256: sha256, ROOT: ROOT };
