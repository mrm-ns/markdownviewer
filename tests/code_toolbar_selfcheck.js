#!/usr/bin/env node
/* ============================================================
 * v1.1.40 自测：代码块工具条（复制 / 语言徽标 / 折行切换）
 *
 * 运行：node tests/code_toolbar_selfcheck.js              退出码 0 = 通过
 * 反向验证 1：REVERSE=1 node tests/code_toolbar_selfcheck.js → 应全红（exit 1）
 * 反向验证 2：MUTATE_COPY=innerhtml → 「复制与源码逐字节相等」必须变红
 *   （把复制源从 code.textContent 换成 innerHTML，等于把高亮标签一起抄走）
 * 反向验证 3（v1.1.43）：MUTATE_PROMPT=firstline → 只剥第一行提示符，「多行提示符」必须变红
 * 反向验证 4（v1.1.43）：MUTATE_LANG=all → 所有语言都剥提示符，「非 bash 逐字节原样」必须变红
 *
 * 用最小 DOM 桩**真实执行**抽出来的函数（不是字符串断言），验证：
 *   1. 两条渲染路径（Markdown 围栏 / 整份代码文件）都会装上工具条，
 *      且工具条是 <pre> 的第一个子节点（普通流，代码首行永远在它下方 → 压不住首行）；
 *   2. pre 的 data-source-line / data-source-end / data-code-file **一个都没被改写**
 *      （它们是右键 / 编辑 / 删除 / 插入锚点的唯一依据，§6.20）；
 *   3. 复制读 code.textContent：含缩进与行尾空格时与源码**逐字节相等**；
 *   4. 无语言标记时的徽标文案是「无语言标记」，有标记时显示归一化后的名字；
 *   5. 折行按钮 → 写 state.settings.codeWrap → applySettings 写 --md-code-wrap
 *      （pre-wrap / pre），按钮文案与设置抽屉复选框随之同步；
 *   6. 导出前只从 clone 里剥掉工具条，活 DOM 不受影响；
 *   7. 静态约束：两条路径都经 highlightPreBlocks 收口、inlineImagesForExport 调剥离函数、
 *      bindEvents 注册了事件委托、index.html 有设置项、CSS 用变量消费 white-space；
 *   8. 观感（v1.1.41）：复制按钮文字不含 emoji（纯文字「复制」），折行不再用 is-on
 *      强调色 —— 与「复制」按钮同色（同一套 .code-toolbar-btn 配色）。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const parseSrc = read('src/23-core-parse.js');
const markdownSrc = read('src/20-core-markdown.js');
const themeSrc = read('src/50-ui-theme.js');
const initSrc = read('src/60-ui-init.js');
const bundled = read('js/app.js');
const cssSrc = read('css/style.css');
const htmlSrc = read('index.html');

const REVERSE = process.env.REVERSE === '1';
const MUTATE_COPY = process.env.MUTATE_COPY === 'innerhtml';
// v1.1.43 反向验证的两个变异开关（见文件头注释 3 / 4）
const MUTATE_PROMPT = process.env.MUTATE_PROMPT === 'firstline';
const MUTATE_LANG = process.env.MUTATE_LANG === 'all';

let checks = 0;
let failures = 0;
function ok(cond, name, extra) {
  checks++;
  const pass = REVERSE ? !cond : !!cond;
  if (pass) console.log('  ✓ ' + name);
  else {
    failures++;
    console.log('  ✗ ' + name + (extra == null ? '' : '  ← ' + extra));
  }
}
function eq(actual, expected, name) {
  ok(JSON.stringify(actual) === JSON.stringify(expected),
    name, 'expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}

// ---------- 抽取：按花括号配对切出一个函数（跳过字符串 / 注释里的花括号） ----------
function sliceFunction(src, name) {
  const re = new RegExp('^  (?:async )?function ' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('找不到函数 ' + name);
  const start = m.index;
  let depth = 0;
  let i = src.indexOf('{', start);
  let inStr = null;
  let inLine = false;
  let inBlock = false;
  for (; i < src.length; i++) {
    const c = src[i];
    const next = src[i + 1];
    if (inLine) { if (c === '\n') inLine = false; continue; }
    if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '/' && next === '/') { inLine = true; i++; continue; }
    if (c === '/' && next === '*') { inBlock = true; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(start, i + 1);
}

// ---------- 最小 DOM 桩：只实现被测函数真正用到的能力 ----------
function matchToken(token, node) {
  if (!node || typeof node !== 'object') return false;
  if (token[0] === '.') return (' ' + (node._className || '') + ' ').indexOf(' ' + token.slice(1) + ' ') >= 0;
  if (token[0] === '[') {
    const mm = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(token);
    if (!mm) return false;
    const v = node.attrs[mm[1]];
    return v != null && (mm[2] == null || String(v) === mm[2]);
  }
  return (node.tagName || '').toLowerCase() === token.toLowerCase();
}

function allNodes(root, out) {
  (root.children || []).forEach(function (c) {
    out.push(c);
    allNodes(c, out);
  });
  return out;
}

function matchesSelector(sel, node) {
  const parts = sel.trim().split(/\s+/);
  const last = parts[parts.length - 1];
  if (!matchToken(last, node)) return false;
  let cur = node.parentNode;
  for (let k = parts.length - 2; k >= 0; k--) {
    let hit = false;
    while (cur) {
      if (matchToken(parts[k], cur)) { hit = true; cur = cur.parentNode; break; }
      cur = cur.parentNode;
    }
    if (!hit) return false;
  }
  return true;
}

function El(tag) {
  this.tagName = String(tag).toUpperCase();
  this.children = [];
  this.parentNode = null;
  this.attrs = {};
  this._className = '';
  this._text = null;
  const self = this;
  this.classList = {
    add: function (c) {
      const list = String(self._className || '').split(/\s+/).filter(Boolean);
      if (list.indexOf(c) < 0) list.push(c);
      self._className = list.join(' ');
    },
    remove: function (c) {
      self._className = String(self._className || '').split(/\s+/).filter(function (x) { return x && x !== c; }).join(' ');
    },
    contains: function (c) {
      return String(self._className || '').split(/\s+/).indexOf(c) >= 0;
    },
    toggle: function (c, force) {
      const has = this.contains(c);
      const on = force === undefined ? !has : !!force;
      if (on && !has) this.add(c);
      if (!on && has) this.remove(c);
      return on;
    }
  };
}
Object.defineProperty(El.prototype, 'className', {
  get: function () { return this._className || ''; },
  set: function (v) { this._className = String(v || ''); }
});
Object.defineProperty(El.prototype, 'textContent', {
  get: function () {
    if (this.children.length) return this.children.map(function (c) { return c.textContent; }).join('');
    return this._text == null ? '' : this._text;
  },
  set: function (v) {
    this.children = [];
    this._text = String(v == null ? '' : v);
  }
});
Object.defineProperty(El.prototype, 'innerHTML', {
  // 只为反向验证「复制改成 innerHTML」能取到标签：真实 innerHTML 会带 span 标签
  get: function () {
    if (!this.children.length) return this._text == null ? '' : escapeText(this._text);
    return this.children.map(function (c) { return c.outerHTML(); }).join('');
  }
});
El.prototype.outerHTML = function () {
  let t = '<' + this.tagName.toLowerCase();
  if (this._className) t += ' class="' + this._className + '"';
  Object.keys(this.attrs).forEach(function (k) {
    t += ' ' + k + '="' + this.attrs[k] + '"';
  });
  t += '>';
  if (this.children.length) t += this.children.map(function (c) { return c.outerHTML(); }).join('');
  else t += escapeText(this._text == null ? '' : this._text);
  return t + '</' + this.tagName.toLowerCase() + '>';
};
function escapeText(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
El.prototype.appendChild = function (n) { n.parentNode = this; this._text = null; this.children.push(n); return n; };
El.prototype.insertBefore = function (n, ref) {
  n.parentNode = this;
  this._text = null;
  if (!ref) { this.children.push(n); return n; }
  const idx = this.children.indexOf(ref);
  if (idx < 0) this.children.push(n); else this.children.splice(idx, 0, n);
  return n;
};
El.prototype.removeChild = function (n) {
  const idx = this.children.indexOf(n);
  if (idx >= 0) this.children.splice(idx, 1);
  n.parentNode = null;
  return n;
};
Object.defineProperty(El.prototype, 'firstChild', {
  get: function () { return this.children.length ? this.children[0] : null; }
});
El.prototype.getAttribute = function (k) { return this.attrs[k] == null ? null : String(this.attrs[k]); };
El.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); };
El.prototype.querySelectorAll = function (sel) {
  return allNodes(this, []).filter(function (n) { return matchesSelector(sel, n); });
};
El.prototype.querySelector = function (sel) { return this.querySelectorAll(sel)[0] || null; };
El.prototype.closest = function (sel) {
  let cur = this;
  while (cur) {
    if (matchesSelector(sel, cur)) return cur;
    cur = cur.parentNode;
  }
  return null;
};

// 文档桩：document.querySelectorAll 只搜「已登记」的根节点（模拟 #markdown-body 当前内容）
const docRoots = [];
const documentStub = {
  createElement: function (tag) { return new El(tag); },
  createElementNS: function (ns, tag) { return new El(tag); },
  querySelectorAll: function (sel) {
    let out = [];
    docRoots.forEach(function (r) { out = out.concat(r.querySelectorAll(sel)); });
    return out;
  },
  querySelector: function (sel) { return this.querySelectorAll(sel)[0] || null; },
  getElementById: function (id) { return this._byId[id] || null; },
  _byId: {},
  documentElement: { style: { _vars: {}, setProperty: function (k, v) { this._vars[k] = v; } } },
  body: new El('body'),
  addEventListener: function () {}
};

// ---------- 组装被测函数 ----------
const applied = {
  applyTheme: function () {},
  toast: function (m) { applied.lastToast = m; },
  copyTextToClipboard: function (t) { applied.copied = t; },
  saveSettings: function () { applied.saved++; },
  renderSettingsEditor: function () { applied.rendered++; },
  highlightCode: function (code) { return escapeText(code); }
};
applied.saved = 0;
applied.rendered = 0;

const parts = [
  sliceFunction(markdownSrc, 'normalizeFenceLang'),
  sliceFunction(parseSrc, 'codeToolbarLangLabel'),
  sliceFunction(parseSrc, 'syncCodeToolbarWrapBtn'),
  sliceFunction(parseSrc, 'makeCodeToolbarBtn'),
  sliceFunction(parseSrc, 'stripShellPromptLines'),
  sliceFunction(parseSrc, 'copyCodeTextFor'),
  sliceFunction(parseSrc, 'buildCodeToolbar'),
  sliceFunction(parseSrc, 'installCodeToolbars'),
  sliceFunction(parseSrc, 'refreshCodeToolbarWrapButtons'),
  sliceFunction(parseSrc, 'stripCodeToolbarsForExport'),
  sliceFunction(parseSrc, 'highlightPreBlocks'),
  sliceFunction(themeSrc, 'applySettings'),
  sliceFunction(initSrc, 'bindCodeToolbarEvents')
];

let bindSrc = parts[parts.length - 1];
if (MUTATE_COPY) {
  // 反向验证：把「读 textContent」改成「读 innerHTML」
  bindSrc = bindSrc.replace('copyTextToClipboard(copyCodeTextFor(codeEl))',
    'copyTextToClipboard(codeEl.innerHTML)');
  if (bindSrc === parts[parts.length - 1]) throw new Error('MUTATE_COPY 替换失败：找不到复制源');
  parts[parts.length - 1] = bindSrc;
}

// 反向验证（v1.1.43）：只剥**第一行**的提示符 —— 多行 `$` 的命令块必须因此变红。
// 模拟「实现只看了第一行就以为收工」的那种半成品。
if (MUTATE_PROMPT) {
  const i = parts.indexOf(sliceFunction(parseSrc, 'stripShellPromptLines'));
  if (i < 0) throw new Error('MUTATE_PROMPT 失败：parts 里没有 stripShellPromptLines');
  const mutated = parts[i].replace(
    "src.split('\\n').forEach(function (line) {",
    "src.split('\\n').slice(0, 1).forEach(function (line) {");
  if (mutated === parts[i]) throw new Error('MUTATE_PROMPT 替换失败：找不到按行遍历');
  parts[i] = mutated;
}

// 反向验证（v1.1.43）：**所有语言**都剥提示符 —— 「非 bash 逐字节原样」必须因此变红。
if (MUTATE_LANG) {
  const i = parts.indexOf(sliceFunction(parseSrc, 'copyCodeTextFor'));
  if (i < 0) throw new Error('MUTATE_LANG 失败：parts 里没有 copyCodeTextFor');
  const mutated = parts[i].replace(
    "if (codeToolbarLangLabel(codeEl) !== 'bash') return text;",
    'if (false) return text;');
  if (mutated === parts[i]) throw new Error('MUTATE_LANG 替换失败：找不到语言分流判断');
  parts[i] = mutated;
}

const factory = new Function(
  'document', 'state', 'toast', 'applyTheme', 'copyTextToClipboard', 'saveSettings',
  'renderSettingsEditor', 'highlightCode',
  parts.join('\n\n') + '\nreturn {' +
    'normalizeFenceLang: normalizeFenceLang, codeToolbarLangLabel: codeToolbarLangLabel,' +
    'syncCodeToolbarWrapBtn: syncCodeToolbarWrapBtn, buildCodeToolbar: buildCodeToolbar,' +
    'installCodeToolbars: installCodeToolbars, refreshCodeToolbarWrapButtons: refreshCodeToolbarWrapButtons,' +
    'stripCodeToolbarsForExport: stripCodeToolbarsForExport, highlightPreBlocks: highlightPreBlocks,' +
    'stripShellPromptLines: stripShellPromptLines, copyCodeTextFor: copyCodeTextFor,' +
    'applySettings: applySettings, bindCodeToolbarEvents: bindCodeToolbarEvents' +
  '};'
);

function makeState(over) {
  const settings = {
    textSize: 16, codeSize: 13.5, inlineCodeSize: 12, commentItalic: false,
    imageBackground: true, imageBackgroundColor: '#ffffff',
    openLinksInNewTab: false, readingWidth: 900, openInternalLinksInNewTab: false,
    editMode: 'block', codeWrap: true
  };
  Object.keys(over || {}).forEach(function (k) { settings[k] = over[k]; });
  return { settings: settings };
}

const env = factory(
  documentStub, makeState(), applied.toast, applied.applyTheme,
  applied.copyTextToClipboard, applied.saveSettings, applied.renderSettingsEditor,
  applied.highlightCode
);

// ---------- 数据准备 ----------
// 带缩进 + 行尾空格，专门验「逐字节相等」（高亮会把它拆成 span，但 textContent 必须还原）
const BASH_CODE = '  # 缩进两格\n  echo "hi"  \nif [ -f /etc/hosts ]; then\n    echo ok\nfi';
const PY_CODE = 'import os\n\ndef main():\n    print("x")   ';

function makeCodeNode(className, spansText) {
  const code = new El('code');
  code.className = className || '';
  // 模拟高亮结果：把文本切成若干 span（textContent 拼接后必须与原文本完全一致）
  const pieces = [];
  let rest = spansText;
  while (rest.length) {
    const cut = Math.min(rest.length, 6 + (pieces.length % 3));
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  pieces.forEach(function (p) {
    const span = new El('span');
    span.className = 'hljs-keyword';
    span.textContent = p;
    code.appendChild(span);
  });
  return code;
}

function makeFencePre() {
  const pre = new El('pre');
  pre.setAttribute('data-source-line', '3');
  pre.setAttribute('data-source-end', '8');
  pre.appendChild(makeCodeNode('hljs language-bash', BASH_CODE));
  return pre;
}

function makeCodeFilePre() {
  const pre = new El('pre');
  pre.setAttribute('data-source-line', '0');
  pre.setAttribute('data-code-file', '1');
  pre.appendChild(makeCodeNode('language-python', PY_CODE));
  return pre;
}

function makeNoLangPre() {
  const pre = new El('pre');
  pre.setAttribute('data-source-line', '10');
  pre.setAttribute('data-source-end', '12');
  pre.appendChild(makeCodeNode('', 'plain text'));
  return pre;
}

// ---------- A. 两条渲染路径都装上工具条 ----------
console.log('\nA. 两条渲染路径（围栏块 / 整份代码文件）');
{
  const container = new El('div');
  container.appendChild(makeFencePre());
  container.appendChild(makeCodeFilePre());
  container.appendChild(makeNoLangPre());
  docRoots.length = 0;
  docRoots.push(container);

  // highlightPreBlocks 是两条路径的共同收口：它会高亮 + 挂工具条
  env.highlightPreBlocks(container);
  // 高亮把 code.innerHTML 重写过；挂工具条必须只加 bar、不动 code 的文字
  const bars = container.querySelectorAll('.code-toolbar');
  eq(bars.length, 3, '三个代码块各有一个工具条（含无语言标记的块）');
  ok(container.querySelectorAll('code').length === 3, 'code 节点数量不变');

  const pres = container.querySelectorAll('pre');
  let barsAreFirst = true;
  pres.forEach(function (pre) {
    if (!pre.firstChild || !matchesSelector('.code-toolbar', pre.firstChild)) barsAreFirst = false;
  });
  ok(barsAreFirst, '工具条是 <pre> 的第一个子节点（普通流 → 不会压住首行代码）');

  // pre 的属性一个都不能被改写（§6.20 的锚点）
  eq(pres[0].getAttribute('data-source-line'), '3', '围栏块 data-source-line 未被改写');
  eq(pres[0].getAttribute('data-source-end'), '8', '围栏块 data-source-end 未被改写');
  eq(pres[1].getAttribute('data-code-file'), '1', '代码文件 data-code-file 未被改写');
  eq(pres[1].getAttribute('data-source-line'), '0', '代码文件 data-source-line 未被改写');

  // 语言徽标
  const badges = container.querySelectorAll('.code-toolbar-lang');
  eq(badges[0].textContent, 'bash', '围栏块徽标显示归一化语言名');
  eq(badges[1].textContent, 'python', '整份代码文件徽标显示语言名');
  eq(badges[2].textContent, '无语言标记', '没有语言标记时如实显示「无语言标记」');

  // v1.1.41 观感：复制按钮只留汉字，emoji 图标已去掉（不美观，且与小字号行高对不齐）
  const copyBtnA = container.querySelectorAll('[data-code-action="copy"]')[0];
  eq(copyBtnA.textContent, '复制', '复制按钮文字为纯文字「复制」（无 📋 emoji）');
  ok(!/[\u{1F300}-\u{1FAFF}]/u.test(copyBtnA.textContent), '复制按钮文字里不含 emoji 码位');

  // 幂等：重复高亮不应挂第二份
  env.installCodeToolbars(container);
  eq(container.querySelectorAll('.code-toolbar').length, 3, '重复高亮不会重复挂工具条');

  // code 的文字没有被工具条污染
  eq(container.querySelectorAll('pre')[0].querySelector('code').textContent, BASH_CODE,
    '工具条没有把标签写进 code（textContent 与源码一致）');
}

// ---------- B. 复制读 textContent（逐字节） ----------
console.log('\nB. 复制：与源码逐字节相等');
{
  const container = new El('div');
  const fence = makeFencePre();
  container.appendChild(fence);
  docRoots.length = 0;
  docRoots.push(container);
  env.highlightPreBlocks(container);

  const copyBtn = container.querySelectorAll('[data-code-action="copy"]')[0];
  ok(!!copyBtn, '复制按钮存在（data-code-action="copy"）');
  const mdBody = new El('div');
  // bindCodeToolbarEvents 需要 #markdown-body：用 getElementById 桩提供
  documentStub._byId = { 'markdown-body': mdBody };
  let handler = null;
  mdBody.addEventListener = function (type, fn) { if (type === 'click') handler = fn; };
  env.bindCodeToolbarEvents();
  ok(typeof handler === 'function', 'bindCodeToolbarEvents 在 #markdown-body 上挂了 click 委托');

  applied.copied = undefined;
  handler({
    target: copyBtn,
    preventDefault: function () {},
    stopPropagation: function () {}
  });
  ok(applied.copied !== undefined, '点复制确实调用了 copyTextToClipboard');
  ok(applied.copied === BASH_CODE,
    '复制内容与源码逐字节相等（含缩进与行尾空格）',
    'got ' + JSON.stringify(applied.copied));

  // 反向：复制源改成 innerHTML 时，内容会带上 <span class="hljs-keyword">，逐字节比较必然失败
  ok(!/<span/.test(String(applied.copied)), '复制内容里不含高亮标签（不是 innerHTML）');
}

// ---------- B2. 复制忽略 shell 提示符（v1.1.43） ----------
console.log('\nB2. 复制：bash 块剥掉列 0 的「$ 」提示符（其它语言逐字节原样）');
{
  // 纯函数先直接断言（不依赖 DOM）：规则是「列 0 + 一个空白 + 其余逐字节保留」
  const strip = env.stripShellPromptLines;

  eq(strip('$ echo hi'), 'echo hi', '`$ echo hi` → `echo hi`（去掉 `$` 与那一个空格）');
  eq(strip('$   ls -l'), '  ls -l', '`$   ls -l` → `  ls -l`（只吃一个空白，后续缩进原样保留）');
  eq(strip('$\techo tab'), 'echo tab', '`$` + 制表符同样算提示符（去掉 $ 与那个制表符）');
  eq(strip('$ echo hi\n$ ls -l'), 'echo hi\nls -l', '多行同时剥（不是只处理第一行）');
  eq(strip('echo hi\n$ ls -l\nmake'), 'echo hi\nls -l\nmake', '无提示符的行原样保留');
  eq(strip('   $ not-a-prompt'), '   $ not-a-prompt', '缩进里的 `$` 不是提示符（只认列 0）');
  eq(strip('$PATH is set'), '$PATH is set', '`$PATH`（$ 后不是空白）不是提示符');
  eq(strip('$'), '', '只有 `$` 的一行整行去掉');
  eq(strip('$'), '', '只有 `$` 的一行整行去掉（重复断言，保持幂等）');
  eq(strip('a\n$\nb'), 'a\nb', '纯提示符行整行去掉，不留空行');
  eq(strip('$ \nb'), 'b', '`$ ` + 行尾空白的行同样整行去掉（不留空行）');
  eq(strip('# apt update\napt upgrade'), '# apt update\napt upgrade',
    '`#` 不动：bash 注释与 root 提示符无法区分，宁可不动');
  eq(strip('echo hi  \n  tail  '), 'echo hi  \n  tail  ', '没有提示符时行尾空格也不动');
  eq(strip(''), '', '空串 → 空串');
  eq(strip(null), '', 'null → 空串（不抛）');
  eq(strip('$ echo hi\r\n$ ls\r\n'), 'echo hi\nls\n',
    'CRLF 先归一成 LF，剥完逐行换行（行尾空行保留 —— 那是源码的一部分）');

  // 按语言分流：只对 bash 生效。全局为 false 时（MUTATE_LANG）必须被抓到
  const codeBash = makeCodeNode('hljs language-bash', '$ echo hi\n$   ls -l\nplain line');
  eq(env.copyCodeTextFor(codeBash), 'echo hi\n  ls -l\nplain line', 'bash 块复制时剥掉提示符');
  const codeSh = makeCodeNode('hljs language-sh', '$ echo hi');
  eq(env.copyCodeTextFor(codeSh), 'echo hi', '别名 sh 归一成 bash，同样剥（normalizeFenceLang 的映射）');
  const codeConsole = makeCodeNode('hljs language-console', '$ echo hi');
  eq(env.copyCodeTextFor(codeConsole), 'echo hi', '别名 console 同样剥');
  const codeJson = makeCodeNode('hljs language-json', '$ echo hi');
  eq(env.copyCodeTextFor(codeJson), '$ echo hi', 'json 块里的 `$ ` 原样保留（不跨语言猜）');
  const codePy = makeCodeNode('hljs language-python', '$ python3 -V');
  eq(env.copyCodeTextFor(codePy), '$ python3 -V', 'python 块里的 `$ ` 原样保留');
  const codeNone = makeCodeNode('', '$ echo hi');
  eq(env.copyCodeTextFor(codeNone), '$ echo hi', '无语言标记的块原样（无从判断是 shell）');
  eq(env.copyCodeTextFor(null), '', 'code 元素缺失时返回空串（不抛）');

  // 端到端：点复制按钮走 copyCodeTextFor，而不是直接抄 textContent
  const shippedBash = '$ echo hi\n$   ls -l\n$ \n$ cat /etc/hosts';
  const container = new El('div');
  const pre = new El('pre');
  pre.setAttribute('data-source-line', '3');
  pre.setAttribute('data-source-end', '8');
  pre.appendChild(makeCodeNode('hljs language-bash', shippedBash));
  container.appendChild(pre);
  docRoots.length = 0;
  docRoots.push(container);
  env.highlightPreBlocks(container);
  const copyBtn = container.querySelectorAll('[data-code-action="copy"]')[0];
  const mdBody = new El('div');
  documentStub._byId = { 'markdown-body': mdBody };
  let handler = null;
  mdBody.addEventListener = function (type, fn) { if (type === 'click') handler = fn; };
  env.bindCodeToolbarEvents();

  applied.copied = undefined;
  handler({ target: copyBtn, preventDefault: function () {}, stopPropagation: function () {} });
  eq(applied.copied, 'echo hi\n  ls -l\ncat /etc/hosts',
    '点复制：整段都是提示符行被剥掉（含纯 `$ ` 行整行去掉，不留空行）');
  // 渲染与源码必须一字未动 —— 剥的只是「复制出来的文本」
  eq(pre.querySelector('code').textContent, shippedBash,
    '复制剥提示符不碰 DOM：code.textContent 仍是源码原文');
  eq(pre.getAttribute('data-source-line'), '3', 'pre 的 data-source-line 未被改写');
  eq(pre.getAttribute('data-source-end'), '8', 'pre 的 data-source-end 未被改写');

  // 非 bash 的端到端：点复制必须逐字节原样（MUTATE_LANG 时变红）
  const jsonRaw = '$ echo hi\n{\n  "a": 1\n}';
  const container2 = new El('div');
  const pre2 = new El('pre');
  pre2.setAttribute('data-source-line', '12');
  pre2.appendChild(makeCodeNode('hljs language-json', jsonRaw));
  container2.appendChild(pre2);
  docRoots.length = 0;
  docRoots.push(container2);
  env.highlightPreBlocks(container2);
  const copyBtn2 = container2.querySelectorAll('[data-code-action="copy"]')[0];
  applied.copied = undefined;
  handler({ target: copyBtn2, preventDefault: function () {}, stopPropagation: function () {} });
  eq(applied.copied, jsonRaw, '点复制（json 块）：逐字节原样，一个字符都不改');

  // 没有提示符的 bash 块：复制结果与源码逐字节相同（BASH_CODE 就是这种）
  eq(env.copyCodeTextFor(makeCodeNode('hljs language-bash', BASH_CODE)), BASH_CODE,
    'bash 块里没有提示符时，复制内容与源码逐字节相等');
  eq(env.copyCodeTextFor(makeCodeNode('hljs language-bash', PY_CODE)), PY_CODE,
    'bash 块里没有提示符时，复制内容与源码逐字节相等（第 2 例，含行尾空格）');

  // 静态：copyCodeTextFor 必须在同目录下、由 23-core-parse 暴露；复制分支必须调它
  ok(/function stripShellPromptLines\(text\)/.test(parseSrc),
    'stripShellPromptLines 是 23-core-parse 的顶层纯函数');
  ok(/function copyCodeTextFor\(codeEl\)/.test(parseSrc),
    'copyCodeTextFor 是 23-core-parse 的顶层函数（按语言决定是否剥）');
  ok(/copyTextToClipboard\(copyCodeTextFor\(codeEl\)\)/.test(bundled),
    '复制分支经由 copyCodeTextFor（不是直接抄 codeEl.textContent）');
}

// ---------- C. 折行开关 ----------
console.log('\nC. 折行开关：state → CSS 变量 + 按钮/设置同步');
{
  const container = new El('div');
  container.appendChild(makeFencePre());
  container.appendChild(makeCodeFilePre());
  docRoots.length = 0;
  docRoots.push(container);
  env.highlightPreBlocks(container);

  const state = makeState({ codeWrap: true });
  // 重新用这份 state 组装一套环境（applySettings 读 state.settings）
  applied.saved = 0;
  applied.rendered = 0;
  const env2 = factory(
    documentStub, state, applied.toast, applied.applyTheme,
    applied.copyTextToClipboard, applied.saveSettings, applied.renderSettingsEditor,
    applied.highlightCode
  );
  const wrapBtn = container.querySelectorAll('[data-code-action="wrap"]')[0];
  eq(wrapBtn.textContent, '⇄ 折行：开', '折行开启时按钮文案正确');
  // v1.1.41：折行按钮不再带 is-on 强调色（与「复制」同色同一套样式）
  ok(!wrapBtn.classList.contains('is-on'), '折行开启时按钮不带 is-on（与复制按钮同色）');

  const mdBody = new El('div');
  documentStub._byId = { 'markdown-body': mdBody };
  let handler = null;
  mdBody.addEventListener = function (type, fn) { if (type === 'click') handler = fn; };
  env2.bindCodeToolbarEvents();
  handler({ target: wrapBtn, preventDefault: function () {}, stopPropagation: function () {} });

  eq(state.settings.codeWrap, false, '点按钮把 state.settings.codeWrap 翻成 false');
  eq(documentStub.documentElement.style._vars['--md-code-wrap'], 'pre',
    'applySettings 把 --md-code-wrap 写成 pre（关闭折行 → 横向滚动）');
  eq(wrapBtn.textContent, '⇄ 折行：关', '按钮文案同步为「关」');
  ok(!wrapBtn.classList.contains('is-on'), '关闭后也不带 is-on（全状态同色）');
  ok(wrapBtn.title.indexOf('横向滚动') >= 0, '按钮 title 说明当前是横向滚动', wrapBtn.title);
  ok(applied.saved > 0, '折行开关已落 localStorage（saveSettings 被调用）');
  ok(applied.rendered > 0, '设置抽屉复选框同步（renderSettingsEditor 被调用）');

  // 全局：容器里所有块的折行按钮一起同步
  const allWrap = container.querySelectorAll('[data-code-action="wrap"]');
  env2.refreshCodeToolbarWrapButtons();
  let allOff = true;
  allWrap.forEach(function (b) { if (b.textContent !== '⇄ 折行：关') allOff = false; });
  ok(allOff, '所有代码块的折行按钮状态一致（同一个全局开关）');

  // 打开：再点一次回到 pre-wrap
  handler({ target: wrapBtn, preventDefault: function () {}, stopPropagation: function () {} });
  eq(state.settings.codeWrap, true, '再点一次回到开启');
  eq(documentStub.documentElement.style._vars['--md-code-wrap'], 'pre-wrap',
    'applySettings 写回 pre-wrap（默认值 = 历史外观）');
}

// ---------- D. 导出剥离 ----------
console.log('\nD. 导出：只剥 clone，活 DOM 不动');
{
  const live = new El('div');
  live.appendChild(makeFencePre());
  docRoots.length = 0;
  docRoots.push(live);
  env.installCodeToolbars(live);
  eq(live.querySelectorAll('.code-toolbar').length, 1, '活 DOM 里有工具条（阅读时需要）');

  // 模拟 inlineImagesForExport 的 cloneNode(true)
  const clone = new El('div');
  live.children.forEach(function (pre) {
    const p = new El('pre');
    Object.keys(pre.attrs).forEach(function (k) { p.setAttribute(k, pre.attrs[k]); });
    const bar = new El('span');
    bar.className = 'code-toolbar';
    p.appendChild(bar);
    const code = new El('code');
    code.className = pre.querySelector('code').className;
    code.textContent = pre.querySelector('code').textContent;
    p.appendChild(code);
    clone.appendChild(p);
  });
  env.stripCodeToolbarsForExport(clone);
  eq(clone.querySelectorAll('.code-toolbar').length, 0, '导出克隆体里工具条被剥掉（产物与旧版一致）');
  eq(live.querySelectorAll('.code-toolbar').length, 1, '剥离只作用于克隆体，活 DOM 仍有工具条');
  eq(clone.querySelectorAll('code')[0].textContent, BASH_CODE, '剥离没有影响导出内容本身');
}

// ---------- E. 静态约束 ----------
console.log('\nE. 静态约束（拼接产物 / HTML / CSS）');
{
  ok(/function highlightPreBlocks\(container\)[\s\S]{0,400}?installCodeToolbars\(container\);/.test(bundled),
    'highlightPreBlocks 是高亮 + 挂工具条的唯一收口');
  const calls = (bundled.match(/highlightPreBlocks\(container\);/g) || []).length;
  ok(calls >= 2, 'renderMarkdown 两条分支都调用了 highlightPreBlocks（围栏块 + 代码文件）', 'count=' + calls);
  ok(/function inlineImagesForExport[\s\S]{0,600}?stripCodeToolbarsForExport\(clone\);/.test(bundled),
    'inlineImagesForExport 在 clone 之后剥离工具条（HTML/PDF/预览三处同时生效）');
  ok(/bindCodeToolbarEvents\(\)/.test(bundled), 'bindEvents 注册了代码块工具条的事件委托');
  ok(/if \(!opened\) window\.location\.href = href;/.test(bundled) === false,
    '外部链接不再用 window.open 返回值做兜底跳转（BUG.md 那条修复存在）');
  ok(/window\.open\(href, '_blank', 'noopener,noreferrer'\);/.test(bundled),
    '外部链接仍在新窗口打开（不是把功能一起删掉）');
  ok(/code-wrap-toggle/.test(htmlSrc), '设置抽屉里有「代码块自动折行」复选框');
  ok(/--md-code-wrap, pre-wrap/.test(cssSrc), 'CSS 用变量消费 white-space 且带 pre-wrap 兜底');
  ok(/\.code-toolbar\s*\{[\s\S]{0,300}?display: flex/.test(cssSrc), '工具条样式存在（flex 行内布局）');
  ok(/copyTextToClipboard\(copyCodeTextFor\(codeEl\)\)/.test(bundled),
    '复制读 code.textContent（经 copyCodeTextFor，不是 innerHTML）');
  ok(/state\.settings\.codeWrap !== false/.test(bundled), 'loadSettings 用 !== false 保老用户默认开启');
  // v1.1.41 观感：复制按钮去图标、折行与复制同色（不再有 is-on 强调色这条路径）
  ok(/makeCodeToolbarBtn\('copy', '复制'\)/.test(bundled), '复制按钮是纯文字「复制」（无 📋 emoji）');
  ok(!/\.code-toolbar-btn\.is-on/.test(cssSrc), 'CSS 不再有 .code-toolbar-btn.is-on 强调色规则');
  ok(!/classList\.toggle\('is-on'/.test(bundled), '折行按钮不再切换 is-on 类（配色与复制一致）');
}

// ---------- 汇总 ----------
console.log('\n' + (failures === 0 ? '✓ 全部通过' : '✗ 失败 ' + failures + ' 项') + '（共 ' + checks + ' 项）');
process.exit(failures === 0 ? 0 : 1);
