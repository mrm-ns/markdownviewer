#!/usr/bin/env node
/* ============================================================
 * v1.1.47 自测：「系统绝对路径」= 用户提供的工作区根路径 + 相对路径拼接
 *
 * 运行：node tests/workspace_root_selfcheck.js     退出码 0 = 通过
 * 反向验证：REVERSE=1 时断言全部取反 → 必然出现失败 → 退出码非零
 *
 * 验的是 TASKLIST「一、系统绝对路径」的六条验收标准，逐条对应：
 *   1. 打开文件夹后可录入并保存 —— askWorkspaceRootOnce 的「只问一次」决策 + saveWorkspaceRoot 落盘；
 *   2. 设定默认目录时可补录 / 修改 —— 已有根路径时不再弹（只在设置抽屉 / 默认目录菜单里给修改入口）；
 *   3. 刷新后仍有效 —— localStorage 往返（loadWorkspaceRoot 读回同一值）；
 *   4. 含空格路径 / 末尾分隔符 / 盘符根路径拼接正确 —— normalizeWorkspaceRoot + workspaceAbsolutePath；
 *   5. 未设置时仍复制相对路径并提示 —— 复制分支的两套 toast 文案 + 菜单文案随状态变；
 *   6. 取消录入不阻断打开目录 —— 弹层返回值只用于记录，调用方不 await / 不 return。
 * 另验「不得把用户输入描述成浏览器探测结果」：文案里必须是「手动填写 / 你提供」这类措辞。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const utilSrc = fs.readFileSync(path.join(ROOT, 'src', '10-core-util.js'), 'utf8');
const filesSrc = fs.readFileSync(path.join(ROOT, 'src', '24-core-files.js'), 'utf8');
const blockSrc = fs.readFileSync(path.join(ROOT, 'src', '31-core-block.js'), 'utf8');
const uiSrc = fs.readFileSync(path.join(ROOT, 'src', '60-ui-init.js'), 'utf8');
const themeSrc = fs.readFileSync(path.join(ROOT, 'src', '50-ui-theme.js'), 'utf8');
const bundled = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const REVERSE = process.env.REVERSE === '1';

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
  ok(JSON.stringify(actual) === JSON.stringify(expected), name,
    'expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}

// ---------- 抽取：按花括号配对切出一个函数 ----------
// 必须同时跳过字符串、注释和**正则字面量**：`menuItemHtml` 里有 `.replace(/"/g, …)`，
// 朴素扫描器会把 `/` 后面的 `"` 当成字符串开头，状态一直漏到下一行，函数区间吞掉
// 后面 400 多行（曾实测：menuItemHtml 切出 446 行，把 showWorkspaceRootDialog /
// buildDialogShell 一起卷进来，注入后**遮蔽**了同名参数，报
// `document.createElement is not a function`）。判正则用「前一个有效字符」启发：
// `( , = : [ ! & | ? { } ; + - * % < > ~ ^` 之后出现的 `/` 一定是正则开头。
function sliceFunction(src, name) {
  const re = new RegExp('^  (?:async )?function ' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('找不到函数 ' + name);
  const start = m.index;
  let i = src.indexOf('\n', start) + 1;
  let depth = 1;
  let state = 'code';
  let prevSignificant = '(';
  let inClass = false;
  while (i < src.length && depth > 0) {
    const ch = src[i];
    const next = src[i + 1];
    if (state === 'code') {
      if (ch === '/' && next === '/') { state = 'line'; i += 2; continue; }
      if (ch === '/' && next === '*') { state = 'block'; i += 2; continue; }
      if (ch === '/' && /[(,=:[!&|?{};+\-*%<>~^]/.test(prevSignificant)) {
        // 正则字面量：跳过字符类 [..] 与转义，直到收尾的未转义 /
        state = 'regex';
        i++;
        let inClass = false;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { state = ch; prevSignificant = ch; i++; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      if (!/\s/.test(ch)) prevSignificant = ch;
    } else if (state === 'line') {
      if (ch === '\n') state = 'code';
    } else if (state === 'block') {
      if (ch === '*' && next === '/') { state = 'code'; i += 2; continue; }
    } else if (state === 'regex') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '[') inClass = true;
      else if (ch === ']') inClass = false;
      else if (ch === '/' && !inClass) { state = 'code'; prevSignificant = '/'; }
    } else {
      if (ch === '\\') { i += 2; continue; }
      if (ch === state) { state = 'code'; prevSignificant = ch; }
    }
    i++;
  }
  return src.slice(start, i);
}

const EXPORTED = [
  // 纯函数（路径口径）
  ['util', 'pathSeparatorForRoot'], ['util', 'normalizeWorkspaceRoot'], ['util', 'workspaceAbsolutePath'],
  // localStorage 读写
  ['files', 'loadWorkspaceRoot'], ['files', 'saveWorkspaceRoot'], ['files', 'readStartupRootRequest'],
  // 弹层与「只问一次」
  ['block', 'validateWorkspaceRoot'], ['block', 'markWorkspaceRootAsked'], ['block', 'hasWorkspaceRootBeenAsked'],
  ['block', 'askWorkspaceRootOnce'], ['block', 'buildFileMenuHtml'], ['block', 'menuItemHtml'],
  ['block', 'joinMenuGroups'], ['block', 'copyTextToClipboard'],
  // 入口
  ['ui', 'bindSidebarMenuEvents']
];

const SOURCES = { util: utilSrc, files: filesSrc, block: blockSrc, ui: uiSrc };
const parts = EXPORTED.map(function (pair) {
  return sliceFunction(SOURCES[pair[0]], pair[1]);
}).join('\n');

// 依赖注入的常量 / 模块级变量：真实实现里它们都在 IIFE 顶层
const prefix = [
  "const WORKSPACE_ROOT_KEY = 'markdown-viewer-workspace-root';",
  "let workspaceRootAsked = false;"
].join('\n');

// menuItemHtml 需要 escapeHtml；buildFileMenuHtml 还需要一批纯拼接辅助，这里给最小可用版
function escapeHtml(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function makeFactory(env) {
  
  const factory = new Function(
    'state', 'localStorage', 'location', 'document', 'toast', 'navigator', 'console',
    'escapeHtml', 'showWorkspaceRootDialog',
    prefix + '\n' + parts + '\n' +
    'return {' + EXPORTED.map(function (p) { return p[1] + ': ' + p[1]; }).join(', ') + '};'
  );
  return factory(
    env.state, env.localStorage, env.location, env.document || {}, env.toast || function () {},
    env.navigator || {}, console, escapeHtml, env.showWorkspaceRootDialog || function () {}
  );
}

// ---------- 极简 localStorage / location 桩 ----------
function makeLocalStorage(seed) {
  const map = Object.create(null);
  if (seed) Object.keys(seed).forEach(function (k) { map[k] = String(seed[k]); });
  return {
    map: map,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem: function (k, v) { map[k] = String(v); },
    removeItem: function (k) { delete map[k]; },
    _dump: function () { return JSON.parse(JSON.stringify(map)); }
  };
}
function makeLocation(search) {
  return { search: search == null ? '' : search };
}

// ============================================================
// A. normalizeWorkspaceRoot：唯一校验 / 规范化入口
// ============================================================
console.log('=== v1.1.47 系统绝对路径（工作区根路径）自测' + (REVERSE ? '（反向验证）' : '') + ' ===\n');
console.log('A. normalizeWorkspaceRoot');
{
  const api = makeFactory({
    state: { workspaceRoot: '' },
    localStorage: makeLocalStorage(),
    location: makeLocation(''),
    _dummy: 1
  });

  eq(api.normalizeWorkspaceRoot('D:\\notes'), 'D:\\notes', 'A1 Windows 路径原样保留');
  eq(api.normalizeWorkspaceRoot('D:\\notes\\'), 'D:\\notes', 'A2 去掉末尾分隔符');
  eq(api.normalizeWorkspaceRoot('  D:\\notes  '), 'D:\\notes', 'A3 去首尾空白');
  eq(api.normalizeWorkspaceRoot('"D:\\notes"'), 'D:\\notes', 'A4 去掉成对引号（资源管理器「复制文件地址」会带）');
  eq(api.normalizeWorkspaceRoot("'D:\\notes'"), 'D:\\notes', 'A5 单引号同样剥掉');
  eq(api.normalizeWorkspaceRoot('D:\\\\notes\\\\sub'), 'D:\\notes\\sub', 'A6 合并重复分隔符');
  eq(api.normalizeWorkspaceRoot('D:\\notes/sub'), 'D:\\notes\\sub', 'A7 混用 / 与 \\ 统一成 \\');
  eq(api.normalizeWorkspaceRoot('D:\\'), 'D:\\', 'A8 盘符根保留一个分隔符（不能变成 D:）');
  eq(api.normalizeWorkspaceRoot('D:'), 'D:\\', 'A9 裸盘符补成盘符根（D: 是「盘符相对」语义，必须纠正）');
  eq(api.normalizeWorkspaceRoot('\\\\server\\share\\'), '\\\\server\\share', 'A10 UNC 保留前两斜杠、去尾部');
  eq(api.normalizeWorkspaceRoot('/home/me/notes/'), '/home/me/notes', 'A11 POSIX 去末尾分隔符');
  eq(api.normalizeWorkspaceRoot('/home//me/notes'), '/home/me/notes', 'A12 POSIX 合并重复分隔符');
  eq(api.normalizeWorkspaceRoot('D:\\notes\n'), 'D:\\notes', 'A13 行尾换行（从终端整行粘贴）被清掉');
  eq(api.normalizeWorkspaceRoot(''), '', 'A14 空串 = 未设置');
  eq(api.normalizeWorkspaceRoot(null), '', 'A15 null = 未设置（不抛错）');
  eq(api.normalizeWorkspaceRoot('   '), '', 'A16 纯空白 = 未设置');
  eq(api.normalizeWorkspaceRoot('\\'), '', 'A17 单个分隔符没有意义 → 未设置');

  // 分隔符风格只按用户输入判断，不假装探测操作系统
  eq(api.pathSeparatorForRoot('D:\\notes'), '\\', 'A18 带盘符 = Windows 风格');
  eq(api.pathSeparatorForRoot('/home/me'), '/', 'A19 无盘符无反斜杠 = POSIX 风格');
  ok(!/process\.platform|navigator\.platform|userAgent/.test(sliceFunction(utilSrc, 'pathSeparatorForRoot')),
    'A20 分隔符不靠运行时探测操作系统（用户贴什么风格就用什么风格）');
}

// ============================================================
// B. workspaceAbsolutePath：拼接（TASKLIST 验收第 4 条）
// ============================================================
console.log('\nB. workspaceAbsolutePath 拼接');
{
  const api = makeFactory({
    state: { workspaceRoot: '' },
    localStorage: makeLocalStorage(),
    location: makeLocation(''),
    _dummy: 1
  });
  const p = api.workspaceAbsolutePath;

  eq(p('', 'notes/a.md'), 'notes/a.md', 'B1 未设根路径 → 原样返回工作区相对路径');
  eq(p(null, 'a.md'), 'a.md', 'B2 null 根路径同样按未设置处理');
  eq(p('', ''), '', 'B3 双空不产生分隔符');
  eq(p('D:\\notes', 'sub/a.md'), 'D:\\notes\\sub\\a.md', 'B4 相对路径的 / 换成 \\');
  eq(p('D:\\notes\\', 'sub/a.md'), 'D:\\notes\\sub\\a.md', 'B5 末尾分隔符不重复（不会出现 D:\\notes\\\\sub）');
  eq(p('D:\\', 'a.md'), 'D:\\a.md', 'B6 盘符根拼接（不会出现 D:\\\\a.md）');
  eq(p('D:\\my notes', 'a b.md'), 'D:\\my notes\\a b.md', 'B7 含空格路径原样保留（不编码、不转义）');
  eq(p('/home/me/notes', 'sub/a.md'), '/home/me/notes/sub/a.md', 'B8 POSIX 拼接');
  eq(p('/home/me/notes/', '/sub/a.md'), '/home/me/notes/sub/a.md', 'B9 相对路径首尾斜杠被剥掉');
  eq(p('D:\\notes', ''), 'D:\\notes', 'B10 空相对路径 = 根路径本身');
  eq(p('\\\\server\\share', 'a.md'), '\\\\server\\share\\a.md', 'B11 UNC 根拼接');
  eq(p('D:\\', '') , 'D:\\', 'B12 根路径末尾已带分隔符时不补');
}

// ============================================================
// C. load / save / 刷新后仍有效（验收第 1、3 条）
// ============================================================
console.log('\nC. saveWorkspaceRoot / loadWorkspaceRoot 往返');
{
  const ls = makeLocalStorage();
  const state = { workspaceRoot: '' };
  const api = makeFactory({
    state: state, localStorage: ls, location: makeLocation(''),
    _dummy: 1
  });

  eq(api.saveWorkspaceRoot('D:\\notes\\'), 'D:\\notes', 'C1 保存前先规范化（落盘的是规范化后的值）');
  eq(ls.getItem('markdown-viewer-workspace-root'), 'D:\\notes', 'C2 存进 localStorage（刷新后还能读回）');
  eq(state.workspaceRoot, 'D:\\notes', 'C3 同步更新 state（不刷新也能立刻生效）');

  state.workspaceRoot = '';
  eq(api.loadWorkspaceRoot(), 'D:\\notes', 'C4 刷新后 loadWorkspaceRoot 读回同一值');
  eq(state.workspaceRoot, 'D:\\notes', 'C5 读回后写进 state');

  eq(api.saveWorkspaceRoot(''), '', 'C6 保存空串 = 清除');
  eq(ls.getItem('markdown-viewer-workspace-root'), null, 'C7 清除时真的删掉键（而不是存一个空串）');
  eq(api.loadWorkspaceRoot(), '', 'C8 清除后读回空');

  ls.setItem('markdown-viewer-workspace-root', '   ');
  eq(api.loadWorkspaceRoot(), '', 'C9 localStorage 里的脏值（纯空白）读回空而不是原样');
  eq(api.saveWorkspaceRoot('D:\\'), 'D:\\', 'C10 盘符根可以保存（不能当成空值被清掉）');
}

// ============================================================
// D. ?root= 启动参数（BUG.md 写的快捷方式入口）
// ============================================================
console.log('\nD. readStartupRootRequest');
{
  const state = { workspaceRoot: '' };
  const api = makeFactory({
    state: state, localStorage: makeLocalStorage(), location: makeLocation('?root=D%3A%5Cnotes'),
    _dummy: 1
  });
  eq(api.readStartupRootRequest(), 'D:\\notes', 'D1 百分号编码的磁盘路径被解码');
  ok(api.readStartupRootRequest() !== 'D%3A%5Cnotes', 'D2 不会把编码串原样当路径用');

  const api2 = makeFactory({
    state: { workspaceRoot: '' }, localStorage: makeLocalStorage(),
    location: makeLocation('?root=%2Fhome%2Fme%2Fnotes'),
    _dummy: 1
  });
  eq(api2.readStartupRootRequest(), '/home/me/notes', 'D3 POSIX 路径也能从 ?root= 带入');

  const api3 = makeFactory({
    state: { workspaceRoot: '' }, localStorage: makeLocalStorage(), location: makeLocation('?open=a.md'),
    _dummy: 1
  });
  eq(api3.readStartupRootRequest(), '', 'D4 没有 root 参数时返回空字符串');
}

// ============================================================
// E. 校验 + 「只问一次」：打开文件夹可录入、取消不打扰（验收第 1、2、6 条）
// ============================================================
console.log('\nE. validateWorkspaceRoot / askWorkspaceRootOnce');
{
  const api = makeFactory({
    state: { workspaceRoot: '' }, localStorage: makeLocalStorage(), location: makeLocation(''),
    _dummy: 1
  });
  eq(api.validateWorkspaceRoot('D:\\notes\\').ok, true, 'E1 合法路径 ok=true');
  eq(api.validateWorkspaceRoot('D:\\notes\\').name, 'D:\\notes', 'E2 校验同时给规范化后的值');
  eq(api.validateWorkspaceRoot('').ok, true, 'E3 空值也是合法的（「清除」不能只能改不能删）');

  // 未设根路径、没问过 → 弹一次
  let dialogCalls = 0;
  const state = { workspaceRoot: '' };
  const ls = makeLocalStorage();
  const apiAsk = makeFactory({
    state: state, localStorage: ls, location: makeLocation(''),
    showWorkspaceRootDialog: function (opts, cb) { dialogCalls++; },
    _dummy: 1
  });
  eq(apiAsk.askWorkspaceRootOnce(), true, 'E4 未设根路径且没问过 → 弹询问层');

  // 已设根路径 → 不再打扰
  state.workspaceRoot = 'D:\\notes';
  dialogCalls = 0;
  eq(apiAsk.askWorkspaceRootOnce(), false, 'E5 已设根路径 → 不再弹（修改走设置抽屉 / 默认目录菜单）');

  // 明确跳过过（localStorage 标记）→ 也不再弹
  state.workspaceRoot = '';
  ls.setItem('markdown-viewer-workspace-root-asked', '1');
  dialogCalls = 0;
  eq(apiAsk.askWorkspaceRootOnce(), false, 'E6 用户已明确跳过一次 → 不再弹（不变成新的打扰）');
  ok(dialogCalls === 0, 'E7 上述两次都没有真的创建弹层');

  // 标记写入
  const apiMark = makeFactory({
    state: { workspaceRoot: '' }, localStorage: makeLocalStorage(), location: makeLocation(''),
    _dummy: 1
  });
  apiMark.markWorkspaceRootAsked();
  ok(apiMark.hasWorkspaceRootBeenAsked(), 'E8 markWorkspaceRootAsked 之后 hasWorkspaceRootBeenAsked 为真');

  // 「取消录入不阻断打开目录」：askWorkspaceRootOnce 的返回只表示「这次弹没弹」，
  // 调用方不 return / 不 await 它 —— 静态断言调用点的写法
  const folderFlow = sliceFunction(uiSrc, 'bindFileOpenEvents');
  ok(/askWorkspaceRootOnce\(\)/.test(folderFlow), 'E9 打开文件夹流程里调用了 askWorkspaceRootOnce');
  ok(!/return\s+askWorkspaceRootOnce|await\s+askWorkspaceRootOnce/.test(folderFlow),
    'E10 打开目录不等用户录入（取消不会阻断目录打开）');
  ok(folderFlow.indexOf('indexFiles(') < folderFlow.lastIndexOf('askWorkspaceRootOnce()'),
    'E11 先打开目录、再顺带询问（顺序反了会出现「先弹框后打开」）');
}

// ============================================================
// F. 复制路径：文案随状态变 + 未设置时提示（验收第 5 条 + §6.10）
// ============================================================
console.log('\nF. 右键「复制文件路径」文案与拼接');
{
  const api = makeFactory({
    state: { workspaceRoot: 'D:\\notes' }, localStorage: makeLocalStorage(), location: makeLocation(''),
    _dummy: 1
  });

  const withRoot = api.buildFileMenuHtml({ canCopyPath: true, copyPathLabel: '📋 复制文件路径（系统绝对路径）' });
  ok(withRoot.html.indexOf('ctx-copy-path') >= 0, 'F1 设了根路径仍渲染「复制文件路径」项');
  ok(withRoot.html.indexOf('系统绝对路径') >= 0, 'F2 设了根路径时菜单文案写明「系统绝对路径」');

  const noRoot = api.buildFileMenuHtml({ canCopyPath: true, copyPathLabel: '📋 复制文件路径（未设根路径，复制相对路径）' });
  ok(noRoot.html.indexOf('复制相对路径') >= 0, 'F3 未设根路径时菜单文案如实写「复制相对路径」');
  ok(noRoot.html.indexOf('系统绝对路径') < 0, 'F4 未设根路径时不得承诺绝对路径（§6.14 只承诺做得到的）');

  // 文案是独立字符串参数，不复用可用性布尔（§6.10）
  ok(/copyPathLabel/.test(sliceFunction(blockSrc, 'buildFileMenuHtml')),
    'F5 buildFileMenuHtml 用独立 copyPathLabel 参数，没有复用 canCopyPath');
  const fileBranch = sliceFunction(uiSrc, 'bindSidebarMenuEvents');
  ok(fileBranch.indexOf('copyPathLabel:') >= 0, 'F6 菜单生成时传了 copyPathLabel');

  // 点击分支：拼绝对路径 + 两套 toast 文案
  ok(/workspaceAbsolutePath\(state\.workspaceRoot, item\.path\)/.test(fileBranch),
    'F7 复制前用 workspaceAbsolutePath 拼，不是直接 copyTextToClipboard(item.path)');
  ok(fileBranch.indexOf('已复制系统绝对路径') >= 0, 'F8 有根路径时 toast 说明复制的是系统绝对路径');
  ok(fileBranch.indexOf('未设置工作区根路径') >= 0, 'F9 无根路径时 toast 讲清原因（不能静默给相对路径）');
  ok(/copyTextToClipboard\(absolute,/.test(fileBranch), 'F10 复制走 copyTextToClipboard 的第二参数传文案');

  // copyTextToClipboard 必须真的用第二参数，否则上面两处文案不生效
  const copyFn = sliceFunction(blockSrc, 'copyTextToClipboard');
  ok(/okMessage/.test(copyFn), 'F11 copyTextToClipboard 接受 okMessage 参数');
  ok(/doneMessage/.test(copyFn), 'F12 toast 用的是 doneMessage（不是写死「已复制」）');
}

// ============================================================
// G. 设置抽屉 / 默认目录菜单的入口（验收第 1、2 条）
// ============================================================
console.log('\nG. 入口与回填');
{
  ok(htmlSrc.indexOf('id="workspace-root-input"') >= 0, 'G1 index.html 有根路径输入框');
  ok(htmlSrc.indexOf('id="btn-workspace-root-save"') >= 0, 'G2 有保存按钮');
  ok(htmlSrc.indexOf('id="btn-workspace-root-clear"') >= 0, 'G3 有清除按钮（风险项要求「可修改 / 清除」）');
  ok(htmlSrc.indexOf('id="btn-workspace-root-dir"') >= 0, 'G4 默认目录下拉里有主动录入入口');

  // 输入框必须在 links 设置组里（新增设置项的落点不能凭空多出一个分组）
  const linksStart = htmlSrc.indexOf('data-settings-section="links"');
  const linksEnd = htmlSrc.indexOf('</details>', linksStart);
  const inLinks = htmlSrc.slice(linksStart, linksEnd);
  ok(inLinks.indexOf('workspace-root-input') >= 0, 'G5 根路径输入框在「路径与链接」设置组内');

  const bindTheme = sliceFunction(uiSrc, 'bindThemeDrawerEvents');
  ok(bindTheme.indexOf("'btn-workspace-root-save'") >= 0, 'G6 保存按钮的点击绑定在设置抽屉功能域里');
  ok(bindTheme.indexOf("'btn-workspace-root-clear'") >= 0, 'G7 清除按钮的点击绑定在设置抽屉功能域里');
  ok(/saveWorkspaceRoot\(/.test(bindTheme), 'G8 两个按钮都走 saveWorkspaceRoot（唯一写入口）');

  // 「设置 → 控件」唯一回填出口（§6.15 第 6 条）
  const renderFn = sliceFunction(themeSrc, 'renderSettingsEditor');
  ok(renderFn.indexOf("'workspace-root-input'") >= 0, 'G9 renderSettingsEditor 回填根路径输入框');

  // init 必须在 bindEvents 之前读进来，否则首帧菜单文案是错的
  const initFn = sliceFunction(uiSrc, 'init');
  const loadIdx = initFn.indexOf('loadWorkspaceRoot()');
  const bindIdx = initFn.indexOf('bindEvents()');
  ok(loadIdx >= 0, 'G10 init 里调用 loadWorkspaceRoot');
  ok(bindIdx >= 0 && loadIdx < bindIdx, 'G11 读根路径在 bindEvents 之前（首帧菜单文案才对）');
  ok(initFn.indexOf('readStartupRootRequest()') >= 0, 'G12 init 里处理 ?root= 启动参数');
  ok(initFn.indexOf('saveWorkspaceRoot(startupRoot)') >= 0, 'G13 ?root= 带入的值走同一个 saveWorkspaceRoot');

  // 默认目录两个入口都要补录 / 修改（它们绑定在 bindFileOpenEvents 里，不在侧栏菜单域）
  const fileOpenBind = sliceFunction(uiSrc, 'bindFileOpenEvents');
  ok(fileOpenBind.indexOf('openDefaultDirectoryManually') >= 0, 'G14 默认目录菜单仍接 openDefaultDirectoryManually');
  ok(fileOpenBind.indexOf('setCurrentDirectoryAsDefault') >= 0, 'G15 默认目录菜单仍接 setCurrentDirectoryAsDefault');
  ok(fileOpenBind.indexOf('askWorkspaceRootOnce') >= 0, 'G16 打开 / 设定默认目录后可补录 / 修改根路径');
  ok(fileOpenBind.indexOf('btn-workspace-root-dir') >= 0, 'G16b 默认目录下拉里有「工作区根路径…」主动入口');

  // 弹层复用统一骨架（不新造一层遮罩）
  ok(/buildDialogShell\(\{/.test(sliceFunction(blockSrc, 'showWorkspaceRootDialog')),
    'G17 根路径弹层复用 buildDialogShell（Esc / 遮罩 / 取消行为与其他弹层一致）');
  // 不得把用户输入描述成浏览器探测结果
  ok(/手动填写|需要你.*填写/.test(sliceFunction(blockSrc, 'showWorkspaceRootDialog')),
    'G18 弹层文案明确说「需要用户手动填写」（不能写成浏览器探测结果）');
  ok(/不暴露/.test(sliceFunction(blockSrc, 'showWorkspaceRootDialog')),
    'G19 弹层文案讲清浏览器不暴露系统路径这个事实');

  // ---- 「📁 选择目录…」：由本地服务器弹系统原生文件夹对话框（v1.1.47，BUG.md BUG-02）----
  // 手输框**必须保留**为兜底：没有服务器 / 缺 zenity 的机器只能手输，按钮只是更省事的一条路。
  ok(htmlSrc.indexOf('id="btn-workspace-root-pick"') >= 0, 'G20 设置抽屉里有「📁 选择」按钮');
  ok(inLinks.indexOf('btn-workspace-root-pick') >= 0, 'G21 选择按钮和输入框在同一个设置组里');
  ok(bindTheme.indexOf("'btn-workspace-root-pick'") >= 0, 'G22 选择按钮的点击绑定在设置抽屉功能域里');
  ok(/runWorkspaceRootPick\(/.test(bindTheme), 'G23 抽屉按钮走 runWorkspaceRootPick（唯一实现）');
  ok(/saveWorkspaceRoot\(/.test(bindTheme), 'G24 选中的目录仍走 saveWorkspaceRoot（唯一写入口）');

  const dialogFn = sliceFunction(blockSrc, 'showWorkspaceRootDialog');
  ok(dialogFn.indexOf('btn-rename-pick-dir') >= 0, 'G25 根路径弹层里也能直接「选择目录」');
  ok(/runWorkspaceRootPick\(/.test(dialogFn), 'G26 弹层按钮同样走 runWorkspaceRootPick');
  ok(/input\.value = path/.test(dialogFn), 'G27 选中目录回填输入框（接着 sync + submit 落盘）');

  const pickRun = sliceFunction(blockSrc, 'runWorkspaceRootPick');
  ok(pickRun.indexOf("'cancelled'") >= 0, 'G28 用户取消时静默（不弹错、不动已存值）');
  ok(pickRun.indexOf('onPicked') >= 0, 'G29 成功结果通过回调交回调用方（不自己写 localStorage）');

  const markFn = sliceFunction(blockSrc, 'markWorkspacePickButton');
  ok(/workspacePickerAvailable\(\)/.test(markFn), 'G30 可用性按 workspacePickerAvailable 判定');
  ok(/disabled/.test(markFn), 'G31 不可用时置灰而不是把入口藏掉（§6.4）');
  ok(/title/.test(markFn), 'G32 置灰时用 title 写明原因');

  const requestFn = sliceFunction(filesSrc, 'requestWorkspaceRootPick');
  ok(requestFn.indexOf("'/api/choose-dir'") >= 0, 'G33 请求打到本地服务器的 /api/choose-dir');
  ok(/WORKSPACE_PICK_HEADER/.test(sliceFunction(filesSrc, 'getWorkspacePickHeaders')),
    'G34 带自定义请求头（逼出 CORS 预检，挡住跨站静默调用）');
  ok(/normalizeWorkspaceRoot\(/.test(requestFn),
    'G35 服务端返回的路径仍过 normalizeWorkspaceRoot（不信任外部输入）');
}

// ============================================================
// H. 静态约束：唯一实现 / 拼接产物一致
// ============================================================
console.log('\nH. 静态约束');
{
  eq((bundled.match(/^  function normalizeWorkspaceRoot\(/gm) || []).length, 1,
    'H1 normalizeWorkspaceRoot 只有一个定义（多一份必然先走偏一个口径）');
  eq((bundled.match(/^  function workspaceAbsolutePath\(/gm) || []).length, 1,
    'H2 workspaceAbsolutePath 只有一个定义');
  eq((bundled.match(/^  function saveWorkspaceRoot\(/gm) || []).length, 1,
    'H3 saveWorkspaceRoot 只有一个定义');
  ok(bundled.indexOf('workspaceAbsolutePath') >= 0, 'H4 拼接产物里有工作区根路径逻辑（别忘了 --bundle）');
  ok(jsHas('workspaceAbsolutePath(state.workspaceRoot'), 'H5 拼接产物里的复制分支用的是拼好的绝对路径');
  eq((bundled.match(/'markdown-viewer-workspace-root'/g) || []).length, 1,
    'H6 localStorage 键只在一处定义（10-core-util.js 的常量），别处写字面量就会分叉');

  // 选择目录这条链路也要求「只有一份实现」（v1.1.47）：抽屉与弹层两个按钮共用同一套，
  // 各写一份必然一边改了另一边没改（§6.26 的教训）。
  eq((bundled.match(/^  function requestWorkspaceRootPick\(/gm) || []).length, 1,
    'H7 requestWorkspaceRootPick 只有一个定义（唯一 HTTP 入口）');
  eq((bundled.match(/^  function runWorkspaceRootPick\(/gm) || []).length, 1,
    'H8 runWorkspaceRootPick 只有一个定义');
  eq((bundled.match(/^  function markWorkspacePickButton\(/gm) || []).length, 1,
    'H9 markWorkspacePickButton 只有一个定义');
  eq((bundled.match(/^  function describeWorkspacePickFailure\(/gm) || []).length, 1,
    'H10 失败措辞只有一个出口');
  ok(jsHas('/api/choose-dir'), 'H11 拼接产物里有服务端选择接口的调用（别忘了 --bundle）');
}

function jsHas(s) { return bundled.indexOf(s) >= 0; }

console.log('\n' + (failures ? '✗ 失败 ' + failures + ' / ' + checks + ' 项' : '✓ 全部通过（' + checks + ' 项）'));
process.exit(failures ? 1 : 0);
