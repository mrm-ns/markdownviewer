#!/usr/bin/env node
/* ============================================================
 * v1.1.45 自测：整页编辑打开时滚到「当前正在读的那一行」
 *
 * 运行：node tests/page_editor_scroll_selfcheck.js              退出码 0 = 通过
 * 反向验证 1（断言取反，run_all 用这个）：REVERSE=1 node tests/page_editor_scroll_selfcheck.js → 应全红（exit 1）
 * 反向验证 2（回归复现）：MUTATE_FIRSTLINE=1 node tests/page_editor_scroll_selfcheck.js → 必须红
 *   （把定位改回 v1.1.44 的行为：固定第 1 行 —— 正是本次要修的症状）
 *
 * 为什么用桩测试（§7）：定位的**正确性**由「判定线读到哪一行 / 光标落在哪 / 滚多少」决定。
 * 本测试把 src/ 里**真实的** resolvePageEditorLine / sourceLineStartOffset / pickSourceLineAtPoint /
 * pageEditorScrollTopForLine / pageEditorMirrorScrollTop / applyPageEditorInitialSelection /
 * openPageEditor / closePageEditorNow 一起求值，用最小 DOM 桩驱动 ——
 * 跑的是线上同一条代码路径（不是字符串断言）。浏览器是否真的按 scrollTop 滚动是浏览器契约，不在这里测。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const filesSrc = fs.readFileSync(path.join(ROOT, 'src', '24-core-files.js'), 'utf8');
const fenceSrc = fs.readFileSync(path.join(ROOT, 'src', '30-core-fence.js'), 'utf8');
const bundled = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');

const REVERSE = process.env.REVERSE === '1';
const MUTATE_FIRSTLINE = process.env.MUTATE_FIRSTLINE === '1';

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

// ---------- 抽取：按花括号配对切出一个函数（跳过字符串 / 注释里的花括号，与其它自测同口径） ----------
function grab(src, name) {
  const re = new RegExp('(?:^|\\n)(\\s*)(?:async\\s+)?function ' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) throw new Error('找不到函数 ' + name);
  const start = m.index + (m[0].charAt(0) === '\n' ? 1 : 0);
  let i = src.indexOf('{', start);
  if (i < 0) throw new Error('函数 ' + name + ' 没有函数体');
  let depth = 0;
  let j = i;
  let state = 0; // 0=code 1=' 2=" 3=` 4=// 5=/*
  for (; j < src.length; j++) {
    const ch = src[j];
    const next = src[j + 1];
    if (state === 0) {
      if (ch === "'") state = 1;
      else if (ch === '"') state = 2;
      else if (ch === '`') state = 3;
      else if (ch === '/' && next === '/') { state = 4; j++; }
      else if (ch === '/' && next === '*') { state = 5; j++; }
      else if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { j++; break; } }
    } else if (state === 1) {
      if (ch === '\\') j++;
      else if (ch === "'") state = 0;
    } else if (state === 2) {
      if (ch === '\\') j++;
      else if (ch === '"') state = 0;
    } else if (state === 3) {
      if (ch === '\\') j++;
      else if (ch === '`') state = 0;
    } else if (state === 4) {
      if (ch === '\n') state = 0;
    } else if (state === 5) {
      if (ch === '*' && next === '/') { state = 0; j++; }
    }
  }
  return src.slice(start, j);
}

// ---------- 真实函数体 ----------
const POS_FNS = ['pickSourceLineAtPoint', 'sourceLineStartOffset',
  'collectSourceLineBlocks', 'resolvePageEditorLine'];
const FENCE_FNS = ['isPageEditorOpen', 'isPageEditorDirty', 'updatePageEditorStatus',
  'openPageEditor', 'closePageEditorNow', 'pageEditorEstimatedScrollTop',
  'pageEditorMirrorScrollTop', 'pageEditorScrollTopForLine', 'applyPageEditorInitialSelection'];

let posBodies = POS_FNS.map((n) => grab(filesSrc, n));
const fenceBodies = FENCE_FNS.map((n) => grab(fenceSrc, n));
if (MUTATE_FIRSTLINE) {
  // 反向验证 2：把「打开时定位」改回 v1.1.44 的固定第 1 行（这正是本次修的问题）
  const idx = fenceBodies.findIndex((b) => /function openPageEditor\s*\(/.test(b));
  const before = fenceBodies[idx];
  if (!before || before.indexOf('applyPageEditorInitialSelection(textarea);') < 0) {
    throw new Error('MUTATE_FIRSTLINE 替换失败：找不到 applyPageEditorInitialSelection(textarea);');
  }
  fenceBodies[idx] = before.replace('applyPageEditorInitialSelection(textarea);',
    'textarea.setSelectionRange(0, 0);\n    textarea.scrollTop = 0;');
}

// ---------- 最小 DOM 桩 ----------
function makeEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    hidden: false,
    style: {},
    _attrs: {},
    _cls: new Set(),
    children: [],
    parentNode: null,
    textContent: '',
    value: '',
    scrollTop: 0,
    clientWidth: 0,
    clientHeight: 0,
    scrollHeight: 0,
    selectionCalls: [],
    focusCalls: 0,
    inputEvents: 0,
    appendChild(c) { el.children.push(c); c.parentNode = el; return c; },
    removeChild(c) {
      const i = el.children.indexOf(c);
      if (i >= 0) el.children.splice(i, 1);
      c.parentNode = null;
      return c;
    },
    addEventListener(t, fn) { (el._handlers = el._handlers || {})[t] = fn; },
    setAttribute(k, v) { el._attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(el._attrs, k) ? el._attrs[k] : null; },
    setSelectionRange(s, e) { el.selectionCalls.push([s, e]); },
    dispatchEvent(ev) { if (ev && ev.type === 'input') el.inputEvents++; return true; },
    focus() { el.focusCalls++; },
    remove() { if (el.parentNode) el.parentNode.removeChild(el); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }; }
  };
  el.classList = {
    add(c) { el._cls.add(c); },
    remove(c) { el._cls.delete(c); },
    contains(c) { return el._cls.has(c); },
    toggle(c, on) { if (on === undefined ? !el._cls.has(c) : on) el._cls.add(c); else el._cls.delete(c); }
  };
  return el;
}

function blockEl(line, top, bottom) {
  const el = makeEl('p');
  el.setAttribute('data-source-line', String(line));
  el.getBoundingClientRect = () => ({ top: top, bottom: bottom, left: 0, right: 800, width: 800, height: bottom - top });
  return el;
}

/**
 * opts:
 *   text         文档源码（默认 40 行）
 *   scrollTop    .content 的滚动位置
 *   windowScrollY
 *   blocks       [{line, top, bottom}]，渲染后的 data-source-line 块
 *   getComputedStyle  默认 () => null（走兜底估算）；给对象则走镜像测量
 *   createElement     默认 null（没有 createElement）
 */
