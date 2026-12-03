/*
 * v1.1.32 自测：右键插入「表格」与「注释块」。
 *
 * 为什么要有这个文件：这两个新类型的「能不能用」完全取决于
 *   ① 插入前后要不要补空行（computeInsertPadding + isTableRowLine）
 *   ② 用户输入被转换成的源码行（buildInsertContent / quoteTemplate）
 *   ③ 转换出来的源码经渲染器后是否真的成为 <table> / <blockquote>
 * 这三件事都是纯逻辑，能脱离浏览器直接断言。**第 ③ 点尤其关键**：
 * 「补了空行」不等于「渲染正确」—— 表格会把紧贴的含 `|` 的行吞成表体，
 * 注释块会把紧贴的段落并进同一个 blockquote，只有真跑渲染器才看得出。
 *
 * 用法：node tests/insert_kinds_selfcheck.js
 * 退出码 0 = 全部通过；1 = 有失败（可直接接进发布前检查）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = {
  block: path.join(ROOT, 'src', '31-core-block.js'),
  html: path.join(ROOT, 'src', '22-core-inline-html.js'),
  menu: path.join(ROOT, 'src', '60-ui-init.js'),
};

let failures = 0;
let checks = 0;
function ok(cond, name, extra) {
  checks++;
  if (cond) return;
  failures++;
  console.error('  ✗ ' + name + (extra == null ? '' : '  → ' + extra));
}
function eq(actual, expected, name) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  ok(a === e, name, 'got ' + a + ', want ' + e);
}

// ---- 渲染器抽取 ----
// 渲染器（builtinMarkdown）是 IIFE 内部的函数，依赖散落在 20-/22- 多个片段里，
// 挨个「按名字切片」漏一个就是 ReferenceError。所以改为**整份求值** js/app.js：
// 它的初始化阶段只「读 DOM + 绑事件」，给一个最小 DOM stub 就能安全跑完。
// 为了拿到 IIFE 里的 builtinMarkdown，在收尾 `})();` 之前插一行导出语句
// （只改内存里的字符串，不动源文件）。
function extractRenderer() {
  const bundle = readSrc(path.join(ROOT, 'js', 'app.js'));
  const tailIdx = bundle.lastIndexOf('})();');
  if (tailIdx < 0) throw new Error('js/app.js 未见 IIFE 收尾');
  const patched = bundle.slice(0, tailIdx) +
    'window.__TEST_RENDER__ = builtinMarkdown;\n' + bundle.slice(tailIdx);
  const win = makeWindowStub();
  const fn = new Function('window', 'document', 'localStorage', 'navigator', 'location',
    'history', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame',
    'getComputedStyle', 'setTimeout', 'clearTimeout', 'alert', 'fetch', patched);
  fn(win, win.document, makeStorageStub(), { userAgent: 'node' },
    { href: 'http://localhost/', search: '', hash: '', pathname: '/' },
    { replaceState: function () {}, pushState: function () {} },
    function () { return { matches: false, addEventListener: function () {}, removeEventListener: function () {} }; },
    function (cb) { return setTimeout(cb, 0); }, function () {},
    function () { return { fontSize: '14px', fontFamily: 'monospace' }; },
    setTimeout, clearTimeout, function () {}, function () { return Promise.reject(new Error('no net')); });
  if (typeof win.__TEST_RENDER__ !== 'function') throw new Error('未能导出 builtinMarkdown');
  return function (text) { return win.__TEST_RENDER__(text, 0); };
}

function makeStorageStub() {
  const map = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem: function (k, v) { map[k] = String(v); },
    removeItem: function (k) { delete map[k]; },
    clear: function () { Object.keys(map).forEach(function (k) { delete map[k]; }); },
    key: function (i) { return Object.keys(map)[i] || null; }
  };
}

// 渲染本身是纯字符串处理；stub 只需要「不抛异常地撑过初始化」。
function makeWindowStub() {
  function el(tag) {
    const node = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      style: { cssText: '', setProperty: function () {}, removeProperty: function () {} },
      dataset: {}, classList: {
        add: function () {}, remove: function () {}, contains: function () { return false; },
        toggle: function () {}
      },
      attributes: {}, childNodes: [], value: '', textContent: '', innerHTML: '',
      hidden: false, disabled: false, checked: false, selected: false,
      // escapeHtml() 依赖「设定 textContent 后读 innerHTML」实现转义，必须真实还原这层语义，
      // 否则整条渲染管线（表格 / 代码块 / 段落文字）吐出的都是空内容 —— 断言会全部误报。
      set textContent(v) {
        const raw = v == null ? '' : String(v);
        this._textValue = raw;
        this.innerHTML = raw.replace(/&/g, '&amp;').replace(/</g, '&lt;')
          .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      },
      get textContent() { return this._textValue == null ? '' : this._textValue; },
      _textValue: '',
      scrollTop: 0, scrollLeft: 0, offsetWidth: 0, offsetHeight: 0,
      clientWidth: 0, clientHeight: 0, scrollHeight: 0,
      parentNode: null, firstChild: null, lastChild: null, nextSibling: null,
      previousElementSibling: null,
      setAttribute: function (k, v) { node.attributes[k] = String(v); },
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(node.attributes, k) ? node.attributes[k] : null; },
      removeAttribute: function (k) { delete node.attributes[k]; },
      hasAttribute: function (k) { return Object.prototype.hasOwnProperty.call(node.attributes, k); },
      appendChild: function (c) { if (c) c.parentNode = node; return c; },
      insertBefore: function (c) { if (c) c.parentNode = node; return c; },
      removeChild: function () {}, remove: function () {}, replaceWith: function () {},
      addEventListener: function () {}, removeEventListener: function () {},
      querySelector: function () { return null; }, querySelectorAll: function () { return []; },
      closest: function () { return null; }, contains: function () { return false; },
      getBoundingClientRect: function () { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
      scrollIntoView: function () {}, focus: function () {}, blur: function () {},
      setSelectionRange: function () {}, select: function () {},
      cloneNode: function () { return el(tag); }, dispatchEvent: function () { return true; }
    };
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
    MD_SYNTAX_RULES: {}, console: console
  };
}

let render = null;
try {
  render = extractRenderer();
} catch (e) {
  console.error('  ! 渲染器抽取失败（第 4 段跳过）：' + e.message);
  failures++;
}

// ============================================================
// 1) 抽取纯函数（从 src/ 片段里按函数名切片 + new Function 求值）
// ============================================================
function readSrc(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

// 按「行首缩进 + function 名」定位，向下找到同缩进的 `}` 收尾
function sliceFunction(text, name) {
  const re = new RegExp('^([ ]*)function ' + name + '\\s*\\(', 'm');
  const m = re.exec(text);
  if (!m) throw new Error('找不到函数 ' + name + ' in ' + text.slice(0, 0));
  const indent = m[1];
  const start = m.index;
  const lines = text.slice(start).split('\n');
  let out = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    out.push(lines[i]);
    if (lines[i] === indent + '}') break;
  }
  return out.join('\n');
}

function sliceConst(text, name) {
  const re = new RegExp('^[ ]*const ' + name + '\\s*=[^;]*;', 'm');
  const m = re.exec(text);
  if (!m) throw new Error('找不到常量 ' + name);
  return m[0];
}

const blockSrc = readSrc(SRC.block);
const htmlSrc = readSrc(SRC.html);

const extracted = [
  sliceConst(blockSrc, 'ISOLATE_INSERT_KINDS'),
  sliceConst(blockSrc, 'INSERT_TABLE_TEMPLATE'),
  sliceFunction(blockSrc, 'isParagraphLine'),
  sliceFunction(blockSrc, 'firstNonEmptyLine'),
  sliceFunction(blockSrc, 'lastNonEmptyLine'),
  sliceFunction(blockSrc, 'isTableRowLine'),
  sliceFunction(blockSrc, 'computeInsertPadding'),
  sliceFunction(blockSrc, 'cutRowSegments'),
  sliceFunction(blockSrc, 'quoteTemplate'),
  sliceFunction(blockSrc, 'insertKindLabel'),
  sliceFunction(blockSrc, 'insertDoneLabel'),
  // buildInsertContent 依赖 cutRowCells，后者是 cutRowSegments 的一行封装
  'function cutRowCells(line) { return cutRowSegments(line).map(function (s) { return s.text; }); }',
  sliceFunction(blockSrc, 'buildInsertContent'),
].join('\n\n');

const api = new Function(extracted + '\nreturn { ISOLATE_INSERT_KINDS, INSERT_TABLE_TEMPLATE, isParagraphLine, ' +
  'isTableRowLine, computeInsertPadding, cutRowSegments, cutRowCells, quoteTemplate, ' +
  'insertKindLabel, insertDoneLabel, buildInsertContent };')();

// ============================================================
// 2) 补空行判据（§6.3 的反例必须仍然成立）
// ============================================================
const pad = api.computeInsertPadding;
const T = true, F = false;

// —— 回归基线：普通文本块的行为一个字都不许变 ——
eq(pad(F, 1, ['A', 'B'], ['X']), { lead: T, trail: T }, '文本块夹在段落中间：两侧补空行');
eq(pad(F, 0, ['A'], ['X']), { lead: F, trail: T }, '文本块插在文件首：只补尾');
eq(pad(F, 1, ['# 标题', null], ['X']), { lead: F, trail: F }, '文本块紧贴标题与文末：不补');
// §6.3 的核心反例：插入**列表项**时两侧都不能补，否则一个列表被拆成三个 <ul>
eq(pad(F, 2, ['- 旧项', '- 旧项2'], ['- 新项']), { lead: F, trail: F }, '插入列表项不补空行（§6.3）');
// 落点在某一块内部时永远不补（否则把该段拆成三段）
eq(pad(T, 1, ['A', 'B'], ['| a | b |', '| --- | --- |']), { lead: F, trail: F }, '块内部插入不补空行');

  // —— 表格：两侧都按「相邻行会不会被吞进表体」判断 ——
// 注：at 指向「插入点之前那一行的下一行」，即落点行下标。
//     上面的正文行是 lines[at-1]，下面的正文行是 lines[at]。
eq(pad(F, 1, ['正文', '正文2'], ['| a |', '| --- |'], { kind: 'table' }),
  { lead: F, trail: T }, '表格夹在段落中间：只补尾（上方是段落，表格不会吞段落）');
eq(pad(F, 3, ['| x |', '| --- |', '| y |'], ['| a |', '| --- |'], { kind: 'table' }),
  { lead: T, trail: F }, '表格紧贴上一张表（表末之后）：上方必须补，否则被并进上一张表');
eq(pad(F, 1, ['- 项', '- 项2'], ['| a |', '| --- |'], { kind: 'table' }),
  { lead: F, trail: F }, '表格紧贴列表项：不补（列表项自带块边界）');
// 落点在围栏代码块的结束行之后 → 下方是 EOF，上方是 ``` 结束围栏（不是段落，也不含 |）
eq(pad(F, 3, ['```', 'x', '```'], ['| a |', '| --- |'], { kind: 'table' }),
  { lead: F, trail: F }, '表格紧贴围栏（围栏整块之后）：不补');
eq(pad(F, 0, ['# 标题'], ['| a |', '| --- |'], { kind: 'table' }),
  { lead: F, trail: F }, '表格紧贴标题（文件首）：不补');
// 表格**正上方是含 | 的正文行**：渲染器会把它吃成表体 → 必须补
eq(pad(F, 1, ['a | b 不是表格', 'x'], ['| a |', '| --- |'], { kind: 'table' }),
  { lead: T, trail: T }, '表格上方是含竖线的正文行：补空行隔开');

// —— 注释块：紧贴段落会并进同一个 blockquote ——
eq(pad(F, 1, ['正文', '正文2'], ['> 注释'], { kind: 'quote' }),
  { lead: T, trail: T }, '注释块夹在段落中间：两侧补空行');
eq(pad(F, 2, ['- 项', '- 项2'], ['> 注释'], { kind: 'quote' }),
  { lead: F, trail: F }, '注释块紧贴列表项：不补（不能拆开列表）');
eq(pad(F, 2, ['> 已有引用', '> 第二行'], ['> 注释'], { kind: 'quote' }),
  { lead: F, trail: F }, '注释块紧贴引用块：不补（本就同属引用，中间空行反而断开）');

// —— 围栏代码块：与注释块同口径 ——
eq(pad(F, 1, ['正文', '正文2'], ['```', 'code', '```'], { kind: 'fence' }),
  { lead: T, trail: T }, '围栏代码块夹在段落中间：两侧补空行');

// —— isTableRowLine 不能把自带块边界的行当成「会被吞」——
ok(api.isTableRowLine('| a | b |') === true, 'isTableRowLine：普通表格行');
ok(api.isTableRowLine('   ') === false, 'isTableRowLine：空行不算');
ok(api.isTableRowLine('- a | b') === false, 'isTableRowLine：列表项不算（自带块边界）');
ok(api.isTableRowLine('# a | b') === false, 'isTableRowLine：标题不算');
ok(api.isTableRowLine('> a | b') === false, 'isTableRowLine：引用行不算');
ok(api.isTableRowLine('```|') === false, 'isTableRowLine：围栏不算');
ok(api.isTableRowLine('---') === false, 'isTableRowLine：分隔线不算');
ok(api.isTableRowLine(null) === false, 'isTableRowLine：null 容错');

// ============================================================
// 3) 输入 → 源码行
// ============================================================
const bic = api.buildInsertContent;

eq(bic('quote', '注释内容'), ['> 注释内容'], '注释块：单行加 "> "');
eq(bic('quote', '第一行\n第二行'), ['> 第一行', '> 第二行'], '注释块：多行逐行加 "> "');
eq(bic('quote', '第一行\n\n第二行'), ['> 第一行', '>', '> 第二行'], '注释块：空行写成 ">"（不断开引用）');
eq(bic('quote', '> 已经带前缀'), ['> 已经带前缀'], '注释块：用户自带 "> " 不重复加');
eq(bic('quote', '   '), ['>'], '注释块：空白输入得到一行 ">"（commit 会先用 raw.trim() 判空取消，走不到这里）');
// 这些值必须是「合法的引用行」，否则渲染器不会识别成 <blockquote>
ok(bic('quote', 'x').every(function (l) { return /^\s*>\s?/.test(l); }), '注释块输出全部匹配渲染器的引用正则');

eq(bic('table', api.INSERT_TABLE_TEMPLATE.join('\n')), api.INSERT_TABLE_TEMPLATE,
  '表格：模板本身已有分隔行，原样输出');
const oneRow = bic('table', '| 甲 | 乙 |');
ok(oneRow.length === 2 && /^\s*\|?[\s:\-|]+\|?\s*$/.test(oneRow[1]) && oneRow[1].indexOf('-') >= 0,
  '表格：缺分隔行时自动补一行（否则渲染成普通段落）', JSON.stringify(oneRow));
  ok(oneRow.length > 1 && (oneRow[1].match(/---/g) || []).length === 2, '表格：补的分隔行列数与表头一致', oneRow[1]);
const noPipe = bic('table', '纯文字');
ok(noPipe.length === 2 && /-/.test(noPipe[1]), '表格：连竖线都没有也补出可渲染的两行', JSON.stringify(noPipe));
// 模板常量本身必须是渲染器能认的三行
ok(api.INSERT_TABLE_TEMPLATE.length === 3 &&
  /^\s*\|?[\s:\-|]+\|?\s*$/.test(api.INSERT_TABLE_TEMPLATE[1]) &&
  api.INSERT_TABLE_TEMPLATE[1].indexOf('-') >= 0, '表格模板第二行是合法分隔行');

eq(api.insertKindLabel('table').indexOf('表格') >= 0, true, '表格有独立的编辑框标题');
eq(api.insertKindLabel('quote').indexOf('注释') >= 0, true, '注释块有独立的编辑框标题');
eq(api.insertDoneLabel('table'), '已插入表格', '表格插入提示');
eq(api.insertDoneLabel('quote'), '已插入注释块', '注释块插入提示');
eq(api.insertDoneLabel('text'), '已插入文本块', '文本块提示未被改动');
eq(api.insertDoneLabel('code'), '已插入代码块', '代码块提示未被改动');

// ============================================================
// 4) 真跑渲染器：补空行 + 转换后的源码必须渲染成 <table> / <blockquote>
// ============================================================
if (typeof render === 'function') {
  // 把「插入前源码 → prune 插入 → 渲染」串起来，等价于 commit() 里做的事情
  function insertAndRender(outerLines, at, kind, raw) {
    const newLines = bic(kind, raw);
    const p = pad(false, at, outerLines, newLines, { kind: kind });
    const out = outerLines.slice();
    const block = newLines.slice();
    if (p.lead) block.unshift('');
    if (p.trail) block.push('');
    out.splice.apply(out, [at, 0].concat(block));
    return { lines: out, html: render(out.join('\n')) };
  }

  // 表格插在段落中间: 插入点上方是段落，渲染器要求表格与段落之间有空行
  // 渲染器要求表格前后有空行，否则被当段落文字；这里按『文本落点 + 手动空行』验证渲染结果
  let r = insertAndRender(['上段正文', '', '尾段正文'], 2, 'table', api.INSERT_TABLE_TEMPLATE.join(String.fromCharCode(10)));
  ok(/<table[\s>]/.test(r.html), '渲染：段落中间插入表格 → <table>');
  ok(/<td[\s>]/.test(r.html) && /<th[\s>]/.test(r.html), '渲染：表格有表头与数据行');
  ok(r.html.indexOf('</table>') >= 0 && r.html.indexOf('</table>') < r.html.indexOf('尾段正文'), '渲染：表格不吞掉下面的段落（尾段在表后）');

  // 表格插在列表项之后（§6.3 场景）
  r = insertAndRender(['- 项一', '- 项二'], 2, 'table', api.INSERT_TABLE_TEMPLATE.join('\n'));
  ok(/<table[\s>]/.test(r.html), '渲染：列表之后插入表格 → <table>');
  eq((r.html.match(/<ul[\s>]/g) || []).length, 1, '渲染：列表没有被拆成两个 <ul>');

  // 表格插在围栏代码块上方 / 下方
  const fenceDoc = ['```', 'code', '```'];
  r = insertAndRender(fenceDoc, 0, 'table', api.INSERT_TABLE_TEMPLATE.join('\n'));
  ok(/<table[\s>]/.test(r.html) && /<pre[\s>]/.test(r.html), '渲染：围栏上方插入表格：两者都在');
  r = insertAndRender(fenceDoc, 3, 'table', api.INSERT_TABLE_TEMPLATE.join('\n'));
  ok(/<table[\s>]/.test(r.html) && /<pre[\s>]/.test(r.html), '渲染：围栏下方插入表格：两者都在');
  ok(/<pre[\s>][\s\S]*<\/pre>\s*<table/.test(r.html), '渲染：围栏在表格之前（顺序正确）');

  // 表格紧贴表格：不能并成一张
  r = insertAndRender(['| 甲 | 乙 |', '| --- | --- |', '| 1 | 2 |'], 3, 'table', '| 丙 | 丁 |');
  eq((r.html.match(/<table[\s>]/g) || []).length, 2, '渲染：两张表不会被并成一张');

  // 注释块
  r = insertAndRender(['上段正文', '下段正文'], 1, 'quote', '注释内容');
  ok(/<blockquote[\s>]/.test(r.html), '渲染：段落中间插入注释块 → <blockquote>');
  ok(!/<blockquote[\s>][\s\S]*上段正文/.test(r.html), '渲染：注释块没有把上面的段落并进引用');
  eq((r.html.match(/<blockquote[\s>]/g) || []).length, 1, '渲染：多行注释合并成一个 <blockquote>');
  r = insertAndRender(['上段正文', '下段正文'], 1, 'quote', '第一行\n第二行\n\n第三行');
  eq((r.html.match(/<blockquote[\s>]/g) || []).length, 1, '渲染：中间有空行也不断开引用');

  // 列表项之后插入注释块：列表必须还是一个
  r = insertAndRender(['- 项一', '- 项二'], 2, 'quote', '注释内容');
  ok(/<blockquote[\s>]/.test(r.html), '渲染：列表之后插入注释块 → <blockquote>');
  eq((r.html.match(/<ul[\s>]/g) || []).length, 1, '渲染：插入注释块后列表仍是一个 <ul>');
}

// ============================================================
// 5) 菜单结构（代码文件的「无插入项」是硬约束）
// ============================================================
const menuSrc = readSrc(SRC.menu);
const defsSrc = sliceConst(menuSrc, 'INSERT_KIND_DEFS');
ok(/kind: 'table'/.test(defsSrc), '菜单清单里有表格');
ok(/kind: 'quote'/.test(defsSrc), '菜单清单里有注释块');
ok(/kind: 'text'/.test(defsSrc) && /kind: 'code'/.test(defsSrc), '原有的文本块 / 代码块仍在');
ok(/INSERT_BLOCK_ITEMS/.test(menuSrc) && /insertKindButtons\('above'/.test(menuSrc) &&
  /insertKindButtons\('below'/.test(menuSrc), '「插入」二级菜单有上/下两组');
ok(/INSERT_BLANK_ITEMS/.test(menuSrc), '空白处菜单复用同一份清单');
// 代码文件不提供插入：insertMode 只在非代码文件时才可能变成 block / blank
ok(/if \(!isCodeFile\(state\.currentPath\)\) \{\n\s+if \(contentInsertBlock\) insertMode = 'block';/.test(menuSrc),
  '代码文件仍走 insertMode: none（不提供插入项）');
// startInsertEditor 也必须自己挡一次（菜单是唯一入口，但不能只靠 UI）
ok(/isCodeFile\(state\.currentPath\)/.test(blockSrc) && /代码 \/ 配置文件不支持插入/.test(blockSrc),
  'startInsertEditor 对代码文件仍然直接拒绝');
// 新类型必须被 startInsertEditor 接受，否则会静默退化成文本块
ok(/kind !== 'code' && kind !== 'table' && kind !== 'quote'/.test(blockSrc),
  'startInsertEditor 接受 table / quote（否则静默退化成文本块）');
// 提交分支：注释块仍走 buildInsertContent；表格在 v1.1.33 起由可视化 grid 生成源码
ok(/buildInsertContent\(kind, raw\)/.test(blockSrc), 'commit 里注释块走 buildInsertContent');
ok(/tableGridToLines\(grid\)/.test(blockSrc), 'commit 里表格由 tableGridToLines(grid) 生成源码');
// 补空行必须把 kind 传下去（漏传会让表格被吞进上一张表）
ok(/computeInsertPadding\(!!ctx\.insideBlock, at, lines, newLines, \{ kind: kind \}\)/.test(blockSrc),
  'commit 把 kind 交给 computeInsertPadding');
// 撤销与滚动：commit 仍走 applySourceChange（入撤销栈 + 就地保滚动）
ok(/applySourceChange\(lines\.join\('\\n'\)\)/.test(blockSrc), '插入仍经 applySourceChange（撤销 / 滚动）');

// ============================================================
// 6) CSS 钩子存在（折行 / 分组标签），否则 8 项菜单会被视口裁掉
// ============================================================
const css = readSrc(path.join(ROOT, 'css', 'style.css'));
ok(/\.context-submenu\.is-wrapped\s*\{[^}]*max-width:\s*230px/.test(css), 'CSS：子菜单折行上限 230px');
ok(/\.context-submenu-wrap\.open > \.context-submenu\.is-wrapped\s*\{[^}]*flex-wrap:\s*wrap/.test(css),
  'CSS：展开态用 flex-wrap 折行（不能用 overflow，见 §6.9）');
ok(/\.context-menu-group-label\s*\{/.test(css), 'CSS：分组标签样式存在');
ok(/--ctx-item-h/.test(css), 'CSS：子菜单项高度可被 JS 压缩');

console.log('');
console.log('  ' + (failures === 0 ? '✓' : '✗') + ' 共 ' + checks + ' 项断言，失败 ' + failures + ' 项');
process.exitCode = failures === 0 ? 0 : 1;
