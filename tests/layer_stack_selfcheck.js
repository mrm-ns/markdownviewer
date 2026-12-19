#!/usr/bin/env node
/* ============================================================
 * v1.1.43 自测：键盘 / Esc 统一层栈（技术债）
 *
 * 运行：node tests/layer_stack_selfcheck.js                 退出码 0 = 通过
 * 反向验证：REVERSE=1 node tests/layer_stack_selfcheck.js   必须失败（断言取反）
 *          MUTATE_STACK=drain node tests/layer_stack_selfcheck.js 必须失败
 *          （故意把「只关栈顶」改成「一次 Esc 把整栈全关掉」—— 这正是本次要消灭的 bug）
 *
 * 为什么用桩测试就够（不必开浏览器，§7）：
 *   Esc 的**正确性**完全由「层栈 + 谁的 close 被调用」决定，与渲染、字体、布局无关。
 *   本测试把 src/ 里**真实的** openXxx / closeXxx 函数与真实的层栈函数一起求值，
 *   再用一个最小 DOM 桩驱动 —— 跑的是线上同一条代码路径（不是字符串断言）。
 *   唯一不测的是「浏览器是否真的把 keydown 送到 document」，那是浏览器契约，不是本项目的逻辑。
 *
 * 覆盖：设置抽屉 / 整页编辑 / 语言选择面板 / 表格面板 / 插入框 /
 *       文档列表菜单 / 正文菜单（含二级菜单）/ 图片灯箱 / PDF 预览 / 重命名弹层。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const utilSrc = fs.readFileSync(path.join(ROOT, 'src', '10-core-util.js'), 'utf8');
const themeSrc = fs.readFileSync(path.join(ROOT, 'src', '50-ui-theme.js'), 'utf8');
const fenceSrc = fs.readFileSync(path.join(ROOT, 'src', '30-core-fence.js'), 'utf8');
const filesSrc = fs.readFileSync(path.join(ROOT, 'src', '24-core-files.js'), 'utf8');
const blockSrc = fs.readFileSync(path.join(ROOT, 'src', '31-core-block.js'), 'utf8');
const initSrc = fs.readFileSync(path.join(ROOT, 'src', '60-ui-init.js'), 'utf8');
const bundled = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');

const REVERSE = process.env.REVERSE === '1';
const MUTATE_STACK = process.env.MUTATE_STACK === 'drain';

let checks = 0;
let failures = 0;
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
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  ok(a === b, name, 'expected ' + b + ' got ' + a);
}

// ---------- 切片：任意缩进的 function（逐字符扫描，跳过字符串与注释里的花括号） ----------
function grab(src, name) {
  const re = new RegExp('(?:^|\\n)\\s*(?:async\\s+)?function ' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) throw new Error('找不到函数 ' + name);
  const start = m.index + (m[0].charAt(0) === '\n' ? 1 : 0);
  let i = src.indexOf('{', start);       // 函数体开括号（签名里不会出现花括号）
  if (i < 0) throw new Error('函数 ' + name + ' 没有函数体');
  // 求真正的配对花括号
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

// ---------- 层栈本体（真实代码） ----------
const STACK_FNS = ['layerIndex', 'pushLayer', 'popLayer', 'topLayer', 'handleEscapeKey'];
let stackSrc = STACK_FNS.map((n) => grab(utilSrc, n)).join('\n');
if (MUTATE_STACK) {
  // 反向验证：一次性把整栈都关掉（「一次 Esc 关多层」= 改动前那个 bug 的极端版）
  const before = stackSrc;
  stackSrc = stackSrc.replace('top.close();',
    'layerStack.slice().reverse().forEach(function (l) { l.close(); });');
  if (stackSrc === before) throw new Error('MUTATE_STACK 替换失败：handleEscapeKey 里找不到 top.close()');
}

// ---------- 参与求值的真实函数 ----------
const THEME_OPEN = ['openSettingsDrawer', 'closeSettingsDrawer',
  'openPdfPreviewModal', 'closePdfPreviewModal',
  'openImageLightbox', 'closeImageLightbox'];
const FENCE_OPEN = ['isPageEditorOpen', 'isPageEditorDirty', 'updatePageEditorStatus',
  'openPageEditor', 'closePageEditorNow', 'requestClosePageEditor',
  // v1.1.45 打开时定位：openPageEditor 会调用这四个（见 src/30-core-fence.js）
  'pageEditorEstimatedScrollTop', 'pageEditorMirrorScrollTop',
  'pageEditorScrollTopForLine', 'applyPageEditorInitialSelection'];
// v1.1.45 定位的纯逻辑部分在 24-core-files.js（像素 → 行号 / 行号 → 字符偏移）
const FILES_POS = ['pickSourceLineAtPoint', 'sourceLineStartOffset',
  'collectSourceLineBlocks', 'resolvePageEditorLine'];
const bodies = [
  ...THEME_OPEN.map((n) => grab(themeSrc, n)),
  ...FENCE_OPEN.map((n) => grab(fenceSrc, n)),
  ...FILES_POS.map((n) => grab(filesSrc, n)),
  grab(initSrc, 'hideCtxMenu'),
  grab(initSrc, 'escapeContentCtxMenuLayer'),
  grab(initSrc, 'hideContentCtxMenu')
];

// ---------- 最小 DOM 桩 ----------
function makeEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    hidden: false,
    style: {},
    _attrs: {},
    _cls: new Set(),
    _handlers: {},
    textContent: '',
    value: '',
    scrollTop: 0,
    complete: false,
    naturalWidth: 0,
    focusCalls: 0,
    appendChild(c) { el.children.push(c); c.parentNode = el; return c; },
    children: [],
    parentNode: null,
    addEventListener(t, fn) { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    removeEventListener(t, fn) {
      const a = el._handlers[t] || [];
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    fire(t, ev) { (el._handlers[t] || []).slice().forEach((fn) => fn(ev || {})); },
    setAttribute(k, v) { el._attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(el._attrs, k) ? el._attrs[k] : null; },
    removeAttribute(k) { delete el._attrs[k]; },
    setSelectionRange() {},
    focus() { el.focusCalls++; },
    remove() {},
    contains() { return false; },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  el.classList = {
    add(c) { el._cls.add(c); },
    remove(c) { el._cls.delete(c); },
    contains(c) { return el._cls.has(c); },
    toggle(c, on) { if (on === undefined ? !el._cls.has(c) : on) el._cls.add(c); else el._cls.delete(c); }
  };
  Object.defineProperty(el, 'className', {
    get() { return Array.from(el._cls).join(' '); },
    set(v) { el._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  });
  return el;
}

// 一次「打开全部弹层」用的注册表：getElementById 按 id 返回同名桩
function makeEnv() {
  const ids = {};
  const byId = (id) => (ids[id] = ids[id] || makeEl(id));
  const calls = { renderedSettings: 0, generatedPdf: 0, revoked: [], toasts: [], applied: 0 };
  const doc = {
    getElementById: byId,
    querySelector: () => makeEl('div'),
    querySelectorAll: () => [],
    body: makeEl('body'),
    addEventListener() {},
    _ids: ids
  };
  ids['page-editor'] = makeEl('div');
  ids['page-editor'].hidden = true;
  ids['page-editor-textarea'] = makeEl('textarea');
  ids['page-editor-status'] = makeEl('div');
  ids['btn-page-editor-cancel'] = makeEl('button');
  ids['page-editor-title'] = makeEl('div');
  ids['image-lightbox'] = makeEl('div');
  ids['image-lightbox'].hidden = true;
  ids['image-lightbox-img'] = makeEl('img');
  ids['image-lightbox-zoom-label'] = makeEl('div');
  ids['settings-drawer'] = makeEl('aside');
  ids['pdf-preview-modal'] = makeEl('div');
  ids['pdf-preview-modal'].hidden = true;
  ids['pdf-preview-frame-lg'] = makeEl('iframe');

  const state = { currentText: 'line1\nline2', currentPath: 'notes/a.md' };

  const factory = new Function(
    'document', 'state', 'toast', 'URL', 'clearTimeout',
    'resetImageLightboxZoom', 'refreshImageLightboxZoomLabel', 'generatePdfPreview',
    'renderSettingsEditor', 'renderAppearanceSwitch', 'renderThemeEditor', 'renderPdfThemeEditor',
    'cancelCtxSubmenuClose', 'closeCtxSubmenu', 'hideInsertPreview', 'applySourceChange',
    'window',
    'const layerStack = [];\n' + stackSrc + '\n' +
    'var imageLightboxDrag = null;\n' +
    "var pdfPreviewObjectUrl = '';\n" +
    "let pageEditorOriginal = '', pageEditorDiscardArmed = false, pageEditorPath = '';\n" +
    'var pageEditorStatusTimer = null;\n' +
    'let pageEditorTargetLine = 0;\n' +
    'const OUTLINE_ACTIVE_OFFSET = 96;\n' +
    'const PAGE_EDITOR_MIRROR_MAX_CHARS = 200000;\n' +
    'var ctxMenu = null, ctxTarget = null;\n' +
    'var contentCtxMenu = null, contentContextTarget = null, contentInsertBlock = null;\n' +
    'var contentLineAtPoint = null, contentBlankCtx = null;\n' +
    bodies.join('\n') + '\n' +
    'return {\n' +
    '  esc: handleEscapeKey, pushLayer: pushLayer, popLayer: popLayer, topLayer: topLayer,\n' +
    '  layerSize: function () { return layerStack.length; },\n' +
    '  layerNames: function () { return layerStack.map(function (l) { return l.name; }); },\n' +
    '  openSettingsDrawer: openSettingsDrawer, closeSettingsDrawer: closeSettingsDrawer,\n' +
    '  openPdfPreviewModal: openPdfPreviewModal, closePdfPreviewModal: closePdfPreviewModal,\n' +
    '  openImageLightbox: openImageLightbox, closeImageLightbox: closeImageLightbox,\n' +
    '  openPageEditor: openPageEditor, closePageEditorNow: closePageEditorNow,\n' +
    '  requestClosePageEditor: requestClosePageEditor,\n' +
    '  isPageEditorOpen: isPageEditorOpen,\n' +
    '  hideCtxMenu: hideCtxMenu, escapeContentCtxMenuLayer: escapeContentCtxMenuLayer,\n' +
    '  hideContentCtxMenu: hideContentCtxMenu,\n' +
    '  setCtxMenu: function (v) { ctxMenu = v; },\n' +
    '  setContentCtxMenu: function (v) { contentCtxMenu = v; },\n' +
    '  getVars: function () { return { ctxTarget: ctxTarget, contentContextTarget: contentContextTarget }; }\n' +
    '};\n'
  );
  const win = { getComputedStyle: () => null, scrollY: 0, innerHeight: 800, addEventListener() {} };
  const api = factory(
    doc, state,
    (m) => calls.toasts.push(m),
    { revokeObjectURL: (u) => calls.revoked.push(u) },
    () => {},
    () => {},
    () => {},
    () => { calls.generatedPdf++; },
    () => { calls.renderedSettings++; },
    () => {},
    () => {},
    () => {},
    () => {},
    () => {},
    () => {},
    () => { calls.applied++; },
    win
  );
  return { api, doc, ids, calls, state };
}

function pressEsc(api, ev) {
  api.esc(ev || { key: 'Escape', preventDefault() { ev && ev.preventDefault(); }, stopPropagation() {} });
}

// ------------------------------------------------------------------
// 1) 层栈本身：只认栈顶、只调一次 close、自己绝不 pop
// ------------------------------------------------------------------
console.log('\n[1] 层栈本体（纯逻辑）');
{
  const env = makeEnv();
  const api = env.api;
  const hit = [];

  eq(api.topLayer(), null, '空栈时 topLayer() 为 null');

  let prevented = 0;
  const stop = { key: 'Escape' };
  pressEsc(api, { key: 'Escape', preventDefault() { prevented++; }, stopPropagation() {} });
  eq(prevented, 0, '空栈时 Esc 不 preventDefault（保留浏览器默认行为，与改动前一致）');

  api.pushLayer('a', () => hit.push('a'));
  api.pushLayer('b', () => hit.push('b'));
  eq(api.layerNames().join(','), 'a,b', 'push 按顺序入栈（后打开的在栈顶）');

  pressEsc(api);
  eq(hit.join(','), 'b', 'Esc 只调栈顶那一层的 close');
  eq(api.layerNames().join(','), 'a,b', 'handleEscapeKey 自己不 pop —— 由 closeXxx() 决定（二次确认才能成立）');

  api.popLayer('b');
  pressEsc(api);
  eq(hit.join(','), 'b,a', '关掉栈顶后再按 Esc 才轮到下一层');
  eq(api.layerNames().join(','), 'a', 'pop 只摘一层');

  api.pushLayer('a', () => hit.push('a2'));
  eq(api.layerNames().join(','), 'a', '同名层重复 push 不叠加（仍是 1 层）');
  pressEsc(api);
  eq(hit.join(',') === 'b,a,a2', true, '重新打开 = 移到栈顶且用最新的 close', 'got ' + hit.join(','));
  api.popLayer('a');
  eq(api.layerSize(), 0, 'pop 后栈空');

  let n = 0;
  pressEsc(api, { key: 'Escape', preventDefault() { n++; }, stopPropagation() {} });
  eq(n, 0, '栈再空回去后 Esc 依旧不 preventDefault');
}

// ------------------------------------------------------------------
// 2) 真实弹层：open 入栈、Esc 只关栈顶、close 出栈（LIFO）
// ------------------------------------------------------------------
console.log('\n[2] 真实弹层的 LIFO：一次 Esc 只关最上面那一层');
{
  const env = makeEnv();
  const api = env.api;
  const ids = env.ids;

  api.openSettingsDrawer();
  eq(api.layerNames().join(','), 'settings-drawer', '打开设置抽屉 → 入栈');
  ok(ids['settings-drawer'].classList.contains('open'), '抽屉确实被打开了');
  eq(env.calls.renderedSettings > 0, true, '打开时回填设置控件（renderSettingsEditor 被调用）');

  api.openImageLightbox('hutao.png');
  eq(api.layerNames().join(','), 'settings-drawer,image-lightbox', '再开图片灯箱 → 叠在抽屉上面');
  eq(ids['image-lightbox'].hidden, false, '灯箱可见');
  eq(ids['image-lightbox-img'].getAttribute('src'), 'hutao.png', '灯箱拿到了图片地址');

  api.openPdfPreviewModal();
  eq(api.layerNames().join(','), 'settings-drawer,image-lightbox,pdf-preview', '再开 PDF 预览 → 三层');

  pressEsc(api);
  eq(api.layerNames().join(','), 'settings-drawer,image-lightbox', '第 1 次 Esc 只关 PDF 预览');
  eq(ids['pdf-preview-modal'].hidden, true, 'PDF 预览被关掉');
  eq(ids['image-lightbox'].hidden, false, '图片灯箱**没有**被同一次 Esc 连带关掉（§6.24 的回归点）');
  ok(ids['settings-drawer'].classList.contains('open'), '设置抽屉也还在');

  pressEsc(api);
  eq(api.layerNames().join(','), 'settings-drawer', '第 2 次 Esc 关图片灯箱');
  eq(ids['image-lightbox'].hidden, true, '灯箱隐藏');
  eq(ids['image-lightbox-img'].getAttribute('src'), null, '关灯箱时断开图片引用（不留大图在 DOM 上）');
  ok(ids['settings-drawer'].classList.contains('open'), '设置抽屉仍然开着');

  pressEsc(api);
  eq(api.layerSize(), 0, '第 3 次 Esc 关设置抽屉，栈清空');
  eq(ids['settings-drawer'].classList.contains('open'), false, '抽屉真正收起');

  // 反复开关不叠加
  api.openSettingsDrawer(); api.openSettingsDrawer();
  eq(api.layerSize(), 1, '重复 openSettingsDrawer 不会叠出两层');
  pressEsc(api);
  eq(api.layerSize(), 0, '一次 Esc 收干净');
}

// ------------------------------------------------------------------
// 3) 整页编辑：两步放弃 —— 第一次 Esc 只武装、不退出栈
// ------------------------------------------------------------------
console.log('\n[3] 整页编辑：第一次 Esc 只武装（层还在），第二次才真的关');
{
  const env = makeEnv();
  const api = env.api;
  const ids = env.ids;
  const textarea = ids['page-editor-textarea'];

  api.openSettingsDrawer();
  api.openPageEditor();
  eq(api.layerNames().join(','), 'settings-drawer,page-editor', '打开整页编辑 → 叠在抽屉上');
  eq(ids['page-editor'].hidden, false, '弹层可见');
  eq(textarea.value, 'line1\nline2', 'textarea 装的是当前文档源码');

  textarea.value = 'line1\nline2\n改了';
  pressEsc(api);
  eq(api.layerSize(), 2, '有未保存修改时第 1 次 Esc 只武装丢弃，**不退出栈**');
  eq(ids['page-editor'].hidden, false, '弹层还开着（没有静默丢掉整篇内容）');
  eq(ids['btn-page-editor-cancel'].textContent, '⚠ 放弃修改', '取消按钮文案变成「⚠ 放弃修改」');
  ok(env.calls.toasts.join('|').indexOf('再按一次 Esc') >= 0, '提示用户「再按一次 Esc 放弃修改」');

  pressEsc(api);
  eq(api.layerNames().join(','), 'settings-drawer', '第 2 次 Esc 才关掉整页编辑');
  eq(ids['page-editor'].hidden, true, '弹层隐藏');
  eq(textarea.value, '', '关闭时清空 textarea（不把整篇源码留在 DOM 上）');
  ok(ids['settings-drawer'].classList.contains('open'), '下层的设置抽屉没被连带关掉');
}

// ------------------------------------------------------------------
// 4) 文档列表菜单 / 正文菜单（含二级菜单的逐层退出）
// ------------------------------------------------------------------
console.log('\n[4] 右键菜单：一次 Esc 只退一层（二级菜单 → 主菜单）');
{
  const env = makeEnv();
  const api = env.api;

  // 文档列表菜单：真实 pushLayer('file-menu', hideCtxMenu) 的落点，用真实 hideCtxMenu 验证出栈
  const ctx = makeEl('div');
  ctx.hidden = false;
  ctx.style.display = 'block';
  api.setCtxMenu(ctx);
  api.pushLayer('file-menu', api.hideCtxMenu);
  api.openSettingsDrawer();
  eq(api.layerNames().join(','), 'file-menu,settings-drawer', '先开文件菜单、再开抽屉');
  pressEsc(api);
  eq(api.layerNames().join(','), 'file-menu', '一次 Esc 先关栈顶的抽屉');
  pressEsc(api);
  eq(api.layerSize(), 0, '再一次 Esc 关文件菜单');
  eq(ctx.hidden, true, '菜单 hidden');
  eq(ctx.style.display, 'none', '菜单 display 同时收（老代码还读 style.display）');
  eq(api.getVars().ctxTarget, null, '关菜单时清掉上下文目标（不留下悬挂引用）');

  // 正文菜单：二级菜单展开时，一次 Esc 只收二级菜单，主菜单留在栈里
  const menu = makeEl('div');
  menu.style.display = 'block';
  const wrapOpen = makeEl('div');
  let subsClosed = 0;
  const apiWithSub = makeEnv().api;
  // 用同一次求值里的函数，但需要让 closeCtxSubmenu / hideInsertPreview 记数 → 换 env
  const env2 = makeEnv();
  const api2 = env2.api;
  const ctxMenu2 = makeEl('div');
  ctxMenu2.style.display = 'block';
  let expand = true;
  ctxMenu2.querySelectorAll = (sel) => (sel === '.context-submenu-wrap.open' && expand ? [wrapOpen] : []);
  api2.setContentCtxMenu(ctxMenu2);
  api2.pushLayer('content-menu', api2.escapeContentCtxMenuLayer);
  api2.openImageLightbox('b.png');
  eq(api2.layerNames().join(','), 'content-menu,image-lightbox', '正文菜单 + 灯箱');

  pressEsc(api2);
  eq(api2.layerNames().join(','), 'content-menu', '第一次 Esc 关灯箱（正文菜单还在）');
  eq(ctxMenu2.style.display, 'block', '正文菜单没被连带关掉');

  pressEsc(api2);
  eq(api2.layerNames().join(','), 'content-menu', '二级菜单展开时，Esc 只收二级菜单（主菜单留在栈里）');
  eq(ctxMenu2.style.display, 'block', '主菜单仍然显示（逐层退出的语义与 v1.1.32 一致）');

  expand = false;
  pressEsc(api2);
  eq(api2.layerSize(), 0, '二级菜单收起后再按 Esc 才关主菜单');
  eq(ctxMenu2.style.display, 'none', '主菜单收起');
  eq(api2.getVars().contentContextTarget, null, '关菜单时清掉正文上下文目标');

  // 灯箱 / PDF 的下层不会被菜单的 Esc 顺手关掉（反向：菜单在最上面）
  const env3 = makeEnv();
  const api3 = env3.api;
  api3.openImageLightbox('c.png');
  const ctxMenu3 = makeEl('div');
  ctxMenu3.style.display = 'block';
  ctxMenu3.querySelectorAll = () => [];
  api3.setContentCtxMenu(ctxMenu3);
  api3.pushLayer('content-menu', api3.escapeContentCtxMenuLayer);
  pressEsc(api3);
  eq(api3.layerNames().join(','), 'image-lightbox', '菜单是最顶层时，Esc 只关菜单');
  eq(env3.ids['image-lightbox'].hidden, false, '下面的灯箱还开着');
}

// ------------------------------------------------------------------
// 5) 其余弹层的接线（静态 + 反证：每个 open 都在入栈、每个 close 都在出栈）
// ------------------------------------------------------------------
console.log('\n[5] 其余弹层：push/pop 接线（语言面板 / 表格面板 / 插入框 / 重命名弹层）');
{
  const picker = grab(blockSrc, 'showCodeLangPicker');
  ok(/pushLayer\('code-lang-picker', function \(\) \{ close\(null\); \}\);/.test(picker),
    '语言选择面板：打开时入栈（close(null) 就是它的关闭出口）');
  ok(/popLayer\('code-lang-picker'\);/.test(picker), '语言选择面板：close() 里出栈');
  ok(!/addEventListener\('keydown', onDocKey, true\)/.test(picker),
    '语言选择面板不再自己挂 document 级 Esc 监听');

  const tableCells = grab(blockSrc, 'startEditTableCells');
  ok(/pushLayer\('table-cells', function \(\) \{ finish\(false\); \}\);/.test(tableCells),
    '表格面板：打开时入栈（finish(false) = 取消并还原）');
  ok(/popLayer\('table-cells'\);/.test(tableCells), '表格面板：finish() 里出栈');

  const insert = grab(blockSrc, 'startInsertEditor');
  ok(/pushLayer\('insert-editor', cancel\);/.test(insert), '插入框：打开时入栈（cancel = 取消插入）');
  ok(/popLayer\('insert-editor'\);/.test(insert), '插入框：cancel / commit 里出栈');
  ok(!/e\.key === 'Escape' && activeInsertEditor\) activeInsertEditor\.cancel\(\)/.test(insert),
    '插入框不再有「模块级 Esc 监听」那一份');

  const dialog = grab(blockSrc, 'buildDialogShell');
  ok(/pushLayer\('prompt-dialog', function \(\) \{ close\(null\); \}\);/.test(dialog),
    '重命名 / 新建 / 移动弹层：打开时入栈');
  ok(/popLayer\('prompt-dialog'\);/.test(dialog), '重命名弹层：close() 里出栈');

  // 每个层名字在 src 里都必须同时有 push 与 pop（少一半就是悬挂层）
  const NAMES = ['settings-drawer', 'page-editor', 'code-lang-picker', 'table-cells',
    'insert-editor', 'file-menu', 'content-menu', 'image-lightbox', 'pdf-preview', 'prompt-dialog'];
  const srcAll = utilSrc + themeSrc + fenceSrc + blockSrc + initSrc;
  NAMES.forEach((n) => {
    ok(srcAll.indexOf("pushLayer('" + n + "'") >= 0, '层名 ' + n + ' 有 pushLayer');
    ok(srcAll.indexOf("popLayer('" + n + "'") >= 0, '层名 ' + n + ' 有 popLayer');
  });
}

// ------------------------------------------------------------------
// 6) 唯一的 document 级 Esc 监听（其它 keydown 监听必须与 Esc 无关）
// ------------------------------------------------------------------
console.log('\n[6] 唯一的 document 级 Esc 监听');
{
  eq((bundled.match(/document\.addEventListener\('keydown', handleEscapeKey\)/g) || []).length, 1,
    '拼接产物里只有一处 document.addEventListener(keydown, handleEscapeKey)');
  ok(/bindEscapeLayerStack\(\);/.test(bundled), 'bindEvents() 里注册了层栈监听');

  ['bindContentJumpEvents', 'bindGlobalEvents', 'bindSidebarMenuEvents', 'bindContentMenuEvents']
    .forEach((n) => {
      const body = grab(initSrc, n);
      ok(!/===\s*'Escape'/.test(body), n + ' 里不再有 Escape 分支（已统一交给层栈）');
    });
  ok(!/isPageEditorOpen\(\)\) return;/.test(grab(initSrc, 'bindContentJumpEvents')),
    'bindContentJumpEvents 不再靠 isPageEditorOpen() 手写让位');

  // 元素级 Esc → blur（局部编辑器，不是弹层）必须保留：它们是「取消这一格的编辑」，
  // 层级语义不同，绝不并入层栈（否则会跟弹层抢 Esc）。
  eq((bundled.match(/if \(e\.key === 'Escape'\) \{\n\s*textarea\.blur\(\);/g) || []).length, 4,
    '4 处元素级 Esc → blur 仍在（代码块 / 代码文件 / 行内文本 / 整份代码文件编辑）');
}

// ------------------------------------------------------------------
// 汇总
// ------------------------------------------------------------------
if (MUTATE_STACK && failures === 0) {
  console.log('\n✗ MUTATE_STACK=drain 没有让测试失败 —— 反向验证无效（检查等于没有检查）');
  process.exit(1);
}
if (REVERSE && failures === 0) {
  // REVERSE=1 时断言全部取反：实现是对的，就必然出现失败。零失败 = 取反没生效。
  console.log('\n✗ REVERSE=1 下没有失败项 —— 断言取反没生效，反向验证无效');
  process.exit(1);
}
console.log((failures === 0 ? '\n✓ 全部通过' : '\n✗ 失败 ' + failures + ' 项') + '（共 ' + checks + ' 项）');
process.exit(failures === 0 ? 0 : 1);