function makeEnv(opts) {
  opts = opts || {};
  const ids = {};
  const byId = (id) => (ids[id] = ids[id] || makeEl(id));
  const contentEl = makeEl('div');
  contentEl.scrollTop = opts.scrollTop || 0;
  contentEl.getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 800, width: 800, height: 800 });
  const bodyEl = makeEl('body');
  const removed = [];
  const oldRemove = bodyEl.removeChild;
  bodyEl.removeChild = (c) => { removed.push(c); return oldRemove(c); };
  const markdownEl = makeEl('div');
  const blocks = (opts.blocks || []).map((b) => blockEl(b.line, b.top, b.bottom));
  markdownEl.querySelectorAll = () => blocks;
  const created = [];
  if (opts.createElement) {
    const inner = opts.createElement;
    var createElement = function (tag) { const el = inner(tag); created.push(el); return el; };
  } else {
    var createElement = null;
  }
  const doc = {
    getElementById: (id) => (id === 'markdown-body' ? markdownEl : byId(id)),
    querySelector: (sel) => (sel === '.content' ? contentEl : null),
    querySelectorAll: () => [],
    body: bodyEl,
    documentElement: { getBoundingClientRect: () => ({ top: 0 }), clientHeight: 800, scrollTop: 0 },
    createElement: createElement,
    addEventListener() {},
    visibilityState: 'visible'
  };
  ids['page-editor'] = makeEl('div');
  ids['page-editor'].hidden = true;
  const textarea = makeEl('textarea');
  textarea.clientWidth = opts.textareaWidth == null ? 800 : opts.textareaWidth;
  textarea.clientHeight = 400;
  textarea.scrollHeight = opts.scrollHeight == null ? 10000 : opts.scrollHeight;
  ids['page-editor-textarea'] = textarea;
  ids['page-editor-status'] = makeEl('div');
  ids['btn-page-editor-cancel'] = makeEl('button');
  ids['page-editor-title'] = makeEl('div');

  const text = opts.textNull ? null
    : (opts.text == null ? Array.from({ length: 40 }, (_, i) => 'line ' + i).join('\n') : opts.text);
  const state = { currentText: text, currentPath: 'notes/long.md' };
  const toasts = [];
  const win = {
    getComputedStyle: opts.getComputedStyle || (() => null),
    scrollY: opts.windowScrollY || 0,
    innerHeight: 800,
    addEventListener() {}
  };

  const factory = new Function(
    'document', 'state', 'toast', 'window',
    'const layerStack = [];\n' +
    'const OUTLINE_ACTIVE_OFFSET = 96;\n' +
    'const PAGE_EDITOR_MIRROR_MAX_CHARS = 200000;\n' +
    "let pageEditorOriginal = '', pageEditorDiscardArmed = false, pageEditorPath = '';\n" +
    'let pageEditorTargetLine = 0;\n' +
    'let pageEditorStatusTimer = null;\n' +
    'function pushLayer(name, close) { layerStack.push({ name: name, close: close }); }\n' +
    'function popLayer(name) { for (let i = layerStack.length - 1; i >= 0; i--) if (layerStack[i].name === name) { layerStack.splice(i, 1); return; } }\n' +
    'function requestClosePageEditor() { closePageEditorNow(); }\n' +
    posBodies.join('\n') + '\n' + fenceBodies.join('\n') + '\n' +
    'return {\n' +
    '  openPageEditor: openPageEditor, closePageEditorNow: closePageEditorNow,\n' +
    '  isPageEditorOpen: isPageEditorOpen, isPageEditorDirty: isPageEditorDirty,\n' +
    '  resolvePageEditorLine: resolvePageEditorLine,\n' +
    '  pageEditorScrollTopForLine: pageEditorScrollTopForLine,\n' +
    '  applyPageEditorInitialSelection: applyPageEditorInitialSelection,\n' +
    '  getTargetLine: function () { return pageEditorTargetLine; },\n' +
    '  getOriginal: function () { return pageEditorOriginal; }\n' +
    '};\n'
  );
  const api = factory(doc, state, (m) => toasts.push(m), win);
  return { api, doc, ids, state, contentEl, textarea, bodyEl, created, removed, toasts };
}

