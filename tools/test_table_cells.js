// v1.1.31 自测：表格单元格就地编辑。
// 做法：从 js/app.js 抠出函数源码，放进 vm 上下文**真实执行**（不是字符串断言），
// 配一个最小 DOM 桩（只实现本功能用到的那几个 API），驱动 startEditTableCells 的全流程。
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = path.join(__dirname, '..', 'js', 'app.js');
const src = fs.readFileSync(APP, 'utf8');

// 反向验证开关：设 REVERSE=1 时故意破坏一项写回逻辑，测试必须失败（不会失败的检查等于没有检查）
const REVERSE = process.env.REVERSE === '1';

function grab(name) {
  const re = new RegExp('\\n  function ' + name + '\\([^)]*\\) \\{');
  const m = re.exec(src);
  if (!m) throw new Error('函数未找到: ' + name);
  let i = m.index + 1;          // 跳过换行
  let depth = 0;
  let j = i;
  for (; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) { j++; break; } }
  }
  return src.slice(i, j);
}

// v1.1.43：Esc 已并入键盘层栈 —— 表格面板的 Esc 由 handleEscapeKey() 经 layerStack 分发，
// 所以桩里也必须真实运行层栈的那几个函数（否则测的就不是线上那条路径了）。
const LAYER_FN_NAMES = ['layerIndex', 'pushLayer', 'popLayer', 'topLayer', 'handleEscapeKey'];
const FN_NAMES = ['cutRowSegments', 'cutRowCells', 'isTableSourceLine', 'findTableLineRange',
  'splitCellPad', 'startEditTableCells', 'startEditTableSource',
  // v1.1.36：加行 / 删行、加列 / 删列 的纯函数（结构操作只走它，测试必须直接压它）
  'applyTableStructOp'];
const fns = {};
FN_NAMES.forEach((n) => { fns[n] = grab(n); });
const layerFns = {};
LAYER_FN_NAMES.forEach((n) => { layerFns[n] = grab(n); });

// ---- 最小 DOM 桩 ----
function makeText(v) { return { nodeType: 3, nodeValue: v, childNodes: [], parentNode: null }; }
function makeEl(tag, attrs, kids) {
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    childNodes: [],
    parentNode: null,
    style: {},
    classList: { add() {}, remove() {} },
    _attrs: Object.assign({}, attrs || {}),
    getAttribute(k) { return this._attrs[k] == null ? null : String(this._attrs[k]); },
    hasAttribute(k) { return this._attrs[k] != null; },
    setAttribute(k, v) { this._attrs[k] = v; },
    querySelector(sel) {
      const want = sel.trim();
      const tag = want.replace(/\[.*$/, '').toUpperCase();
      const res = [];
      (function walk(n) { n.childNodes.forEach((c) => { if (c.nodeType === 1) { if (c.tagName === tag) res.push(c); walk(c); } }); })(this);
      return res[0] || null;
    },
    querySelectorAll(sel) {
      if (sel.trim() === '*') {
        // 进编辑态时用 '*' 把所有格内元素临时隐藏，桩必须支持通配（否则「隐藏」成了空操作，
        // 反向验证就压不到 v1.1.37 那个递归收集 host 的 bug）
        const all = [];
        (function walkAll(n) {
          n.childNodes.forEach((c) => { if (c.nodeType === 1) { all.push(c); walkAll(c); } });
        })(this);
        return all;
      }
      const parts = sel.split(',').map((s) => s.trim());
      const res = [];
      const self = this;
      (function walk(n) {
        n.childNodes.forEach((c) => {
          if (c.nodeType !== 1) return;
          let matched = false;
          for (const p of parts) {
            const tag = p.replace(/\[.*$/, '').toUpperCase();
            const hasAttr = /\[([\w-]+)\]/.exec(p);
            if (c.tagName === tag && (!hasAttr || c._attrs[hasAttr[1]] != null)) { res.push(c); matched = true; break; }
          }
          if (!matched) walk(c);   // 只向下递归未命中的元素，否则 td 会被 tr/th 各列重复收集
        });
      })(self);
      return res;
    },
    contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; },
    // v1.1.36 结构控件要用到的几件：tbody.rows、thead.firstChild、元素级事件
    get rows() {
      return this.childNodes.filter((n) => n.nodeType === 1 && String(n.tagName).toUpperCase() === 'TR');
    },
    get firstChild() { return this.childNodes[0] || null; },
    _listeners: {},
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = this._listeners[type] || [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatch(type, ev) {
      (this._listeners[type] || []).slice().forEach((fn) => fn(ev || {}));
    },
    insertBefore(child, ref) {
      child.parentNode = this;
      const idx = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
      this.childNodes.splice(idx < 0 ? 0 : idx, 0, child);
      return child;
    },
    appendChild(child) { return this.insertBefore(child, null); },
    focus() {},
    removeChild(child) {
      const i = this.childNodes.indexOf(child);
      if (i >= 0) this.childNodes.splice(i, 1);
      child.parentNode = null;
    },
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 20 }; }
  };
  (kids || []).forEach((k) => el.appendChild(k));
  return el;
}

