#!/usr/bin/env node
/* ============================================================
 * v1.1.38 自测：文档列表右键菜单 + 重命名真改磁盘
 *
 * 运行：node tests/file_menu_rename_selfcheck.js      退出码 0 = 通过
 * 反向验证：REVERSE=1 时应当失败（检查器不会失败的检查等于没有检查）
 *
 * 验的是这次要解决的问题本身：
 *   1. 重命名**真的动了磁盘**：调用顺序必须是 读旧 → 建新 → 写 → close → 删旧
 *      （删旧放最后，删早了写入失败就等于把原文件弄丢）；
 *   2. 传输内容必须是**二进制 ArrayBuffer**（走 text() 会把 GBK / 带 BOM / 二进制内容改坏）；
 *   3. 写入中途抛错时：**半成品被清理**、旧文件保留、renameFile 返回 false、列表名不变；
 *   4. 能力不足（快照模式 / 没有句柄 / 权限被拒）时：只改列表名 + 如实提示，不谎称磁盘也改了；
 *   5. 改名当前文档时：state.files / currentPath / 阅读现场（lastPath + scrollByPath 键）一起搬；
 *   6. validateRenameName 的各类非法名；buildFileMenuHtml 的分组与**独立布尔**；
 *   7. 静态约束：index.html 的 #context-menu 是空壳（条目由 JS 生成），
 *      clampMenuIntoViewport 只有一个定义（两份必然有一份先走偏）。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const filesSrc = fs.readFileSync(path.join(ROOT, 'src', '24-core-files.js'), 'utf8');
const blockSrc = fs.readFileSync(path.join(ROOT, 'src', '31-core-block.js'), 'utf8');
const utilSrc = fs.readFileSync(path.join(ROOT, 'src', '10-core-util.js'), 'utf8');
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
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  ok(a === b, name, 'expected ' + b + ' got ' + a);
}

// ---------- 抽取：按花括号配对切出一个函数（跳过字符串 / 注释里的花括号） ----------
function sliceFunction(src, name) {
  const re = new RegExp('^  (?:async )?function ' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('找不到函数 ' + name);
  const start = m.index;
  let i = src.indexOf('\n', start) + 1;
  let depth = 1;
  let state = 'code';
  while (i < src.length && depth > 0) {
    const ch = src[i];
    const next = src[i + 1];
    if (state === 'code') {
      if (ch === '/' && next === '/') { state = 'line'; i += 2; continue; }
      if (ch === '/' && next === '*') { state = 'block'; i += 2; continue; }
      if (ch === "'" || ch === '"' || ch === '`') { state = ch; i++; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    } else if (state === 'line') {
      if (ch === '\n') state = 'code';
    } else if (state === 'block') {
      if (ch === '*' && next === '/') { state = 'code'; i += 2; continue; }
    } else {
      if (ch === '\\') { i += 2; continue; }
      if (ch === state) state = 'code';
    }
    i++;
  }
  return src.slice(start, i);
}

// v1.1.39 起 renameEntryOnDisk 的权限块抽成了 ensureWritePermission，
// validateRenameName 复用 validateEntryNameShape，菜单改用 menuItemHtml / joinMenuGroups，
// 路径一律走 trimDirPath / parentDirOf / joinDirName —— 切片清单必须跟着长（缺一个就 ReferenceError）
const parts = [
  sliceFunction(utilSrc, 'trimDirPath'),
  sliceFunction(utilSrc, 'parentDirOf'),
  sliceFunction(utilSrc, 'joinDirName'),
  sliceFunction(filesSrc, 'getDirectoryHandleByPath'),
  sliceFunction(filesSrc, 'ensureWritePermission'),
  sliceFunction(filesSrc, 'renameEntryOnDisk'),
  sliceFunction(filesSrc, 'migrateReadingStatePath'),
  sliceFunction(filesSrc, 'renameFile'),
  sliceFunction(blockSrc, 'validateEntryNameShape'),
  sliceFunction(blockSrc, 'validateRenameName'),
  sliceFunction(blockSrc, 'menuItemHtml'),
  sliceFunction(blockSrc, 'joinMenuGroups'),
  sliceFunction(blockSrc, 'buildFileMenuHtml'),
  sliceFunction(blockSrc, 'clampMenuIntoViewport')
].join('\n');

const factory = new Function(
  'state', 'toast', 'document', 'saveReadingState', 'renderTree', 'openFile', 'saveSnapshotToDb', 'console', 'window', 'escapeHtml',
  parts + '\n' +
  'return { getDirectoryHandleByPath: getDirectoryHandleByPath,' +
  ' ensureWritePermission: ensureWritePermission,' +
  ' renameEntryOnDisk: renameEntryOnDisk,' +
  ' migrateReadingStatePath: migrateReadingStatePath,' +
  ' renameFile: renameFile,' +
  ' validateRenameName: validateRenameName,' +
  ' buildFileMenuHtml: buildFileMenuHtml,' +
  ' clampMenuIntoViewport: clampMenuIntoViewport };'
);

// ---------- 环境桩 ----------
function makeEnv(opts) {
  const o = opts || {};
  const log = [];
  const writes = [];
  const toasts = [];
  const openCalls = [];

  const state = {
    files: o.files || [],
    currentPath: o.currentPath || null,
    dirReadOnly: !!o.dirReadOnly,
    dirHandle: null,
    readingState: o.readingState || { lastPath: null, scrollByPath: {} },
    searchTextCache: o.searchTextCache || {},
    snapshotData: o.snapshotData || null,
    isDefaultSession: true
  };
  const documentStub = { title: 'Markdown Viewer' };
  const windowStub = { innerWidth: o.vw || 1200, innerHeight: o.vh || 800 };
  const saved = { readingState: 0, snapshot: 0, renderTree: 0 };
  const disk = o.disk || {};   // name -> Uint8Array

  // 目录句柄：getFileHandle / removeEntry / queryPermission 全在这里，记录调用顺序
  const dirHandle = {
    queryPermission: async function () {
      log.push('query-permission');
      return o.permission || 'granted';
    },
    requestPermission: async function () {
      log.push('request-permission');
      return o.requestPermission || o.permission || 'granted';
    },
    getFileHandle: async function (name, options) {
      const isCreate = !!(options && options.create);
      log.push(isCreate ? 'create:' + name : 'open:' + name);
      if (!isCreate && !Object.prototype.hasOwnProperty.call(disk, name)) {
        const err = new Error('NotFoundError');
        err.name = 'NotFoundError';
        throw err;
      }
      return {
        getFile: async function () {
          log.push('read');
          const bytes = disk[name];
          return {
            // 真实实现必须是 arrayBuffer；变异测试会把它换成 text()
            arrayBuffer: async function () {
              return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            },
            text: async function () {
              return Buffer.from(bytes).toString('utf8');
            }
          };
        },
        createWritable: async function () {
          log.push('create-writable');
          return {
            write: async function (data) {
              log.push('write');
              if (o.throwOnWrite) throw new Error('quota exceeded');
              writes.push(data);
            },
            close: async function () {
              log.push('close');
              if (o.throwOnClose) throw new Error('close failed');
            }
          };
        }
      };
    },
    removeEntry: async function (name) {
      log.push('remove:' + name);
      if (o.throwOnRemove) throw new Error('remove failed');
      delete disk[name];
    },
    getDirectoryHandle: async function (name) {
      log.push('open-dir:' + name);
      if (o.missingDir) throw new Error('NotFoundError');
      return dirHandle;
    }
  };
  state.dirHandle = o.noHandle ? null : dirHandle;

  const api = factory(
    state,
    function (msg) { toasts.push(msg); },
    documentStub,
    function () { saved.readingState++; },
    function () { saved.renderTree++; },
    async function (item, keepScroll) { openCalls.push({ path: item.path, keepScroll: !!keepScroll }); },
    async function () { saved.snapshot++; },
    { warn: function () {}, log: function () {} },
    windowStub,
    function (v) {
      return String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
  );

  return {
    api: api, state: state, log: log, writes: writes, toasts: toasts,
    openCalls: openCalls, saved: saved, disk: disk, dirHandle: dirHandle,
    documentStub: documentStub
  };
}

function bytes(str) {
  return Uint8Array.from(Buffer.from(str, 'utf8'));
}

async function run() {
  console.log('=== v1.1.38 文档列表菜单 + 重命名自测 ===');

  // ---------- 1) 磁盘改名的调用顺序与二进制内容 ----------
  console.log('\n[1] renameEntryOnDisk：顺序 读旧 → 建新 → 写 → close → 删旧，内容是 ArrayBuffer');
  {
    const content = '# 标题\n正文\n';
    const env = makeEnv({ disk: { 'a.md': bytes(content) } });
    const res = await env.api.renameEntryOnDisk(env.dirHandle, '', 'a.md', 'b.md');

    ok(res.ok === true, '返回 ok', JSON.stringify(res));
    eq(env.log.filter(function (x) { return x !== 'query-permission'; }),
      ['open:a.md', 'read', 'create:b.md', 'create-writable', 'write', 'close', 'remove:a.md'],
      '调用顺序正确（删旧必须是最后一步）');
    ok(env.writes.length === 1, '只写一次');
    const data = env.writes[0];
    ok(data instanceof ArrayBuffer, 'write 收到的是 ArrayBuffer', data && data.constructor && data.constructor.name);
    eq(Buffer.from(data).toString('utf8'), content, '字节内容与原文一致（逐字节不变）');
    ok(env.disk['a.md'] === undefined, '旧文件已删除');
  }

  // ---------- 2) 写入中途抛错：清理半成品、旧文件保留 ----------
  console.log('\n[2] 写入中途抛错：半成品清理 + 旧文件保留 + 返回 false');
  {
    const env = makeEnv({ disk: { 'a.md': bytes('keep me') }, throwOnWrite: true });
    const res = await env.api.renameEntryOnDisk(env.dirHandle, '', 'a.md', 'b.md');

    ok(res.ok === false, '返回失败');
    ok(/^error:/.test(res.reason), 'reason 以 error: 开头', res.reason);
    ok(env.log.indexOf('remove:b.md') >= 0, '半成品 b.md 被清理');
    ok(env.log.indexOf('remove:a.md') < 0, '旧文件 a.md 没有被删（删旧在最后一步）');
    ok(env.disk['a.md'] !== undefined, '旧文件仍在磁盘上');
  }

  // ---------- 3) 权限被拒：不做任何写操作 ----------
  console.log('\n[3] 权限被拒：no-permission 且不建新文件');
  {
    const env = makeEnv({ disk: { 'a.md': bytes('x') }, permission: 'prompt', requestPermission: 'denied' });
    const res = await env.api.renameEntryOnDisk(env.dirHandle, '', 'a.md', 'b.md');
    eq(res.reason, 'no-permission', 'reason = no-permission');
    ok(env.log.indexOf('create:b.md') < 0, '没有创建新文件');
    ok(env.disk['a.md'] !== undefined, '旧文件未受影响');
  }

  // ---------- 4) renameFile：成功路径把列表 / 当前文档 / 阅读现场一起搬 ----------
  console.log('\n[4] renameFile 成功：列表 + currentPath + 阅读现场一起迁移');
  {
    const files = [{ name: 'a.md', path: 'notes/a.md' }];
    const env = makeEnv({
      files: files,
      currentPath: 'notes/a.md',
      disk: { 'a.md': bytes('hello') },
      readingState: { lastPath: 'notes/a.md', scrollByPath: { 'notes/a.md': 320, 'other.md': 10 } },
      searchTextCache: { 'notes/a.md': 'hello' }
    });
    const ret = await env.api.renameFile('notes/a.md', 'b.md');

    ok(ret === true, '返回 true');
    eq(files[0].name, 'b.md', '列表名已改');
    eq(files[0].path, 'notes/b.md', '列表路径已改（保留目录前缀）');
    eq(env.state.currentPath, 'notes/b.md', 'currentPath 已改');
    eq(env.documentStub.title, 'b.md - Markdown Viewer', 'document.title 已改');
    eq(env.state.readingState.lastPath, 'notes/b.md', '阅读现场 lastPath 已迁移');
    eq(env.state.readingState.scrollByPath['notes/b.md'], 320, 'scrollByPath 的键已迁移');
    ok(!Object.prototype.hasOwnProperty.call(env.state.readingState.scrollByPath, 'notes/a.md'), '旧键已删除');
    eq(env.state.searchTextCache['notes/b.md'], 'hello', '搜索文本缓存键已迁移');
    ok(env.saved.readingState > 0, 'saveReadingState 被调用（落盘）');
    ok(env.openCalls.length === 1 && env.openCalls[0].keepScroll === true, '当前文档按 keepScroll 重开');
    ok(env.toasts.join('|').indexOf('磁盘 + 列表') >= 0, 'toast 说明磁盘与列表都改了');
    ok(env.log.indexOf('remove:a.md') >= 0, '磁盘旧文件名被删除');
  }

  // ---------- 5) renameFile：写入失败 → 列表不变、返回 false ----------
  console.log('\n[5] renameFile 写入失败：磁盘与列表都不半改');
  {
    const files = [{ name: 'a.md', path: 'a.md' }];
    const env = makeEnv({ files: files, currentPath: 'a.md', disk: { 'a.md': bytes('x') }, throwOnWrite: true });
    const ret = await env.api.renameFile('a.md', 'b.md');

    ok(ret === false, '返回 false');
    eq(files[0].name, 'a.md', '列表名未变');
    eq(files[0].path, 'a.md', '列表路径未变');
    eq(env.state.currentPath, 'a.md', 'currentPath 未变');
    ok(env.openCalls.length === 0, '没有触发重开文档');
    ok(env.toasts.join('|').indexOf('重命名失败') >= 0, 'toast 如实说明失败');
  }

  // ---------- 6) 能力不足：快照模式 / 无句柄 / 权限拒 → 只改列表名并说明 ----------
  console.log('\n[6] 能力不足时只改列表名，且如实提示');
  {
    const files = [{ name: 'a.md', path: 'a.md' }];
    const snapshotFiles = [{ name: 'a.md', path: 'a.md' }];
    const env = makeEnv({
      files: files,
      dirReadOnly: true,
      snapshotData: { files: snapshotFiles, images: [] },
      readingState: { lastPath: null, scrollByPath: {} }
    });
    const ret = await env.api.renameFile('a.md', 'b.md');
    ok(ret === true, '快照模式下仍改列表名');
    eq(files[0].name, 'b.md', '列表名已改');
    eq(snapshotFiles[0].path, 'b.md', '快照缓存里的路径同步');
    ok(env.log.length === 0, '快照模式不碰磁盘');
    ok(env.toasts.join('|').indexOf('快照模式') >= 0, 'toast 说明快照模式只改列表名');
  }
  {
    const files = [{ name: 'a.md', path: 'a.md' }];
    const env = makeEnv({ files: files, noHandle: true });
    const ret = await env.api.renameFile('a.md', 'b.md');
    ok(ret === true && files[0].name === 'b.md', '无句柄：改列表名');
    ok(env.toasts.join('|').indexOf('没有目录句柄') >= 0, 'toast 说明没有目录句柄');
  }
  {
    const files = [{ name: 'a.md', path: 'a.md' }];
    const env = makeEnv({ files: files, disk: { 'a.md': bytes('x') }, permission: 'denied', requestPermission: 'denied' });
    const ret = await env.api.renameFile('a.md', 'b.md');
    ok(ret === true && files[0].name === 'b.md', '权限被拒：改列表名');
    ok(env.toasts.join('|').indexOf('没有写入权限') >= 0, 'toast 说明权限不足');
  }

  // ---------- 7) validateRenameName ----------
  console.log('\n[7] validateRenameName');
  {
    const item = { name: 'a.md', path: 'notes/a.md' };
    const files = [item, { name: 'b.md', path: 'notes/b.md' }];
    // validateRenameName 不依赖外部状态：用同一个抽取结果即可（makeEnv 只是提供 api 门面）
    const api = makeEnv({ files: files }).api;
    const vf = function (raw) {
      return api.validateRenameName(raw, item, files);
    };

    ok(vf('').ok === false, '空名不合法');
    ok(vf('   ').ok === false, '全空白不合法');
    ok(vf('a.md').ok === false, '与原名字相同不合法');
    ok(vf('b.md').ok === false, '同目录同名不合法');
    ok(vf('x/y.md').ok === false, '含斜杠不合法');
    ok(vf('x' + String.fromCharCode(92) + 'y.md').ok === false, '含反斜杠不合法');
    ok(vf('a?.md').ok === false, '含 ? 不合法');
    ok(vf('a.md.').ok === false, '以点结尾不合法');
    ok(vf('..').ok === false, '「..」不合法');
    const good = vf('  c.md  ');
    ok(good.ok === true, '首尾空白夹掉后合法', JSON.stringify(good));
    eq(good.name, 'c.md', 'name 为夹空白后的成品名');
    eq(good.newPath, 'notes/c.md', 'newPath 保留目录前缀');
    const sub = makeEnv({}).api.validateRenameName('d.md', { name: 'a.md', path: 'a.md' }, [{ name: 'a.md', path: 'a.md' }]);
    eq(sub.newPath, 'd.md', '根目录文件不拼出多余的斜杠');
  }

  // ---------- 8) buildFileMenuHtml：分组 + 独立布尔 ----------
  console.log('\n[8] buildFileMenuHtml：分组顺序与独立布尔');
  {
    const all = makeEnv({}).api.buildFileMenuHtml({ canCopyPath: true, canRename: true, canRemoveFromList: true });
    ok(all.hasAny === true, 'hasAny = true');
    const order = ['ctx-copy-path', 'ctx-rename', 'context-menu-sep', 'ctx-remove'];
    let last = -1;
    let ordered = true;
    order.forEach(function (token) {
      const i = all.html.indexOf(token);
      if (i < 0 || i < last) ordered = false;
      last = i;
    });
    ok(ordered, '顺序：复制路径 → 重命名 → 分隔线 → 从列表移除', all.html);
    ok(all.html.indexOf('ctx-danger') > all.html.indexOf('context-menu-sep'), '危险项在分隔线之后');

    const noCopy = makeEnv({}).api.buildFileMenuHtml({ canCopyPath: false, canRename: true, canRemoveFromList: true });
    ok(noCopy.html.indexOf('ctx-copy-path') < 0, 'canCopyPath=false 时不渲染复制项');
    ok(noCopy.html.indexOf('ctx-rename') >= 0, 'canCopyPath=false 不影响重命名（独立布尔）');

    const noRemove = makeEnv({}).api.buildFileMenuHtml({ canCopyPath: true, canRename: true, canRemoveFromList: false });
    ok(noRemove.html.indexOf('ctx-remove') < 0, 'canRemoveFromList=false 不渲染移除项');
    ok(noRemove.html.indexOf('context-menu-sep') < 0, '没有危险项就不出现孤立的分隔线');

    const none = makeEnv({}).api.buildFileMenuHtml({ canCopyPath: false, canRename: false, canRemoveFromList: false });
    eq(none.hasAny, false, '全关时 hasAny=false（调用方据此直接不弹菜单）');
    eq(none.html, '', '全关时 html 为空');
  }

  // ---------- 9) 静态约束 ----------
  console.log('\n[9] 静态约束');
  {
    const menuDivs = htmlSrc.match(/<div id="context-menu"[^>]*>/g) || [];
    ok(menuDivs.length === 1, '#context-menu 只出现一次');
    ok(htmlSrc.indexOf('<div id="context-menu" class="context-menu" hidden></div>') > 0,
      '#context-menu 是空壳容器（条目由 buildFileMenuHtml 生成）');
    ok(!/id="context-menu"[\s\S]{0,400}ctx-rename/.test(htmlSrc), 'index.html 里不再写死 ctx-rename 按钮');

    const clampDefs = bundled.match(/function clampMenuIntoViewport\s*\(/g) || [];
    eq(clampDefs.length, 1, 'clampMenuIntoViewport 只有一个定义（两处各写一份必然走偏）');
    ok(bundled.indexOf('Math.min(x, window.innerWidth - 180)') < 0, '文件菜单不再用写死的视口常数摆放');
    ok(bundled.indexOf('clampMenuIntoViewport(ctxMenu') >= 0, '文件菜单调用统一的浏览器内摆放函数');
  }

  // ---------- 10) 菜单摆放：按实测尺寸夹进视口（验收点 ①） ----------
  console.log('\n[10] clampMenuIntoViewport：窗口底部/右侧右键时最后一项仍完整可见');
  {
    function place(opts) {
      const env = makeEnv(opts);
      const menu = { style: {}, getBoundingClientRect: function () { return { width: opts.w, height: opts.h }; } };
      env.api.clampMenuIntoViewport(menu, opts.x, opts.y);
      return { left: parseFloat(menu.style.left), top: parseFloat(menu.style.top) };
    }

    // 视口中央：位置原样不动
    let p = place({ w: 180, h: 200, x: 100, y: 100, vw: 1200, vh: 800 });
    eq(p.left, 100, '视口中央：不做无谓位移（left）');
    eq(p.top, 100, '视口中央：不做无谓位移（top）');

    // 底部：y + h + 8 越界 → 上移让底边贴住视口底
    p = place({ w: 180, h: 200, x: 100, y: 760, vw: 1200, vh: 800 });
    eq(p.top, 800 - 200 - 8, '贴窗口底部右键：菜单整体上移，最后一项不被裁');
    ok(p.top + 200 <= 800, '底边在视口内（不溢出）');

    // 右侧：x + w + 8 越界 → 翻到光标左侧（与系统右键菜单一致）
    p = place({ w: 180, h: 200, x: 1150, y: 100, vw: 1200, vh: 800 });
    eq(p.left, 1150 - 180, '贴窗口右侧右键：翻到光标左侧');
    ok(p.left + 180 <= 1200, '右边在视口内（不溢出）');

    // 菜单比视口还高：夹到顶部 margin，而不是负值
    p = place({ w: 180, h: 900, x: 100, y: 100, vw: 1200, vh: 800 });
    eq(p.top, 8, '菜单高于视口：夹到顶部 margin（不出现负偏移）');

    // 窄视口但翻到左侧放得下：停在左侧（不再二次夹取）
    p = place({ w: 180, h: 100, x: 250, y: 50, vw: 300, vh: 800 });
    eq(p.left, 250 - 180, '窄视口：翻到左侧放得下就停在左侧');
    ok(p.left + 180 <= 300, '右边在视口内');

    // 横向两侧都放不下（菜单比「光标到右边缘」还宽）：夹到右边 margin，绝不出现负值
    p = place({ w: 280, h: 100, x: 250, y: 50, vw: 300, vh: 800 });
    eq(p.left, 8, '窄视口 + 宽菜单：翻到左侧仍越界 → 贴左边 margin');
    ok(p.left >= 8, '左边不小于 margin（不出现负偏移）');
  }
}

run().then(function () {
  console.log('\n=== ' + checks + ' 项检查，' + failures + ' 项失败 ===');
  if (REVERSE) {
    console.log(failures > 0 ? '✓ 反向验证通过：检查器确实会失败' : '✗ 反向验证失败：检查器恒通过，等于没检查');
    process.exitCode = failures > 0 ? 0 : 1;
    return;
  }
  process.exitCode = failures === 0 ? 0 : 1;
}).catch(function (e) {
  console.error(e && e.stack ? e.stack : e);
  process.exitCode = 1;
});