// ==================================================================
console.log('\n[1] pickSourceLineAtPoint：像素 → 源码行（纯逻辑）');

// 用真实的 pickSourceLineAtPoint / sourceLineStartOffset：单独构造最小求值环境
const pickFn = (function () {
  const f = new Function('blocks', 'lineY', posBodies[0] + '\nreturn pickSourceLineAtPoint(blocks, lineY);');
  return f;
})();
const startFn = (function () {
  const f = new Function('text', 'lineIndex', posBodies[1] + '\nreturn sourceLineStartOffset(text, lineIndex);');
  return f;
})();

eq(pickFn([{ line: 0, top: 10, bottom: 40 }, { line: 5, top: 100, bottom: 140 }], 50), 0,
  'P1 判定线落在两块之间 → 取上一块（第 0 行）');
eq(pickFn([{ line: 0, top: 10, bottom: 40 }, { line: 5, top: 100, bottom: 140 }], 100), 5,
  'P2 判定线正好等于某块顶边 → 取该块（第 5 行）');
eq(pickFn([], 96), 0, 'P3 空数组 → 0（第 1 行）');
eq(pickFn([{ line: 3, top: 200, bottom: 240 }, { line: 9, top: 300, bottom: 340 }], 96), 0,
  'P4 全部在判定线下方 → 0');
eq(pickFn([{ line: 0, top: 5 }, { line: 1, top: 20 }, { line: 2, top: 60 }, { line: 3, top: 200 }], 96), 2,
  'P5 多个候选 → 取下标最大的那个（第 2 行）');
eq(pickFn([null, { line: 7, top: 30 }], 96), 7, 'P6 空元素被跳过，不影响结果');

