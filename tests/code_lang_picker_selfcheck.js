#!/usr/bin/env node
/* ============================================================
 * v1.1.34 自测：代码块「更改类型」选择面板
 *
 * 运行：node tests/code_lang_picker_selfcheck.js      退出码 0 = 通过
 *
 * 验的是这次要解决的问题本身：
 *   1. 面板打开时**候选恒定全量**（不再按输入框内容筛选）—— 当前类型是不在候选表里的
 *      mermaid / golang 时，也必须照样列出全部类型；
 *   2. 当前类型能高亮（含别名：Plain Text → text、yml → yaml 之类）；
 *   3. 自定义类型走底部输入框，回车 / 应用都能生效；
 *   4. Esc 关掉面板且回调 null，单击一项回调该语言；
 *   5. 结构上是 className 驱动的 DOM，没有 datalist、没有内联 style.cssText，
 *      且用到的每个 class 在 css/style.css 里都有规则。
 *
 * 做法：从 src/31-core-block.js 里把 showCodeLangPicker 与两个常量切片出来直接求值，
 * 配一个能记录 classList / 焦点 / 事件的 DOM 桩，不需要浏览器。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const blockSrc = fs.readFileSync(path.join(ROOT, 'src', '31-core-block.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');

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

// ---------- 抽取：常量 + 面板函数 ----------
function sliceFunction(src, name) {
  const re = new RegExp('^  function ' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('找不到函数 ' + name);
  const start = m.index;
  let i = src.indexOf('\n', start) + 1;
  let depth = 1;
  while (i < src.length && depth > 0) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    i++;
  }
  return src.slice(start, i);
}

function sliceConst(src, name, tail) {
  const head = '  const ' + name + ' = ';
  const i = src.indexOf(head);
  if (i < 0) throw new Error('找不到常量 ' + name);
  const end = src.indexOf(tail, i);
  if (end < 0) throw new Error('常量 ' + name + ' 未找到收尾 ' + tail);
  return src.slice(i, end + tail.length);
}

const groupsSrc = sliceConst(blockSrc, 'CODE_LANG_GROUPS', '];');
const suggSrc = sliceConst(blockSrc, 'CODE_LANG_SUGGESTIONS', '})();');
const pickerSrc = sliceFunction(blockSrc, 'showCodeLangPicker');

// ---------- DOM 桩：要能记录 classList / 焦点 / 事件 ----------
function makeDom() {
  const doc = {
    activeElement: null,
    _keyHandlers: [],
    body: null
  };

  function makeEl(tag) {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      _attrs: {},
      _cls: new Set(),
      _handlers: {},
      parentNode: null,
      textContent: '',
      value: '',
      type: '',
      placeholder: '',
      _removed: false,
      setAttribute: function (k, v) { el._attrs[k] = String(v); },
      getAttribute: function (k) {
        return Object.prototype.hasOwnProperty.call(el._attrs, k) ? el._attrs[k] : null;
      },
      removeAttribute: function (k) { delete el._attrs[k]; },
      hasAttribute: function (k) { return Object.prototype.hasOwnProperty.call(el._attrs, k); },
      appendChild: function (c) { c.parentNode = el; el.children.push(c); return c; },
      removeChild: function (c) {
        const i = el.children.indexOf(c);
        if (i >= 0) el.children.splice(i, 1);
      },
      remove: function () {
        el._removed = true;
        if (el.parentNode) el.parentNode.removeChild(el);
        el.parentNode = null;
      },
      addEventListener: function (t, fn) {
        (el._handlers[t] = el._handlers[t] || []).push(fn);
      },
      removeEventListener: function (t, fn) {
        const a = el._handlers[t];
        if (!a) return;
        const i = a.indexOf(fn);
        if (i >= 0) a.splice(i, 1);
      },
      fire: function (t, ev) { (el._handlers[t] || []).slice().forEach(function (fn) { fn(ev || {}); }); },
      focus: function () { doc.activeElement = el; },
      blur: function () { if (doc.activeElement === el) doc.activeElement = null; },
      contains: function () { return false; },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; }
    };
    Object.defineProperty(el, 'className', {
      get: function () { return Array.from(el._cls).join(' '); },
      set: function (v) { el._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
    });
    el.classList = {
      add: function (c) { el._cls.add(c); },
      remove: function (c) { el._cls.delete(c); },
      contains: function (c) { return el._cls.has(c); },
      toggle: function (c) { if (el._cls.has(c)) el._cls.delete(c); else el._cls.add(c); }
    };
    return el;
  }

  doc.createElement = makeEl;
  doc.body = makeEl('body');
  doc.addEventListener = function (t, fn, capture) {
    if (t === 'keydown') doc._keyHandlers.push({ fn: fn, capture: !!capture });
  };
  doc.removeEventListener = function (t, fn) {
    if (t !== 'keydown') return;
    const i = doc._keyHandlers.findIndex(function (h) { return h.fn === fn; });
    if (i >= 0) doc._keyHandlers.splice(i, 1);
  };
  doc.fireKey = function (ev) {
    doc._keyHandlers.slice().forEach(function (h) { h.fn(ev); });
  };
  return doc;
}

// 极简 normalizeFenceLang：与 src/20-core-markdown.js:112 的别名表保持一致的关键分支。
// （测试只需要「别名能归一」这件事成立，不必把整张表抄一遍；表本身由 §1 的断言覆盖。）
const normalizeSrc = sliceFunction(
  fs.readFileSync(path.join(ROOT, 'src', '20-core-markdown.js'), 'utf8'),
  'normalizeFenceLang'
);

// v1.1.43：Esc 已并入键盘层栈 —— 面板不再自己挂 document 级 Esc 监听，
// 而是 pushLayer('code-lang-picker', ...) 后由**唯一**的 handleEscapeKey() 分发。
// 所以测试要连层栈一起求值，Esc 也必须从层栈进（测的才是线上那条路径）。
const utilSrc = fs.readFileSync(path.join(ROOT, 'src', '10-core-util.js'), 'utf8');
const layerSrc = ['layerIndex', 'pushLayer', 'popLayer', 'topLayer', 'handleEscapeKey']
  .map(function (n) { return sliceFunction(utilSrc, n); })
  .join('\n');

const mod = new Function(
  'document',
  'const layerStack = [];\n' + layerSrc + '\n' +
  groupsSrc + '\n' + suggSrc + '\n' + normalizeSrc + '\n' + pickerSrc +
  '\nreturn { groups: CODE_LANG_GROUPS, sugg: CODE_LANG_SUGGESTIONS, pick: showCodeLangPicker,' +
  ' norm: normalizeFenceLang, esc: handleEscapeKey, layerSize: function () { return layerStack.length; },' +
  ' layerNames: function () { return layerStack.map(function (l) { return l.name; }); } };'
);

// 层栈版的 Esc：与线上一致（唯一的 document 级 keydown 监听调的就是它）
function fireLayerEsc(api) {
  api.esc({ key: 'Escape', preventDefault: function () {}, stopPropagation: function () {} });
}

// 打开一次面板，返回可断言的句柄
function open(current) {
  const doc = makeDom();
  const api = mod(doc);
  const calls = [];
  api.pick(current, function (v) { calls.push(v); });

  const mask = doc.body.children[0];
  const panel = mask ? mask.children[0] : null;
  // 面板内部顺序固定：header / body / footer（见 showCodeLangPicker 的 appendChild 顺序）
  const header = panel ? panel.children[0] : null;
  const bodyEl = panel ? panel.children[1] : null;
  const footer = panel ? panel.children[2] : null;

  const chips = [];
  (bodyEl ? bodyEl.children : []).forEach(function (group) {
    (group.children[1] ? group.children[1].children : []).forEach(function (c) {
      chips.push(c);
    });
  });

  const input = footer ? footer.children[1] : null;
  const applyBtn = footer ? footer.children[2] : null;
  const closeBtn = header ? header.children[1] : null;

  return {
    api: api, doc: doc, calls: calls, mask: mask, panel: panel,
    layerNames: function () { return api.layerNames(); },
    layerSize: function () { return api.layerSize(); },
    esc: function () { fireLayerEsc(api); },
    bodyEl: bodyEl, footer: footer, input: input, applyBtn: applyBtn, closeBtn: closeBtn,
    chips: chips,
    langs: chips.map(function (c) { return c.getAttribute('data-lang'); }),
    currentOnes: chips.filter(function (c) { return c.classList.contains('is-current'); })
  };
}

// ---------- 1) 候选清单：分组去重派生，且没有遗漏 ----------
console.log('\n[1] 候选清单');
const api0 = mod(makeDom());
const groups = api0.groups;
const sugg = api0.sugg;
ok(Array.isArray(groups) && groups.length >= 5, '≥5 个分组（通用 / Shell / 编程语言 / 数据 / 配置 / 查询）');
ok(groups.every(function (g) { return typeof g.title === 'string' && g.title && Array.isArray(g.items) && g.items.length; }),
  '每个分组都有标题与非空条目');
const flat = [];
groups.forEach(function (g) { g.items.forEach(function (l) { flat.push(l); }); });
eq(sugg, flat.filter(function (l, i) { return flat.indexOf(l) === i; }),
  'CODE_LANG_SUGGESTIONS = 分组条目按序去重（唯一数据源，不会各写一份）');
ok(sugg.indexOf('bash') >= 0 && sugg.indexOf('python') >= 0 && sugg.indexOf('javascript') >= 0 &&
  sugg.indexOf('json') >= 0 && sugg.indexOf('yaml') >= 0 && sugg.indexOf('sql') >= 0,
  '常用的 bash / python / javascript / json / yaml / sql 都在候选里');
ok(flat.indexOf('text') >= 0, '「纯文本」有对应项（text）');

// ---------- 2) 关键需求：当前类型不在候选表里也照样列出全部 ----------
console.log('\n[2] 候选不受当前类型影响（本次修复的核心）');
const withBash = open('bash');
const withUnknown = open('mermaid');
const withGolang = open('golang');
eq(withUnknown.langs, withBash.langs, '当前是未知类型 mermaid 时，候选与当前是 bash 时完全一致');
eq(withGolang.langs.length, withBash.langs.length, '当前是 golang 时候选数量不变');
ok(withUnknown.langs.length === sugg.length + 1, '候选数 = 全部语言 + 一枚「无语言标记」', withUnknown.langs.length);
eq(withUnknown.langs[0], '', '第一枚是「无语言标记」（回调空串 = 去掉语言标记）');
ok(withUnknown.langs.slice(1).join(',') === sugg.join(','), '其余候选与 CODE_LANG_SUGGESTIONS 顺序一致');
ok(withUnknown.chips.every(function (c) { return c.tagName === 'BUTTON' && c.textContent.length > 0; }),
  '每一项都是带可见文字的 button（不是 option / datalist）');

// ---------- 3) 当前类型高亮（字面 + 别名），未知类型不高亮 ----------
console.log('\n[3] 当前类型高亮');
eq(withBash.currentOnes.map(function (c) { return c.getAttribute('data-lang'); }), ['bash'],
  '当前 bash → 只高亮 bash 那一枚');
const withPlain = open('Plain Text');
eq(withPlain.currentOnes.map(function (c) { return c.getAttribute('data-lang'); }), ['text'],
  '当前 "Plain Text"（不在候选里）→ 按归一化高亮 text');
const withYml = open('yml');
eq(withYml.currentOnes.map(function (c) { return c.getAttribute('data-lang'); }), ['yaml'],
  '当前 yml → 按归一化高亮 yaml');
const withJs = open('js');
eq(withJs.currentOnes.map(function (c) { return c.getAttribute('data-lang'); }), ['javascript'],
  '当前 js（别名，表里只留规范名）→ 按归一化高亮 javascript');
eq(withUnknown.currentOnes.length, 0, '当前是表中没有的 mermaid → 不高亮任何项（也不假装高亮第一个）');
eq(withUnknown.input.value, 'mermaid', '未知类型预填进「自定义」输入框，用户可以直接改');
eq(withBash.input.value, '', '命中的类型不预填输入框（否则看起来又像在筛选）');
ok(withBash.currentOnes[0].getAttribute('aria-current') === 'true', '当前项带 aria-current');
ok(withBash.doc.activeElement === withBash.currentOnes[0], '初始焦点落在当前项上');
eq(open('').currentOnes.map(function (c) { return c.getAttribute('data-lang'); }), [''],
  '无语言标记时高亮第一枚（空串那枚）');
eq(open('').input.value, '', '无语言标记时输入框留空');

// ---------- 4) 交互：单击 / 自定义 / 关闭 ----------
console.log('\n[4] 交互');
const clickCase = open('bash');
const pyChip = clickCase.chips.filter(function (c) { return c.getAttribute('data-lang') === 'python'; })[0];
pyChip.fire('click', {});
eq(clickCase.calls, ['python'], '单击 python → 回调 "python"');
ok(clickCase.mask._removed, '选中后遮罩从 DOM 移除');

const noneCase = open('bash');
noneCase.chips[0].fire('click', {});
eq(noneCase.calls, [''], '单击「无语言标记」→ 回调空串（= 去掉语言标记）');

const customCase = open('bash');
customCase.input.value = '  mermaid  ';
customCase.input.fire('keydown', { key: 'Enter', preventDefault: function () {} });
eq(customCase.calls, ['mermaid'], '自定义输入回车 → 回调去空格后的值');

const applyCase = open('bash');
applyCase.input.value = 'golang';
applyCase.applyBtn.fire('click', {});
eq(applyCase.calls, ['golang'], '点「应用」→ 回调输入值');

const emptyCustom = open('bash');
emptyCustom.input.value = '   ';
emptyCustom.applyBtn.fire('click', {});
eq(emptyCustom.calls, [''], '自定义留空 + 应用 → 回调空串（当作移除语言标记）');

const escCase = open('bash');
eq(escCase.layerNames().join(','), 'code-lang-picker', '打开面板 = 键盘层栈里多一层 code-lang-picker');
escCase.esc();
eq(escCase.calls, [null], 'Esc → 回调 null（取消，不改围栏）');
ok(escCase.mask._removed, 'Esc 后遮罩从 DOM 移除');
eq(escCase.layerSize(), 0, '关闭后把自己从层栈里摘掉（不留悬挂层）');
eq(escCase.doc._keyHandlers.length, 0, '面板自己不挂 document 级 Esc 监听（Esc 只走层栈这一条路）');

const escPanelCase = open('bash');
// 焦点在面板里时按 Esc：线上路径是 document 级层栈监听（不是面板自己的处理器），
// 这里也从层栈进 —— 面板内处理器若又关一次，就会被下面的「只回调一次」抓到。
escPanelCase.panel.fire('keydown', { key: 'Escape', preventDefault: function () {}, stopPropagation: function () {} });
eq(escPanelCase.calls, [], '面板自己的 keydown 不再处理 Esc（由层栈统一分发）');
escPanelCase.esc();
eq(escPanelCase.calls, [null], '面板内 Esc → 同样取消');
eq(escPanelCase.layerSize(), 0, '面板内 Esc 后层栈也清空（只关这一层）');

const closeCase = open('bash');
closeCase.closeBtn.fire('click', {});
eq(closeCase.calls, [null], '点 ✕ → 取消');

const maskCase = open('bash');
maskCase.mask.fire('click', { target: maskCase.mask });
eq(maskCase.calls, [null], '点遮罩空白处 → 取消');

const insideCase = open('bash');
insideCase.mask.fire('click', { target: insideCase.panel });
eq(insideCase.calls, [], '点面板内部不关闭（只有点击目标是遮罩本身才关）');

const onceCase = open('bash');
onceCase.chips[1].fire('click', {});
onceCase.esc();
eq(onceCase.calls, [withBash.langs[1]], '先选中再按 Esc 不会重复回调（done 幂等）');

// 键盘导航：方向键在候选间循环
const navCase = open('text');
const chip0 = navCase.chips[0];
chip0.focus();
navCase.panel.fire('keydown', { key: 'ArrowRight', preventDefault: function () {} });
ok(navCase.doc.activeElement === navCase.chips[1], '→ 移动到下一项');
navCase.panel.fire('keydown', { key: 'ArrowLeft', preventDefault: function () {} });
navCase.panel.fire('keydown', { key: 'ArrowLeft', preventDefault: function () {} });
ok(navCase.doc.activeElement === navCase.chips[navCase.chips.length - 1], '← 到第一项后回环到末项');
navCase.chips[3].focus();
navCase.panel.fire('keydown', { key: 'Home', preventDefault: function () {} });
ok(navCase.doc.activeElement === navCase.chips[0], 'Home 到首项');
navCase.panel.fire('keydown', { key: 'End', preventDefault: function () {} });
ok(navCase.doc.activeElement === navCase.chips[navCase.chips.length - 1], 'End 到末项');
const enterCase = open('bash');
enterCase.chips[2].focus();
enterCase.panel.fire('keydown', { key: 'Enter', preventDefault: function () {} });
eq(enterCase.calls, [enterCase.langs[2]], 'Enter 选中当前聚焦项');

// 焦点在输入框里时方向键不应被面板吞掉
const typingCase = open('bash');
typingCase.input.focus();
typingCase.panel.fire('keydown', { key: 'ArrowLeft', preventDefault: function () {} });
ok(typingCase.doc.activeElement === typingCase.input, '焦点在输入框时方向键交给输入框（面板不抢）');

// ---------- 5) 结构 / 可访问性 / CSS 钩子 ----------
console.log('\n[5] 结构与 CSS');
const s = pickerSrc;
ok(s.indexOf('datalist') < 0, '不再使用 datalist');
ok(s.indexOf('list\'') < 0 && s.indexOf('"list"') < 0, '不再给输入框挂 list 属性');
ok(s.indexOf('style.cssText') < 0, '不再用内联 style.cssText（样式全部在 css/style.css）');
ok(s.indexOf('textarea') < 0, '没有 textarea（用户看不到源码）');
ok(s.indexOf('input.addEventListener(\'input\'') < 0, '输入框不参与筛选（没有 input 事件监听去重建列表）');

ok(withBash.panel.getAttribute('role') === 'dialog', '面板 role="dialog"');
ok(withBash.panel.getAttribute('aria-modal') === 'true', '面板 aria-modal="true"');
ok(!!withBash.panel.getAttribute('aria-label'), '面板有 aria-label');
ok(withBash.closeBtn.getAttribute('aria-label') === '关闭', '关闭按钮有 aria-label');
ok(!!withBash.input.getAttribute('aria-label'), '输入框有 aria-label');
ok(/不筛选/.test(withBash.input.placeholder), '输入框 placeholder 说明「不筛选上面的列表」');
ok(withBash.panel.classList.contains('code-lang-panel'), '面板根节点用 .code-lang-panel');
ok(withBash.mask.classList.contains('code-lang-mask'), '遮罩用 .code-lang-mask');

const neededClasses = [
  'code-lang-mask', 'code-lang-panel', 'code-lang-header', 'code-lang-title-wrap',
  'code-lang-title', 'code-lang-current', 'code-lang-close', 'code-lang-body',
  'code-lang-group', 'code-lang-group-title', 'code-lang-grid', 'code-lang-chip',
  'code-lang-footer', 'code-lang-footer-label', 'code-lang-input', 'code-lang-apply'
];
neededClasses.forEach(function (c) {
  ok(s.indexOf(c) >= 0, '面板用到 ' + c);
  ok(cssSrc.indexOf('.' + c) >= 0, 'css/style.css 有 .' + c + ' 规则');
});
ok(cssSrc.indexOf('.code-lang-chip.is-current') >= 0, '当前项有独立的 .is-current 样式');
ok(cssSrc.indexOf('.code-lang-chip:focus-visible') >= 0, '候选有 :focus-visible 焦点环');
// 分组间距走 .code-lang-body 的 grid gap（两栏布局里 margin-top 会与 gap 叠成一坨）
const bodyCss = cssSrc.slice(cssSrc.indexOf('.code-lang-body {'));
const bodyBlock = bodyCss.slice(0, bodyCss.indexOf('}'));
ok(/display:\s*grid/.test(bodyBlock), '分组容器用 grid 排两栏（短组不必各占一整行）');
ok(/gap:\s*/.test(bodyBlock), '分组之间的间距由 gap 提供');
ok(cssSrc.indexOf('.code-lang-panel') >= 0 && /max-height:\s*min\(/.test(cssSrc.slice(cssSrc.indexOf('.code-lang-panel'))),
  '面板有 max-height 约束（候选多时不会顶出视口）');
ok(cssSrc.indexOf('.code-lang-body') >= 0 && /overflow-y:\s*auto/.test(cssSrc.slice(cssSrc.indexOf('.code-lang-body'))),
  '候选区自己滚动（头尾固定）');
ok(/\@media\s*\(max-width:\s*560px\)/.test(cssSrc.slice(cssSrc.indexOf('.code-lang-input'))),
  '窄屏有折行适配');

// 用到的 CSS 变量必须真实存在于 :root（写错变量名不报错，只是样式静默失效）
const varRe = /var\((--[a-z0-9-]+)/g;
const usedVars = {};
const cssSlice = cssSrc.slice(cssSrc.indexOf('.code-lang-mask'));
let mVar;
while ((mVar = varRe.exec(cssSlice))) usedVars[mVar[1]] = 1;
const rootIdx = cssSrc.indexOf(':root');
const rootBlock = cssSrc.slice(rootIdx, cssSrc.indexOf('\n}', rootIdx));
Object.keys(usedVars).forEach(function (v) {
  ok(rootBlock.indexOf(v + ':') >= 0, 'CSS 变量存在：' + v);
});

// ---------- 结果 ----------
console.log('\n' + (failures === 0 ? '✓' : '✗') + ' 共 ' + checks + ' 项断言，失败 ' + failures + ' 项');
process.exit(failures === 0 ? 0 : 1);