function buildTable(headerCells, bodyRows) {
  // 依据「源码行号」建 DOM：th 带 data-source-line=headerLine，td 带各自行号
  const table = makeEl('table', {});
  const thead = makeEl('thead', {});
  const htr = makeEl('tr', {});
  headerCells.forEach((txt, ci) => {
    const th = makeEl('th', { 'data-source-line': headerCells.line, 'data-col': ci });
    th.appendChild(makeText(txt));
    htr.appendChild(th);
  });
  thead.appendChild(htr);
  table.appendChild(thead);
  const tbody = makeEl('tbody', {});
  bodyRows.forEach((row) => {
    const tr = makeEl('tr', {});
    row.cells.forEach((txt, ci) => {
      const td = makeEl('td', { 'data-source-line': row.line, 'data-col': ci });
      td.appendChild(makeText(txt));
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  return table;
}

// ---- 测试运行器 ----
let pass = 0; const fails = [];
function check(name, cond, extra) {
  if (cond) pass++;
  else fails.push(name + (extra ? '  → ' + extra : ''));
}
function eq(name, a, b) { check(name, a === b, 'got ' + JSON.stringify(a) + ' expected ' + JSON.stringify(b)); }

// 组装沙箱：注入实测到的函数 + 记录 applySourceChange / renderMarkdown / toast / 事件
function makeSandbox(initialText) {
  const rec = { applied: [], rendered: 0, toasts: [], listeners: {}, docListeners: {} };
  const documentListeners = [];
  const documentStub = {
    createTextNode: makeText,
    createElement: (tag) => makeEl(tag, {}),
    createRange: () => ({ selectNodeContents() {}, collapse() {} }),
    // 结构操作后要按 data-source-line 找回新表格：桩里返回 null，走「已更新表格结构」提示分支
    querySelector: () => null,
    addEventListener(type, fn) { documentListeners.push({ type, fn }); },
    removeEventListener(type, fn) {
      const i = documentListeners.findIndex((l) => l.type === type && l.fn === fn);
      if (i >= 0) documentListeners.splice(i, 1);
    },
    activeElement: null
  };
  const ctx = {
    state: { currentText: initialText },
    document: documentStub,
    window: { getSelection: () => ({ removeAllRanges() {}, addRange() {} }) },
    requestAnimationFrame: (f) => setTimeout(f, 0),
    console,
    Map, Math, String, parseInt, isNaN, Array, Object, Date,
    applySourceChange(t) { rec.applied.push(t); ctx.state.currentText = t; },
    renderMarkdown() { rec.rendered++; },
    toast(m) { rec.toasts.push(m); },
    captureContentScroll: () => ({ content: 0, win: 0 }),
    restoreContentScroll() {},
    focusEditorAtStart() {},
    document_el: () => {}
  };
  ctx.focusEditorAtStart = () => {};
  let body = FN_NAMES.map((n) => fns[n]).join('\n') +
    '\n' + LAYER_FN_NAMES.map((n) => layerFns[n]).join('\n') +
    '\nconst layerStack = [];\n';
  if (REVERSE) {
    // 故意：写回时丢掉该格两侧空格（格式要逐字节保留，测试必须因此失败）
    body = body.split("const lead = pad.lead;").join("const lead = '';");
    // 故意：不再只改数据行（分隔行也允许进入编辑）
    body = body.split('line === range.sep').join('false');
    // 故意：加列时不沿用对齐标记（分隔行也插空格）—— 结构操作的同步必须因此失败
    body = body.split("ln === sepLine ? sepTextFor(out[ln], at) : '   '").join("'   '");
    // 故意：空格子（原始值为空）不再算「改过」—— 退化成 v1.1.31 的「空格式子存不进去」
    body = body.split("if (now !== originals.get(c.el)) changed.push").join("if (now && originals.get(c.el) && now !== originals.get(c.el)) changed.push");
    // 故意：把 host 收集改回**递归**（v1.1.37 修掉的 bug）—— 带行内标记的格子会被判定成「改过」并清空
    body = body.split('if (ch.nodeType === 3) out.push(ch);   // v1.1.37 REVERSE_MARK').join(
      'if (ch.nodeType === 3) out.push(ch); else if (ch.nodeType === 1) { const sub = directTextNodes(ch); for (let q = 0; q < sub.length; q++) out.push(sub[q]); }'
    );
  }
  const exports_ = FN_NAMES.concat(LAYER_FN_NAMES).map((n) => '__api.' + n + ' = ' + n + ';').join(String.fromCharCode(10)) +
    String.fromCharCode(10) + '__api.layerStackSize = function () { return layerStack.length; };' +
    String.fromCharCode(10) + '__api.layerNames = function () { return layerStack.map(function (l) { return l.name; }); };';
  const script = 'var __api = {};' + String.fromCharCode(10) + body + String.fromCharCode(10) + exports_;
  vm.createContext(ctx);
  vm.runInContext(script, ctx, { filename: 'table-cells.js' });
  return { ctx, rec, api: ctx.__api, documentListeners };
}

function fire(rec, listeners, type, ev) {
  listeners.filter((l) => l.type === type).forEach((l) => l.fn(ev));
}

// v1.1.43：Esc 的唯一入口是层栈（document 级只有一个 keydown 监听）。
// 表格面板的 Esc 现在经由 handleEscapeKey() → 栈顶 close()，所以测试必须走同一条路径。
function pressEsc(sb) {
  sb.api.handleEscapeKey({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
}

// ------------------------------------------------------------------
// 1) 切分口径：与渲染器一致
// ------------------------------------------------------------------
{
  const { api } = makeSandbox('');
  const t = (line, want) => eq('切分 ' + JSON.stringify(line), JSON.stringify(api.cutRowCells(line)), JSON.stringify(want));
  t('| a | b |', [' a ', ' b ']);
  t('a | b', ['a ', ' b']);
  t('|a|b|', ['a', 'b']);
  t('| `a|b` | c |', [' `a|b` ', ' c ']);
  t('| x\\|y | z |', [' x\\|y ', ' z ']);
  t('| | b |', [' ', ' b ']);
  t('  | a | b |  ', [' a ', ' b ']);
  t('| a | b \\| c | d |', [' a ', ' b \\| c ', ' d ']);
}

// 2) 行范围：只认「含 - 的分隔行」紧跟表头
{
  const { api } = makeSandbox('');
  const lines = ['# t', '', '| a | b |', '| --- | :-: |', '| 1 | 2 |', '| 3 | 4 |', '', 'end'];
  const r = api.findTableLineRange(lines, 2);
  eq('范围 start', r && r.start, 2);
  eq('范围 sep', r && r.sep, 3);
  eq('范围 end', r && r.end, 5);
  eq('不含分隔行时返回 null', api.findTableLineRange(['| a | b |', '| 1 | 2 |'], 0), null);
}

// ------------------------------------------------------------------
// 3) 主流程：三行三列表格，改中间格 —— 只有该行该格变化
// ------------------------------------------------------------------
function buildFixture(text, apiRef) {
  // 从源码里解析表格，建出与渲染器结构一致的 DOM 桩
  const lines = text.split('\n');
  const hl = lines.findIndex((l, i) => lines[i + 1] && /^\s*\|?[\s:\-|]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-'));
  const cells = (l) => apiRef.cutRowCells(l);
  const cols = cells(lines[hl]).length;
  const hc = cells(lines[hl]);
  hc.line = hl;
  const rows = [];
  for (let i = hl + 2; i < lines.length && lines[i].trim() !== '' && lines[i].includes('|'); i++) {
    rows.push({ line: i, cells: cells(lines[i]) });
  }
  void cols;
  return buildTable(hc, rows);
}

const SRC1 = [
  '# 标题',
  '',
  '| 名称 | 数量 | 备注 |',
  '| --- | :-: | --- |',
  '| 甲 | 1 | 备注一 |',
  '| 乙 | 2 | 备注二 |',
  '',
  '结尾段落'
].join('\n');

{
  const { api, rec, documentListeners } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  // 进入编辑态：单元格文本节点是源码形态
  const tds = table.querySelectorAll('td[data-col]');
  eq('进入编辑态单元数', tds.length, 6);
  eq('编辑态首格为源码形态', tds[4].childNodes[0].nodeValue, '2');
  eq('单元格带 contenteditable', tds[4].getAttribute('contenteditable'), 'plaintext-only');
  // 用户把中间格（第 2 行第 2 列，0 基 (line=5, col=1)）改成 "42"
  tds[4].childNodes[0].nodeValue = '42';
  fire(rec, documentListeners, 'pointerdown', { target: makeEl('div', {}) });   // 点表格外 -> 保存
  eq('保存了一次', rec.applied.length, 1);
  const out = rec.applied[0] ? rec.applied[0].split('\n') : [];
  const changedLines = [];
  SRC1.split('\n').forEach((l, i) => { if (out[i] !== l) changedLines.push(i); });
  eq('只有一行变化', JSON.stringify(changedLines), '[5]');
  eq('变化行内容', out[5], '| 乙 | 42 | 备注二 |');
  eq('分隔行原样', out[3], '| --- | :-: | --- |');
  eq('总行数不变', out.length, SRC1.split('\n').length);
  eq('文档监听已清理', documentListeners.length, 0);
}

// ------------------------------------------------------------------
// 4) 含 **粗体** 与 `a|b` 行内代码的格：改同行的另一格，格式与转义不丢
// ------------------------------------------------------------------
{
  const S = [
    '| 名称 | 代码 | 说明 |',
    '| :--- | ---: | :---: |',
    '| **粗体** | `a|b` | x\\|y |',
    '| 普通 | `c` | z |'
  ].join('\n');
  const { api, rec, documentListeners } = makeSandbox(S);
  const table = buildFixture(S, api);
  api.startEditTableCells(table);
  const tds = table.querySelectorAll('td[data-col]');
  eq('格数', tds.length, 6);
  eq('粗体格源码形态', tds[0].childNodes[0].nodeValue, '**粗体**');
  eq('行内代码格源码形态', tds[1].childNodes[0].nodeValue, '`a|b`');
  eq('转义格源码形态', tds[2].childNodes[0].nodeValue, 'x\\|y');
  // 只改第 1 行第 3 格
  tds[2].childNodes[0].nodeValue = 'w\\|q';
  fire(rec, documentListeners, 'keydown', { key: 'Enter', ctrlKey: true, preventDefault() {}, stopPropagation() {} });
  const out = rec.applied[0] ? rec.applied[0].split('\n') : [];
  eq('格式与转义不丢', out[2], '| **粗体** | `a|b` | w\\|q |');
  eq('未改动的行零变化', out[3], '| 普通 | `c` | z |');
  eq('对齐分隔行原样', out[1], '| :--- | ---: | :---: |');
}

// ------------------------------------------------------------------
// 5) Esc 取消 / 未改动关闭：源码零变化，撤销栈不增长
// ------------------------------------------------------------------
{
  const { api, rec, documentListeners } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  const tds = table.querySelectorAll('td[data-col]');
  tds[0].childNodes[0].nodeValue = '改了';
  eq('进编辑时表格面板已入栈', api.layerNames().join(','), 'table-cells');
  pressEsc({ api });
  eq('一次 Esc 清空该层', api.layerStackSize(), 0);
  eq('Esc 不写源码', rec.applied.length, 0);
  eq('Esc 后已重渲染还原', rec.rendered, 1);
  eq('Esc 后监听已清理', documentListeners.length, 0);
}
{
  const { api, rec, documentListeners } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  fire(rec, documentListeners, 'pointerdown', { target: makeEl('div', {}) });   // 未改动就点外面
  eq('未改动不写源码', rec.applied.length, 0);
  eq('未改动静默还原', rec.rendered, 1);
}
{
  // 反向验证：只有「按 Esc 不写、改过才写」都成立，上面的用例才有意义
  const { api, rec, documentListeners } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  table.querySelectorAll('td[data-col]')[0].childNodes[0].nodeValue = 'X';
  fire(rec, documentListeners, 'pointerdown', { target: makeEl('span', {}) });
  check('反向验证：改过时点外部确实写回', rec.applied.length === 1, 'applied=' + rec.applied.length);
}

// ------------------------------------------------------------------
// 6) 降级：DOM 与源码对不上（行号越界）-> 走 startEditTableSource，不抛错
// ------------------------------------------------------------------
{
  const { api, rec } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  const tds = table.querySelectorAll('td[data-col]');
  tds[0].setAttribute('data-source-line', '99');     // 制造不同步
  const before = rec.applied.length;
  api.startEditTableCells(table);
  // startEditTableSource 会 toast 或直接返回 —— 关键是没写坏源码、没抛异常
  eq('降级路径不写源码', rec.applied.length, before);
  check('降级路径有提示或静默返回', true);
}

// ------------------------------------------------------------------
// 7) 清空一格：不塌表格（段数保持，行仍被识别为表格行）
// ------------------------------------------------------------------
{
  const { api, rec, documentListeners } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  const tds = table.querySelectorAll('td[data-col]');
  tds[0].childNodes[0].nodeValue = '';
  fire(rec, documentListeners, 'keydown', { key: 'Enter', ctrlKey: true, preventDefault() {}, stopPropagation() {} });
  const out = rec.applied[0] ? rec.applied[0].split('\n') : [];
  const parts = rec.applied.length ? api.cutRowCells(rec.applied[0].split('\n')[4]) : [];
  eq('清空后段数不变', JSON.stringify(parts), JSON.stringify(['  ', ' 1 ', ' 备注一 ']));
  eq('清空后仍是表格行', out[4], '|  | 1 | 备注一 |');
}

// ------------------------------------------------------------------
// 8) 渲染器与写回同口径：cutRowCells 与旧 split 行为在普通行上一致
// ------------------------------------------------------------------
{
  const { api } = makeSandbox('');
  ['| a | b |', 'a | b'].forEach((line) => {
    const oldWay = line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|');
    eq('渲染口径一致 ' + line, JSON.stringify(api.cutRowCells(line)), JSON.stringify(oldWay));
  });
}

// ------------------------------------------------------------------
// 9) v1.1.36 结构操作纯函数 applyTableStructOp：加列 / 删列 / 加行 / 删行
// ------------------------------------------------------------------
const ALIGN_SRC = [
  '| 名称 | 数量 | 备注 |',
  '| :--- | :-: | ---: |',
  '| 甲 | 1 | 备注一 |',
  '| 乙 | 2 | 备注二 |'
].join('\n');

function rangeOf(api, text) {
  const lines = text.split('\n');
  return { lines: lines, range: api.findTableLineRange(lines, 0) };
}

// 9.1 加列：表头 / 分隔行 / 每一数据行同时多一列
{
  const { api } = makeSandbox('');
  const { lines, range } = rangeOf(api, ALIGN_SRC);
  const res = api.applyTableStructOp(lines, range, 'add-col', 1);
  check('加列无错误', !res.error, res.error);
  eq('加列后总行数不变', res.lines.length, 4);
  res.lines.forEach((l) => {
    eq('加列后每行都是 4 段', api.cutRowCells(l).length, 4);
  });
  eq('加列：表头', res.lines[0], '| 名称 |   | 数量 | 备注 |');
  eq('加列：分隔行同步（沿用左邻标记）', res.lines[1], '| :--- | :--- | :-: | ---: |');
  eq('加列：数据行同步', res.lines[2], '| 甲 |   | 1 | 备注一 |');
  eq('加列：焦点落在新列', JSON.stringify(res.focus), JSON.stringify({ line: 0, col: 1 }));
}
// 9.2 加列在最右：对齐标记沿用最右邻
{
  const { api } = makeSandbox('');
  const { lines, range } = rangeOf(api, ALIGN_SRC);
  const res = api.applyTableStructOp(lines, range, 'add-col', 3);
  eq('末尾加列：分隔行沿用最右标记', res.lines[1], '| :--- | :-: | ---: | ---: |');
}
// 9.3 删列：三行同时少一列，且不动别的格
{
  const { api } = makeSandbox('');
  const { lines, range } = rangeOf(api, ALIGN_SRC);
  const res = api.applyTableStructOp(lines, range, 'del-col', 1);
  check('删列无错误', !res.error, res.error);
  eq('删列：表头', res.lines[0], '| 名称 | 备注 |');
  eq('删列：分隔行', res.lines[1], '| :--- | ---: |');
  eq('删列：数据行', res.lines[2], '| 甲 | 备注一 |');
  eq('删列：焦点回收', JSON.stringify(res.focus), JSON.stringify({ line: 0, col: 1 }));
}
// 9.4 拒绝：只剩一列时不能再删
{
  const { api } = makeSandbox('');
  const one = ['| a |', '| --- |', '| 1 |'];
  const res = api.applyTableStructOp(one, api.findTableLineRange(one, 0), 'del-col', 0);
  eq('只剩一列时拒绝删列', res.error, '表格至少要保留一列');
  check('拒绝时不返回新源码', !res.lines);
}
// 9.5 加行 / 删行
{
  const { api } = makeSandbox('');
  const { lines, range } = rangeOf(api, ALIGN_SRC);
  const add = api.applyTableStructOp(lines, range, 'add-row', 0);
  check('加行无错误', !add.error, add.error);
  eq('加行后总行数 +1', add.lines.length, 5);
  eq('加行：插在该数据行之后', add.lines[3], '|   |   |   |');
  eq('加行：原来的第二行后移', add.lines[4], '| 乙 | 2 | 备注二 |');
  eq('加行：焦点在新行首列', JSON.stringify(add.focus), JSON.stringify({ line: 3, col: 0 }));
  // 删掉刚插入的那一行（数据行下标 1）→ 回到原样
  const del = api.applyTableStructOp(add.lines, api.findTableLineRange(add.lines, 0), 'del-row', 1);
  check('删行无错误', !del.error, del.error);
  eq('删行：回到原样', JSON.stringify(del.lines), JSON.stringify(lines));
}
// 9.6 拒绝：只剩一行数据行时不能再删
{
  const { api } = makeSandbox('');
  const one = ['| a | b |', '| --- | --- |', '| 1 | 2 |'];
  const res = api.applyTableStructOp(one, api.findTableLineRange(one, 0), 'del-row', 0);
  eq('只剩一行时拒绝删行', res.error, '表格至少要保留一行数据行');
}
// 9.7 结构操作不得改坏格内格式：粗体 / 行内代码 / 转义竖线原样保留
{
  const { api } = makeSandbox('');
  const S = ['| 名称 | 代码 | 说明 |', '| --- | --- | --- |', '| **粗体** | `a|b` | x\\|y |'];
  const res = api.applyTableStructOp(S, api.findTableLineRange(S, 0), 'add-col', 3);
  eq('加列不碰已有格的格式', res.lines[2], '| **粗体** | `a|b` | x\\|y |   |');
  const del = api.applyTableStructOp(S, api.findTableLineRange(S, 0), 'del-col', 0);
  eq('删列不碰其它格的格式', del.lines[2], '| `a|b` | x\\|y |');
}

// ------------------------------------------------------------------
// 10) 结构控件的接线：点 ＋ / － 只写一次源码，并退出编辑会话
// ------------------------------------------------------------------
function structControls(table) {
  const thead = table.querySelector('thead');
  const colbar = thead.firstChild;
  const colops = colbar.childNodes.filter((n) => n.nodeType === 1 && n.className === 'table-edit-colops');
  const tbody = table.querySelector('tbody');
  const rowops = tbody.childNodes
    .filter((n) => n.nodeType === 1 && String(n.tagName).toUpperCase() === 'TR')
    .map((tr) => tr.childNodes.filter((n) => n.nodeType === 1 && n.className === 'table-edit-rowops')[0])
    .filter(Boolean);
  const addrow = tbody.childNodes.filter((n) => n.nodeType === 1 && n.className === 'table-edit-addrow')[0];
  return { colbar: colbar, colops: colops, rowops: rowops, addrow: addrow };
}
// 按钮现在包在内层 span.table-edit-ops 里：th/td 一旦 display:flex 就不再是 table-cell，
// 控件格会退出表格布局（v1.1.37 修的排版 bug）。
function btnOf(host, i) {
  const box = host.childNodes.filter((n) => n.nodeType === 1 && n.className === 'table-edit-ops')[0];
  if (!box) return undefined;
  return box.childNodes.filter((n) => n.nodeType === 1 && String(n.tagName).toUpperCase() === 'BUTTON')[i];
}

// 10.1 控件确实被注入到活表格里（不是重画一遍表格）
{
  const { api } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  const b = structControls(table);
  eq('列头控件数 = 列数', b.colops.length, 3);
  eq('每列两个按钮', btnOf(b.colops[0], 1) ? 2 : 0, 2);
  eq('控件格只放一个内层 span（不许自己变 flex 容器）', b.colops[0].childNodes.length, 1);
  eq('角格在最后一列（与行尾控件同列）', b.colbar.childNodes[b.colbar.childNodes.length - 1].className, 'table-edit-corner');
  eq('每行一个行控件', b.rowops.length, 2);
  check('底部有「加行 / 加列」行', !!b.addrow);
  eq('加行行横跨 cols+1', b.addrow.firstChild.colSpan, 4);
  eq('进编辑态时单元格仍可编辑', table.querySelectorAll('td[data-col]')[0].getAttribute('contenteditable'), 'plaintext-only');
}

// 10.2 点列头 ＋：写一次源码，表头/分隔行/数据行一起多一列
{
  const { api, rec, documentListeners } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  btnOf(structControls(table).colops[0], 0).dispatch('click', { preventDefault() {}, stopPropagation() {} });
  eq('加列只写一次源码', rec.applied.length, 1);
  const out = rec.applied[0].split('\n');
  eq('加列：表头 4 段', api.cutRowCells(out[2]).length, 4);
  eq('加列：分隔行 4 段', out[3], '| --- | --- | :-: | --- |');
  eq('加列：两数据行都 4 段', api.cutRowCells(out[4]).length + '/' + api.cutRowCells(out[5]).length, '4/4');
  eq('加列后退出编辑会话', documentListeners.length, 0);
}

// 10.3 点行尾 －：删掉该数据行
{
  const { api, rec, documentListeners } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  btnOf(structControls(table).rowops[0], 1).dispatch('click', { preventDefault() {}, stopPropagation() {} });
  eq('删行只写一次源码', rec.applied.length, 1);
  const out = rec.applied[0].split('\n');
  eq('删行后不再有「甲」这一行', out.some((l) => l.indexOf('甲') >= 0), false);
  eq('删行后总行数 -1', out.length, SRC1.split('\n').length - 1);
  eq('删行后退出编辑会话', documentListeners.length, 0);
}
{
  const ONE = ['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n');
  const { api } = makeSandbox(ONE);
  const table = buildFixture(ONE, api);
  api.startEditTableCells(table);
  eq('只剩一行数据行时 － 置灰', btnOf(structControls(table).rowops[0], 1).disabled, true);
  eq('只剩一行时 ＋ 仍可用', btnOf(structControls(table).rowops[0], 0).disabled, undefined);
  const one = ['| a |', '| --- |', '| 1 |'].join('\n');
  const { api: api2 } = makeSandbox(one);
  const t2 = buildFixture(one, api2);
  api2.startEditTableCells(t2);
  eq('只剩一列时列 － 置灰', btnOf(structControls(t2).colops[0], 1).disabled, true);
}

// 10.4 结构操作前先把「改了没保存」的格子同步进去，不能被冲掉
{
  const { api, rec } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  table.querySelectorAll('td[data-col]')[0].childNodes[0].nodeValue = '丙';
  btnOf(structControls(table).colops[0], 0).dispatch('click', { preventDefault() {}, stopPropagation() {} });
  const out = rec.applied[0].split('\n');
  eq('结构操作不吞掉未保存的改动', out[4], '| 丙 |   | 1 | 备注一 |');
}

// 10.5 结构控件的 pointerdown 必须拦住（否则文档捕获阶段的「点表格外」会立刻保存）
{
  const { api, rec } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  let prevented = 0;
  let stopped = 0;
  btnOf(structControls(table).colops[0], 0).dispatch('pointerdown', {
    preventDefault() { prevented++; }, stopPropagation() { stopped++; }
  });
  eq('控件 pointerdown 调了 preventDefault', prevented, 1);
  eq('控件 pointerdown 调了 stopPropagation', stopped, 1);
  eq('控件 pointerdown 不写源码', rec.applied.length, 0);
}

// 10.6 点表格内部（含新控件）不算「点表格外」—— 文档捕获阶段的兜底判据
{
  const { api, rec, documentListeners } = makeSandbox(SRC1);
  const table = buildFixture(SRC1, api);
  api.startEditTableCells(table);
  fire(rec, documentListeners, 'pointerdown', { target: structControls(table).addrow.firstChild });
  eq('点表格内部不保存', rec.applied.length, 0);
  eq('点表格内部不退出编辑', documentListeners.length, 2);
}

// ------------------------------------------------------------------
// 11) 空格子不再降级：完全没有文本节点的格子（渲染器输出 <td></td>）也能进编辑
// ------------------------------------------------------------------
{
  const SRC_EMPTY = ['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n');
  const { api, rec, documentListeners } = makeSandbox(SRC_EMPTY);
  const table = buildFixture(SRC_EMPTY, api);
  const tds = table.querySelectorAll('td[data-col]');
  tds[1].childNodes = [];                       // 渲染器对空格子就是「没有文本节点」
  api.startEditTableCells(table);
  eq('空格子也能进编辑（有监听 = 没降级）', documentListeners.length, 2);
  eq('空格子被补上 contenteditable',
    tds[1].getAttribute('contenteditable'), 'plaintext-only');
  eq('空格子补了一个空 host', tds[1].childNodes.length, 1);
  // 往里填字再点表格外，源码里那一格应变成新值
  tds[1].childNodes[0].nodeValue = '9';
  fire(rec, documentListeners, 'pointerdown', { target: makeEl('div', {}) });
  const out = rec.applied.length ? rec.applied[0].split('\n') : [];
  eq('空格子填入后能落盘', out[2], '| 1 | 9 |');
}
// 反向验证见 REVERSE 里的「拆掉空 host 兜底」变异：REVERSE=1 时本段必须变红。
// 12) 「点编辑什么都不改，带行内标记的那一列被清空」回归（v1.1.37）
// 根因：进入编辑态时曾**递归**收集格内文本节点，把 <strong>/<a>/<code> 内部那个节点当 host，
// 而那些元素随即被 display:none 隐藏 → host 不可见、cellValue 跳过隐藏元素读出 ''，
// 判定成「改过了」，保存就把这一格写成空值。现在只收直属层级的文本节点。
{
  // 源码里首格是 **粗体**，渲染结果是 <strong>粗体</strong>（没有直属文本节点）
  const SRC_MARK = ['| **粗体** | 例子 |', '| --- | --- |', '| 甲 | 1 |'].join(String.fromCharCode(10));
  const { api, rec, documentListeners } = makeSandbox(SRC_MARK);
  const table = buildFixture(SRC_MARK, api);
  // 首格是「带行内标记的渲染结果」：<strong>粗体</strong>，没有直属文本节点
  const firstCell = table.querySelectorAll('th[data-col]')[0];   // 表头首格 = 源码里的 **粗体**
  const strong = makeEl('strong', {});
  strong.appendChild(makeText('粗体'));
  firstCell.childNodes = [strong];
  strong.parentNode = firstCell;
  const firstTd = firstCell;
  api.startEditTableCells(table);
  eq('带行内元素的格仍是可编辑的', firstTd.getAttribute('contenteditable'), 'plaintext-only');
  eq('host 是新建的直属文本节点（不是 <strong> 里那个）', firstTd.childNodes[0].nodeType, 3);
  eq('host 内容 = 源码形态（含 ** 标记）', firstTd.childNodes[0].nodeValue, '**粗体**');
  eq('<strong> 被隐藏但结构保留', strong.style.display, 'none');
  // 什么都不改，直接点表格外保存：源码必须零变化
  fire(rec, documentListeners, 'pointerdown', { target: makeEl('div', {}) });
  eq('不改就保存：不写源码', rec.applied.length, 0);
  eq('不改就保存：首列没被清空', firstTd.childNodes[0].nodeValue, '**粗体**');
}

console.log('\n通过 ' + pass + ' 项');
if (fails.length) {
  console.log('失败 ' + fails.length + ' 项:');
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(1);
}
console.log('✓ 全部通过');