// ==================================================================
console.log('\n[2] sourceLineStartOffset：行号 → 行首字符偏移');
eq(startFn('a\nbb\nccc', 0), 0, 'S1 第 1 行行首 = 0');
eq(startFn('a\nbb\nccc', 1), 2, 'S2 第 2 行行首 = 2');
eq(startFn('a\nbb\nccc', 2), 5, 'S3 第 3 行行首 = 5');
eq(startFn('a\nbb\nccc', 9), 8, 'S4 行号越界 → 末尾（setSelectionRange 不能越界）');
eq(startFn('', 3), 0, 'S5 空源码 → 0');
eq(startFn(null, 2), 0, 'S6 null 源码 → 0（不抛错）');
eq(startFn('a\nbb\nccc', -1), 0, 'S7 负数行号 → 夹到 0');

// ==================================================================
console.log('\n[3] resolvePageEditorLine：判定线 → 当前行（真实函数 + 桩 DOM）');
{
  const env = makeEnv({
    scrollTop: 300,
    blocks: [
      { line: 0, top: -400, bottom: -360 },   // 已滚出视口
      { line: 5, top: 40, bottom: 80 },
      { line: 10, top: 200, bottom: 260 },
      { line: 20, top: 600, bottom: 660 }
    ]
  });
  eq(env.api.resolvePageEditorLine(), 5, 'R1 判定线 96px 落在第 5 行块内 → 返回 5');
}
{
  const env = makeEnv({ scrollTop: 0, blocks: [{ line: 0, top: 20, bottom: 60 }, { line: 4, top: 400 }] });
  eq(env.api.resolvePageEditorLine(), 0, 'R2 正文在顶部 → 0（保持第 1 行，不跳到第 2~3 行）');
}
{
  const env = makeEnv({ scrollTop: 500, blocks: [] });
  eq(env.api.resolvePageEditorLine(), 0, 'R3 一个块都没有（空文档 / 未渲染）→ 0');
  eq(env.api.openPageEditor === undefined, false, 'R3b openPageEditor 仍然可调用（算不出来不能阻止打开）');
}
{
  // 量尺寸抛异常（无 layout 的环境）：不能让打开编辑面跟着失败
  const env = makeEnv({ scrollTop: 500, blocks: [] });
  env.contentEl.getBoundingClientRect = () => { throw new Error('no layout'); };
  eq(env.api.resolvePageEditorLine(), 0, 'R4 getBoundingClientRect 抛异常 → 回落 0，不抛错');
}

// ==================================================================
console.log('\n[4] openPageEditor：光标落行首 + 滚到该行 + 定位不算修改');
{
  const env = makeEnv({
    scrollTop: 360,
    blocks: [{ line: 0, top: -500, bottom: -460 }, { line: 10, top: 30, bottom: 70 },
      { line: 20, top: 200, bottom: 260 }],
    getComputedStyle: null,
    windowScrollY: 0
  });
  const { api, ids, textarea, state } = env;
  api.openPageEditor();
  eq(ids['page-editor'].hidden, false, 'O1 弹层打开');
  eq(api.getTargetLine() === 10, true, 'O2 目标行 = 判定线所在行（10）');
  // 兜底估算：line 10 × 13.5×1.6 = 216（真实函数里从 getComputedStyle 读不到就按 13.5/1.6 兜底）
  eq(textarea.scrollTop, Math.round(10 * 13.5 * 1.6), 'O3 textarea 滚到目标行（估算路线）');
  eq(textarea.selectionCalls.length, 1, 'O4 setSelectionRange 恰好调用一次');
  eq(textarea.selectionCalls[0], [startFn(state.currentText, 10), startFn(state.currentText, 10)],
    'O5 光标落在目标行行首（start=end=该行行首偏移）');
  eq(textarea.value, state.currentText, 'O6 textarea.value 与原文逐字节一致');
  eq(api.isPageEditorDirty(), false, 'O7 未被判脏（定位不算修改）');
  eq(textarea.inputEvents, 0, 'O8 没有派发 input 事件');
  eq(api.getOriginal(), state.currentText, 'O9 pageEditorOriginal 未被定位改动');

  // 已经打开时再点「编辑整页」：只交回焦点，绝不重新定位（会把用户正在滚的编辑面拽走）
  const before = textarea.selectionCalls.length;
  api.openPageEditor();
  eq(textarea.selectionCalls.length, before, 'O10 重复打开不重新定位');
  eq(api.getTargetLine(), 10, 'O11 重复打开不改目标行');

  api.closePageEditorNow();
  eq(api.getTargetLine(), 0, 'O12 关闭后清空 pageEditorTargetLine（下一篇不继承定位）');

  // 关掉后滚回顶部再打开 → 第 1 行
  env.contentEl.scrollTop = 0;
  api.openPageEditor();
  eq(textarea.scrollTop, 0, 'O13 滚回顶部重开 → 停在第 1 行');
  eq(textarea.selectionCalls[textarea.selectionCalls.length - 1], [0, 0], 'O14 光标在第 1 行行首');
  eq(api.isPageEditorDirty(), false, 'O15 顶部重开也没判脏');
}

// ==================================================================
console.log('\n[5] 边界：空文档 / 未打开文档');
{
  const env = makeEnv({ text: '', scrollTop: 0 });
  env.api.openPageEditor();
  eq(env.ids['page-editor'].hidden, false, 'E1 空字符串文档仍能打开（currentText == null 才拒绝）');
  eq(env.textarea.scrollTop, 0, 'E2 空文档滚到 0');
  eq(env.api.getTargetLine(), 0, 'E3 空文档目标行 0');
}
{
  const env = makeEnv({ textNull: true });
  env.api.openPageEditor();
  eq(env.ids['page-editor'].hidden, true, 'E4 currentText == null → 不打开');
  eq(env.toasts.length, 1, 'E5 仍提示「请先打开一个文档」');
}

// ==================================================================
console.log('\n[6] 路线 A（镜像测量）与路线 B（比例估算）的取舍');
{
  // 镜像：样式从 getComputedStyle 读、标记 offsetTop 即 scrollTop、测完必须摘掉
  const lineHeight = 21.6;
  let createCount = 0;
  const env = makeEnv({
    scrollTop: 360,
    blocks: [{ line: 10, top: 30, bottom: 70 }, { line: 20, top: 200, bottom: 260 }],
    textareaWidth: 800,
    getComputedStyle: () => ({
      paddingLeft: '16px', paddingRight: '16px',
      fontFamily: 'monospace', fontSize: '13.5px', fontWeight: '400', fontStyle: 'normal',
      lineHeight: '21.6px', letterSpacing: 'normal', tabSize: '2'
    }),
    createElement: (tag) => {
      createCount++;
      const el = makeEl(tag);
      if (tag === 'span') {
        Object.defineProperty(el, 'offsetTop', {
          get() {
            const mirror = el.parentNode;
            const txt = mirror ? String(mirror.textContent) : '';
            const newlines = txt.split('\n').length - 1;   // 目标行之前的行数
            return newlines * lineHeight;
          }
        });
      }
      return el;
    }
  });
  const { api, textarea, removed } = env;
  api.openPageEditor();
  eq(api.getTargetLine() === 10, true, 'M1 目标行 10');
  eq(Math.round(10 * lineHeight), textarea.scrollTop, 'M2 镜像测量得到精确 scrollTop（不走估算）');
  eq(removed.length, 1, 'M3 镜像量完立即从 DOM 摘掉（不留整篇源码副本）');
  eq(createCount, 2, 'M4 只建了「镜像容器 + 标记」两个节点');
}
{
  // 超过阈值 → 直接走估算，不构造镜像（200k 字符的镜像会把内存和布局都拖垮）
  const long = Array.from({ length: 30000 }, (_, i) => 'row ' + i).join('\n'); // ~250k 字符
  let createCount = 0;
  const env = makeEnv({
    text: long,
    scrollTop: 300,
    blocks: [{ line: 17000, top: 30, bottom: 70 }],
    scrollHeight: 17000 * 21.6 * 2,
    getComputedStyle: () => ({ paddingLeft: '16px', paddingRight: '16px', fontFamily: 'monospace',
      fontSize: '13.5px', lineHeight: '21.6px', letterSpacing: 'normal', tabSize: '2' }),
    createElement: (tag) => { createCount++; return makeEl(tag); }
  });
  const { api, textarea } = env;
  api.openPageEditor();
  eq(api.getTargetLine() === 17000, true, 'M5 大文档目标行仍是 17000');
  eq(createCount, 0, 'M6 超过 PAGE_EDITOR_MIRROR_MAX_CHARS → 不建镜像，走比例估算');
  eq(textarea.scrollTop, Math.round(17000 * 13.5 * 1.6), 'M7 估算按行高 × 行号');
}
{
  // 镜像构造不可用（没有 createElement / 拿不到 clientWidth）→ 回退估算，仍然要滚
  const env = makeEnv({ scrollTop: 360, blocks: [{ line: 10, top: 30, bottom: 70 }] });
  const { api, textarea } = env;
  api.openPageEditor();
  eq(api.getTargetLine() === 10, true, 'M8 无 createElement 时目标行仍算对');
  eq(textarea.scrollTop > 0, true, 'M9 回退估算仍滚到目标行（宁可差几行也不能不滚）');
  eq(textarea.selectionCalls[0], [startFn(env.state.currentText, 10), startFn(env.state.currentText, 10)],
    'M10 回退路线光标同样落在行首');
}

// ==================================================================
console.log('\n[7] 静态约束（防止改回固定第 1 行 / 顺序被挪）');
{
  const openSrc = grab(fenceSrc, 'openPageEditor');
  const closeSrc = grab(fenceSrc, 'closePageEditorNow');
  const applySrc = grab(fenceSrc, 'applyPageEditorInitialSelection');
  const resolveIdx = openSrc.indexOf('pageEditorTargetLine = resolvePageEditorLine();');
  const lockIdx = openSrc.indexOf("document.body.classList.add('page-editor-open')");
  const hiddenIdx = openSrc.indexOf('overlay.hidden = false');
  const applyIdx = openSrc.indexOf('applyPageEditorInitialSelection(textarea)');

  ok(resolveIdx >= 0, 'T1 openPageEditor 先读判定线（pageEditorTargetLine = resolvePageEditorLine()）');
  ok(resolveIdx >= 0 && lockIdx >= 0 && resolveIdx < lockIdx,
    'T2 判定线必须在加 page-editor-open 锁之前读（锁后 .content 滚动状态可能被清零）');
  ok(hiddenIdx >= 0 && applyIdx >= 0 && hiddenIdx < applyIdx,
    'T3 弹层可见之后才写 scrollTop / 光标（隐藏的 textarea 量不到宽度）');
  ok(openSrc.indexOf('setSelectionRange(0, 0)') < 0, 'T4 不再固定把光标放到第 1 行');
  ok(/\n\s{4}textarea\.scrollTop = 0;/.test(openSrc) === false, 'T5 不再固定把编辑面滚到顶部');
  ok(openSrc.indexOf('dispatchEvent') < 0, 'T6 定位不派发任何事件（派 input 会被当成修改）');
  ok(applySrc.indexOf('setSelectionRange(offset, offset)') >= 0, 'T7 光标落点是「行首偏移, 行首偏移」');
  ok(applySrc.indexOf('sourceLineStartOffset') >= 0, 'T8 行首偏移由 sourceLineStartOffset 算（不靠搜索）');
  ok(closeSrc.indexOf('pageEditorTargetLine = 0') >= 0, 'T9 关闭时必须清空目标行');
  ok(grab(filesSrc, 'resolvePageEditorLine').indexOf('OUTLINE_ACTIVE_OFFSET') >= 0,
    'T10 判定线与大纲高亮同口径（OUTLINE_ACTIVE_OFFSET）');
  ok(grab(filesSrc, 'resolvePageEditorLine').indexOf('scrolled <= 0') >= 0,
    'T11 正文在顶部时明确返回第 1 行');

  // 拼接产物里每个新函数只有一个定义（两份必然有一份先走偏）
  ['pickSourceLineAtPoint', 'sourceLineStartOffset', 'collectSourceLineBlocks', 'resolvePageEditorLine',
   'pageEditorEstimatedScrollTop', 'pageEditorMirrorScrollTop', 'pageEditorScrollTopForLine',
   'applyPageEditorInitialSelection'].forEach((fn) => {
    eq((bundled.match(new RegExp('^  (?:async )?function ' + fn + '\\(', 'gm')) || []).length, 1,
      'T12 ' + fn + ' 在拼接产物里只有一个定义');
  });
  eq((bundled.match(/document\.body\.classList\.add\('page-editor-open'\)/g) || []).length, 1,
    'T13 page-editor-open 只有一个加锁点');
}

// ==================================================================
console.log('\n' + (failures ? '✗ 失败 ' + failures + ' 项（共 ' + checks + ' 项）' : '✓ 全部通过（共 ' + checks + ' 项）'));
if (MUTATE_FIRSTLINE && failures === 0) {
  console.log('✗ MUTATE_FIRSTLINE 没有让自测变红（变异未被检出）');
  process.exit(1);
}
process.exit(failures ? 1 : 0);
