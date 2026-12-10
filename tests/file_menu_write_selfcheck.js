#!/usr/bin/env node
/* ============================================================
 * v1.1.39 自测：笔记库写操作（新建文档 / 新建文件夹 / 移动到…）
 *
 * 运行：node tests/file_menu_write_selfcheck.js        退出码 0 = 通过
 * 反向验证：REVERSE=1 时应当失败（不会失败的检查等于没有检查）
 *
 * 验的是这次要解决的问题本身：
 *   1. 新建**真的在磁盘上落条目**：空文档也要写 0 字节文件（否则写回时
 *      getFileHandle 不带 create 会 NotFoundError，刷新一次文档就没了）；
 *   2. 写入中途抛错时：列表**按 path 精确回滚**、磁盘上的半成品被清掉 ——
 *      绝不留下「磁盘上有、列表里没有」的孤儿文件（§6.26 的口径：要么都改、要么都不改）；
 *   3. 快照模式 / 无句柄：如实拒绝（toast 讲清原因），**不许**只往内存里塞条目假装成功；
 *   4. 移动到… 走「二进制复制 → 删源」，删源必须在目标写完之后；
 *      目标同名**先判存在**（create:true 会静默覆盖 = 数据丢失）；
 *   5. 移动后四处一起搬：item.path / currentPath + document.title /
 *      阅读现场（lastPath + scrollByPath）/ searchTextCache；
 *   6. 菜单按「一个布尔只表达一件事」渲染：没打开目录 → 新建/移动项不渲染；
 *      快照模式 → 渲染但置灰 + title 写明原因；分组之间永不出现孤立分隔线（§6.10）；
 *   7. 静态约束：index.html 有 ＋ 入口、renderTree 把 state.folders 传进 buildTree、
 *      拼接产物里菜单生成器只有一个定义。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const utilSrc = fs.readFileSync(path.join(ROOT, 'src', '10-core-util.js'), 'utf8');
const filesSrc = fs.readFileSync(path.join(ROOT, 'src', '24-core-files.js'), 'utf8');
const blockSrc = fs.readFileSync(path.join(ROOT, 'src', '31-core-block.js'), 'utf8');
const uiSrc = fs.readFileSync(path.join(ROOT, 'src', '60-ui-init.js'), 'utf8');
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

const EXPORTED = [
  // 路径小工具（新建 / 移动都靠这三个，别在别处手写切片）
  ['util', 'trimDirPath'], ['util', 'parentDirOf'], ['util', 'joinDirName'], ['util', 'isTrashPath'],
  // 磁盘写操作
  ['files', 'getDirectoryHandleByPath'], ['files', 'ensureWritePermission'],
  ['files', 'describeDiskReason'], ['files', 'createEntryOnDisk'],
  ['files', 'moveEntryOnDisk'], ['files', 'sortWorkspaceFiles'],
  ['files', 'listWorkspaceDirs'], ['files', 'createNewEntry'], ['files', 'moveFile'],
  ['files', 'migrateReadingStatePath'],
  // 校验 + 菜单（纯函数）
  ['block', 'validateEntryNameShape'], ['block', 'validateCreateName'],
  ['block', 'menuItemHtml'], ['block', 'joinMenuGroups'],
  ['block', 'buildFileMenuHtml'], ['block', 'buildFolderMenuHtml']
];

const SOURCES = { util: utilSrc, files: filesSrc, block: blockSrc };
const parts = EXPORTED.map(function (pair) {
  return sliceFunction(SOURCES[pair[0]], pair[1]);
}).join('\n');

// isTrashPath 依赖 TRASH_DIR（v1.1.42 回收站：.trash 不算工作区目录）
const trashConsts = "const TRASH_DIR = '.trash';\n";

const factory = new Function(
  'state', 'toast', 'document', 'saveExpandedFolders', 'renderTree', 'openFile',
  'saveReadingState', 'escapeHtml', 'isMarkdownFile', 'File', 'console',
  trashConsts + parts + '\n' +
  'return {' + EXPORTED.map(function (p) { return p[1] + ': ' + p[1]; }).join(', ') + '};'
);

// ---------- 虚拟磁盘：目录是 Map，文件是 { type:'file', bytes } ----------
function makeFs(opts) {
  const o = opts || {};
  return {
    root: { type: 'dir', children: new Map() },
    log: [],
    permission: o.permission || 'granted',       // queryPermission 的返回
    requestResult: o.requestResult || null,      // requestPermission 的返回（null = 同 permission）
    throwOnWrite: o.throwOnWrite || null         // 写入这个路径时抛错
  };
}

function joinPath(dir, name) {
  return dir ? dir + '/' + name : name;
}

function getNode(fs, dirPath) {
  let node = fs.root;
  const parts = String(dirPath || '').split('/').filter(Boolean);
  for (const part of parts) {
    const next = node.children.get(part);
    if (!next || next.type !== 'dir') return null;
    node = next;
  }
  return node;
}

function readBytes(fs, filePath) {
  const dir = filePath.indexOf('/') >= 0 ? filePath.slice(0, filePath.lastIndexOf('/')) : '';
  const name = filePath.slice(filePath.lastIndexOf('/') + 1);
  const node = getNode(fs, dir);
  if (!node) return null;
  const entry = node.children.get(name);
  if (!entry || entry.type !== 'file') return null;
  return entry.bytes;
}

function fileHandleFor(fs, parentNode, node, name, dirPath) {
  const full = joinPath(dirPath, name);
  return {
    kind: 'file',
    name: name,
    getFile: async function () {
      fs.log.push('read:' + full);
      return {
        name: name,
        size: node.bytes.length,
        arrayBuffer: async function () {
          return node.bytes.buffer.slice(node.bytes.byteOffset, node.bytes.byteOffset + node.bytes.byteLength);
        },
        text: async function () {
          return Buffer.from(node.bytes).toString('utf8');
        }
      };
    },
    createWritable: async function () {
      fs.log.push('create-writable:' + full);
      return {
        write: async function (data) {
          if (fs.throwOnWrite === full) throw new Error('quota exceeded');
          fs.log.push('write:' + full);
          if (typeof data === 'string') {
            node.bytes = new Uint8Array(Buffer.from(data, 'utf8'));
          } else {
            node.bytes = new Uint8Array(data);
          }
        },
        close: async function () {
          fs.log.push('close:' + full);
        }
      };
    }
  };
}

function dirHandleFor(fs, node, dirPath) {
  return {
    kind: 'directory',
    name: dirPath ? dirPath.slice(dirPath.lastIndexOf('/') + 1) : '',
    queryPermission: async function () {
      fs.log.push('query-permission');
      return fs.permission;
    },
    requestPermission: async function () {
      fs.log.push('request-permission');
      return fs.requestResult || fs.permission;
    },
    getDirectoryHandle: async function (name, options) {
      const create = !!(options && options.create);
      const existing = node.children.get(name);
      if (existing) {
        if (existing.type !== 'dir') {
          const err = new Error('TypeMismatchError');
          err.name = 'TypeMismatchError';
          throw err;
        }
        return dirHandleFor(fs, existing, joinPath(dirPath, name));
      }
      if (!create) {
        const err = new Error('NotFoundError');
        err.name = 'NotFoundError';
        throw err;
      }
      const created = { type: 'dir', children: new Map() };
      node.children.set(name, created);
      fs.log.push('create-dir:' + joinPath(dirPath, name));
      return dirHandleFor(fs, created, joinPath(dirPath, name));
    },
    getFileHandle: async function (name, options) {
      const create = !!(options && options.create);
      const existing = node.children.get(name);
      if (existing) {
        if (existing.type !== 'file') {
          const err = new Error('TypeMismatchError');
          err.name = 'TypeMismatchError';
          throw err;
        }
        // 已存在就别记 create-file：否则「目标同名」的断言看不出差异
        return fileHandleFor(fs, node, existing, name, dirPath);
      }
      if (!create) {
        const err = new Error('NotFoundError');
        err.name = 'NotFoundError';
        throw err;
      }
      const created = { type: 'file', bytes: new Uint8Array(0) };
      node.children.set(name, created);
      fs.log.push('create-file:' + joinPath(dirPath, name));
      return fileHandleFor(fs, node, created, name, dirPath);
    },
    removeEntry: async function (name) {
      fs.log.push('remove:' + joinPath(dirPath, name));
      node.children.delete(name);
    }
  };
}

// ---------- 环境桩 ----------
function makeEnv(opts) {
  const o = opts || {};
  const fsStub = o.fs || makeFs(o);
  const toasts = [];
  const openCalls = [];
  const state = {
    files: o.files || [],
    folders: o.folders || [],
    expandedFolders: o.expandedFolders || new Set(),
    currentPath: o.currentPath || null,
    dirHandle: o.noHandle ? null : dirHandleFor(fsStub, fsStub.root, ''),
    dirReadOnly: !!o.dirReadOnly,
    readingState: o.readingState || { lastPath: null, scrollByPath: {} },
    searchTextCache: o.searchTextCache || {}
  };
  const documentStub = { title: 'Markdown Viewer' };
  const counters = { expanded: 0, render: 0, saveReading: 0 };

  const api = factory(
    state,
    function (msg) { toasts.push(msg); },
    documentStub,
    function () { counters.expanded++; },
    function () { counters.render++; },
    async function (item, keepScroll) { openCalls.push({ path: item.path, keepScroll: !!keepScroll }); },
    function () { counters.saveReading++; },
    function (s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },
    function (name) { return /\.(md|markdown)$/i.test(String(name || '')); },
    function FileStub(parts, name, options) {
      this.name = name;
      this.type = (options && options.type) || '';
      this.size = 0;
      this._parts = parts;
    },
    { log: function () {}, warn: function () {}, error: function () {} }
  );
  api.state = state;
  api.fs = fsStub;
  api.toasts = toasts;
  api.openCalls = openCalls;
  api.counters = counters;
  api.document = documentStub;
  return api;
}

// 菜单里的按钮 id（按出现顺序）
function menuIds(html) {
  const out = [];
  const re = /id="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}
function sepCount(html) {
  return (html.match(/class="context-menu-sep"/g) || []).length;
}

console.log('=== v1.1.39 笔记库写操作自测' + (REVERSE ? '（反向验证）' : '') + ' ===\n');

// ============================================================
// A. 菜单渲染：能力布尔各管一件事
// ============================================================
console.log('A. 菜单渲染');
{
  // A1 没打开目录：新建 / 移动整组不渲染
  const r = makeEnv().buildFileMenuHtml({
    canCopyPath: true, canRename: true, canRemoveFromList: true,
    canCreate: false, canMove: false
  });
  eq(menuIds(r.html), ['ctx-copy-path', 'ctx-rename', 'ctx-remove'],
    'A1 没打开目录时：新建 / 移动项不渲染');
  ok(r.hasAny === true, 'A1b 其余项仍在，菜单照常弹出');

  // A2 快照模式：渲染但置灰 + title 写清原因（§6.4 同款：宁可置灰也别让功能消失）
  const denied = makeEnv().buildFileMenuHtml({
    canCopyPath: true, canRename: true, canRemoveFromList: true,
    canCreate: true, createDenied: true, canMove: true, moveDenied: true,
    deniedTitle: '快照模式只读：请用「打开文件夹」重新授权'
  });
  ok(/id="ctx-new-doc"[^>]* disabled/.test(denied.html), 'A2 快照模式：新建文档置灰');
  ok(/id="ctx-new-folder"[^>]* disabled/.test(denied.html), 'A2b 快照模式：新建文件夹置灰');
  ok(/id="ctx-move"[^>]* disabled/.test(denied.html), 'A2c 快照模式：移动到…置灰');
  ok(denied.html.indexOf('快照模式只读') >= 0, 'A2d 置灰项 title 写明原因');

  // A3 有句柄：分组顺序 + 分隔线数量（4 组 → 3 条）
  const full = makeEnv().buildFileMenuHtml({
    canCopyPath: true, canRename: true, canRemoveFromList: true,
    canCreate: true, canMove: true
  });
  eq(menuIds(full.html),
    ['ctx-new-doc', 'ctx-new-folder', 'ctx-copy-path', 'ctx-rename', 'ctx-move', 'ctx-remove'],
    'A3 分组顺序：新建 → 复制/重命名 → 移动到… → 从列表移除');
  eq(sepCount(full.html), 3, 'A3b 4 组之间正好 3 条分隔线');

  // A4 全关：html 为空且 hasAny=false（不是「留一堆分隔线」）
  const empty = makeEnv().buildFileMenuHtml({});
  eq(empty.html, '', 'A4 全关时 html 为空');
  ok(empty.hasAny === false, 'A4b 全关时 hasAny=false');

  // A5 仅置灰组：仍然是一条分隔线都没有（不许出现开头/结尾的孤立分隔线）
  const onlyDenied = makeEnv().buildFileMenuHtml({ canCreate: true, canMove: true, createDenied: true, moveDenied: true });
  eq(sepCount(onlyDenied.html), 1, 'A5 两组都置灰：组间 1 条分隔线，无孤立分隔线');

  // A6 目录菜单：只有「在这个目录下新建」
  const folderMenu = makeEnv().buildFolderMenuHtml({ canCreate: true });
  eq(menuIds(folderMenu.html), ['ctx-new-doc', 'ctx-new-folder'], 'A6 目录菜单只含新建两项');
  eq(sepCount(folderMenu.html), 0, 'A6b 目录菜单没有任何分隔线');
  const folderDenied = makeEnv().buildFolderMenuHtml({ canCreate: false });
  ok(folderDenied.hasAny === false && folderDenied.html === '', 'A6c 不能新建时目录菜单为空');
}

// ============================================================
// B. 名字校验
// ============================================================
console.log('\nB. validateCreateName');
{
  const api = makeEnv();
  eq(api.validateCreateName('   ', { dir: '', files: [] }).error, '文件名不能为空', 'B1 空名');
  eq(api.validateCreateName('a/b.md', { dir: '', files: [] }).error,
    '文件名不能包含路径分隔符（斜杠或反斜杠）', 'B2 含斜杠');
  eq(api.validateCreateName('a.md.', { dir: '', files: [] }).error,
    '文件名不能包含 < > : " | ? * 等字符，也不能以点或空格结尾', 'B3 结尾的点');

  const sub = api.validateCreateName(' memo.md ', { dir: 'notes/', files: [] });
  eq(sub.path, 'notes/memo.md', 'B4 目标目录走 joinDirName，且名字两端空白被裁掉');
  ok(sub.ok === true, 'B4b 合法名字返回 ok');

  eq(api.validateCreateName('a.md', { dir: '', files: [{ path: 'a.md' }] }).error,
    '该目录下已有同名的文件或文件夹', 'B5 撞同名文件');

  // 由文件路径隐含出来的目录也算撞名（否则树上会出现两个 notes 节点）
  eq(api.validateCreateName('notes', { dir: '', kind: 'folder', files: [{ path: 'notes/a.md' }] }).error,
    '该目录下已有同名的文件或文件夹', 'B6 撞「由文件路径隐含的目录」');

  eq(api.validateCreateName('archive', { dir: '', kind: 'folder', folders: ['archive'] }).error,
    '该目录下已有同名的文件或文件夹', 'B7 撞显式空目录');

  const inSub = api.validateCreateName('a.md', { dir: 'notes', files: [{ path: 'notes/a.md' }] });
  ok(inSub.ok === false, 'B8 子目录下的同名文件也算撞（不是只比根目录）');
}

// ============================================================
// C. 新建：先进列表、后写磁盘
// ============================================================
console.log('\nC. 新建文档 / 文件夹');
(async function () {
  // C1 新建文档成功
  {
    const api = makeEnv({ files: [{ path: 'a10.md', name: 'a10.md' }, { path: 'a2.md', name: 'a2.md' }] });
    const okRes = await api.createNewEntry('', 'a1.md', 'file');
    const bytes = readBytes(api.fs, 'a1.md');
    ok(okRes === true, 'C1 新建文档返回 true');
    ok(bytes instanceof Uint8Array, 'C1b 磁盘上真的落了文件（不是只加列表）');
    eq(bytes ? bytes.length : -1, 0, 'C1c 新文档是 0 字节空文件');
    eq(api.state.files.map(function (f) { return f.path; }), ['a1.md', 'a2.md', 'a10.md'],
      'C1d 进索引并按 numeric 排序（a2 在 a10 之前）');
    eq(api.openCalls.length, 1, 'C1e 新文档立即打开');
    eq(api.toasts[api.toasts.length - 1], '已新建文档：a1.md', 'C1f 成功提示');
  }

  // C2 在子目录里新建：目标目录必须展开，否则「新建成功但树上什么都没变」
  {
    const fsStub = makeFs();
    getNode(fsStub, '').children.set('notes', { type: 'dir', children: new Map() });
    const api = makeEnv({ fs: fsStub });
    await api.createNewEntry('notes', 'memo.md', 'file');
    ok(readBytes(api.fs, 'notes/memo.md') !== null, 'C2 子目录里新建落在 notes/ 下');
    ok(api.state.expandedFolders.has('notes'), 'C2b 目标目录被展开');
  }

  // C3 新建文件夹
  {
    const api = makeEnv();
    const okRes = await api.createNewEntry('', 'archive', 'folder');
    ok(okRes === true, 'C3 新建文件夹返回 true');
    eq(api.state.folders, ['archive'], 'C3b 进 state.folders（buildTree 靠它画空目录）');
    ok(getNode(api.fs, 'archive') !== null, 'C3c 磁盘上真的建了目录');
    ok(api.state.expandedFolders.has('archive'), 'C3d 新文件夹自身被展开');
    ok(api.counters.render > 0, 'C3e 建完重绘文件树');
  }

  // C4 写入中途抛错：列表与磁盘都不许留残留
  {
    const api = makeEnv({ files: [{ path: 'a.md', name: 'a.md' }], throwOnWrite: 'b.md' });
    const okRes = await api.createNewEntry('', 'b.md', 'file');
    ok(okRes === false, 'C4 写盘失败时返回 false');
    eq(api.state.files.map(function (f) { return f.path; }), ['a.md'], 'C4b 列表按 path 精确回滚');
    ok(readBytes(api.fs, 'b.md') === null, 'C4c 半成品从磁盘上清掉了（不留孤儿文件）');
    ok(api.toasts[api.toasts.length - 1].indexOf('新建失败：') === 0, 'C4d 如实提示失败');
    ok(api.toasts[api.toasts.length - 1].indexOf('quota exceeded') > 0, 'C4e 带上磁盘错误原因');
  }

  // C5 快照模式 / 没有句柄：拒绝，且一个字节都不碰
  {
    const readOnly = makeEnv({ dirReadOnly: true });
    const r1 = await readOnly.createNewEntry('', 'x.md', 'file');
    ok(r1 === false, 'C5 快照模式拒绝新建');
    eq(readOnly.state.files, [], 'C5b 快照模式不往列表里塞条目');
    ok(readOnly.toasts[readOnly.toasts.length - 1].indexOf('快照模式无法新建') === 0, 'C5c 提示讲清原因（并引导重新授权）');
    eq(readOnly.fs.log.filter(function (l) { return l.indexOf('create') === 0; }), [],
      'C5d 快照模式下没有发出任何写盘调用');

    const noHandle = makeEnv({ noHandle: true });
    const r2 = await noHandle.createNewEntry('', 'x.md', 'file');
    ok(r2 === false, 'C5e 没有句柄时拒绝新建');
  }

  // C6 目标目录在磁盘上不存在
  {
    const api = makeEnv();
    const okRes = await api.createNewEntry('ghost', 'x.md', 'file');
    ok(okRes === false, 'C6 目录不存在时失败');
    eq(api.state.files, [], 'C6b 列表已回滚');
    ok(api.toasts[api.toasts.length - 1].indexOf('目录在磁盘上不存在') > 0, 'C6c 原因是「目录不存在」');
  }

  // C7 重名：根本不发写盘调用
  {
    const api = makeEnv({ files: [{ path: 'a.md', name: 'a.md' }] });
    const okRes = await api.createNewEntry('', 'a.md', 'file');
    ok(okRes === false, 'C7 重名被拒');
    eq(api.toasts[api.toasts.length - 1], '该目录下已有同名的文件或文件夹', 'C7b 重名文案');
    eq(api.fs.log, [], 'C7c 重名连权限查询都不该发生');
  }

  // ============================================================
  // D. 移动到…
  // ============================================================
  console.log('\nD. 移动到…');
  const BINARY = new Uint8Array([0xff, 0xfe, 0x00, 0x41, 0x80]);

  function seedMoveEnv(targetBytes) {
    const fsStub = makeFs();
    const root = getNode(fsStub, '');
    root.children.set('a.md', { type: 'file', bytes: BINARY });
    const sub = { type: 'dir', children: new Map() };
    if (targetBytes) sub.children.set('a.md', { type: 'file', bytes: targetBytes });
    root.children.set('sub', sub);
    return fsStub;
  }

  // D1 成功：二进制逐字节搬过去，删源在写完之后
  {
    const fsStub = seedMoveEnv(null);
    const api = makeEnv({
      fs: fsStub,
      files: [{ path: 'a.md', name: 'a.md', file: {} }],
      currentPath: 'a.md',
      readingState: { lastPath: 'a.md', scrollByPath: { 'a.md': 240, 'other.md': 10 } },
      searchTextCache: { 'a.md': '# hi' }
    });
    const okRes = await api.moveFile('a.md', 'sub');
    ok(okRes === true, 'D1 返回 true');
    eq(Array.from(readBytes(fsStub, 'sub/a.md') || []), Array.from(BINARY),
      'D1b 目标字节与原文件完全一致（arrayBuffer，不是 text）');
    ok(readBytes(fsStub, 'a.md') === null, 'D1c 源文件已删除');
    const writeIdx = fsStub.log.indexOf('write:sub/a.md');
    const removeIdx = fsStub.log.indexOf('remove:a.md');
    ok(writeIdx > 0 && removeIdx > writeIdx, 'D1d 删源在目标写完之后（顺序：write → remove）');
    eq(api.state.files.map(function (f) { return f.path; }), ['sub/a.md'], 'D1e 列表路径已更新');
    eq(api.state.currentPath, 'sub/a.md', 'D1f currentPath 同步');
    eq(api.document.title, 'a.md - Markdown Viewer', 'D1g document.title 同步');
    eq(api.state.readingState.lastPath, 'sub/a.md', 'D1h 阅读现场 lastPath 迁移');
    eq(api.state.readingState.scrollByPath, { 'other.md': 10, 'sub/a.md': 240 },
      'D1i scrollByPath 键迁移且重新插到末尾（保持最近读过顺序）');
    eq(api.state.searchTextCache, { 'sub/a.md': '# hi' }, 'D1j searchTextCache 键迁移');
    eq(api.openCalls, [{ path: 'sub/a.md', keepScroll: true }], 'D1k 当前文档按新路径重开且保留滚动');
    ok(api.state.expandedFolders.has('sub'), 'D1l 目标目录被展开');
  }

  // D2 非当前文档：不动 currentPath / 不重开
  {
    const fsStub = seedMoveEnv(null);
    const api = makeEnv({ fs: fsStub, files: [{ path: 'a.md', name: 'a.md' }], currentPath: 'other.md' });
    await api.moveFile('a.md', 'sub');
    eq(api.state.currentPath, 'other.md', 'D2 不是当前文档时 currentPath 不变');
    eq(api.openCalls, [], 'D2b 不重开文档');
    eq(api.state.readingState.lastPath, null, 'D2c 阅读现场没被误改');
  }

  // D3 目标同名（已索引）：列表层就挡住
  {
    const fsStub = seedMoveEnv(new Uint8Array([1, 2, 3]));
    const api = makeEnv({
      fs: fsStub,
      files: [{ path: 'a.md', name: 'a.md' }, { path: 'sub/a.md', name: 'a.md' }]
    });
    const okRes = await api.moveFile('a.md', 'sub');
    ok(okRes === false, 'D3 列表里有同名时拒绝');
    eq(api.toasts[api.toasts.length - 1], '目标目录下已有同名文件', 'D3b 提示同名');
    eq(api.fs.log, [], 'D3c 拒绝时没有发出任何磁盘调用');
  }

  // D4 目标同名（磁盘上有、列表里没有）：绝不覆盖
  {
    const target = new Uint8Array([9, 9, 9]);
    const fsStub = seedMoveEnv(target);
    const api = makeEnv({ fs: fsStub, files: [{ path: 'a.md', name: 'a.md' }] });
    const okRes = await api.moveFile('a.md', 'sub');
    ok(okRes === false, 'D4 磁盘上同名文件挡住移动');
    eq(Array.from(readBytes(fsStub, 'sub/a.md')), Array.from(target),
      'D4b 目标文件内容没被覆盖（create:true 静默覆盖 = 数据丢失）');
    ok(readBytes(fsStub, 'a.md') !== null, 'D4c 源文件仍在');
    ok(api.toasts[api.toasts.length - 1].indexOf('目标目录下已有同名文件') > 0, 'D4d 原因是同名');
  }

  // D5 权限被拒：列表不动、磁盘不动
  {
    const fsStub = seedMoveEnv(null);
    fsStub.permission = 'denied';
    const api = makeEnv({ fs: fsStub, files: [{ path: 'a.md', name: 'a.md' }], currentPath: 'a.md' });
    const okRes = await api.moveFile('a.md', 'sub');
    ok(okRes === false, 'D5 权限被拒时移动失败');
    eq(api.state.files.map(function (f) { return f.path; }), ['a.md'], 'D5b 列表路径不变');
    eq(api.state.currentPath, 'a.md', 'D5c currentPath 不变');
    ok(readBytes(fsStub, 'a.md') !== null, 'D5d 源文件仍在');
    ok(api.toasts[api.toasts.length - 1].indexOf('目录写入权限未授予') > 0, 'D5e 原因是权限');
  }

  // D6 快照模式
  {
    const fsStub = seedMoveEnv(null);
    const api = makeEnv({ fs: fsStub, files: [{ path: 'a.md', name: 'a.md' }], dirReadOnly: true });
    const okRes = await api.moveFile('a.md', 'sub');
    ok(okRes === false, 'D6 快照模式拒绝移动');
    ok(api.toasts[api.toasts.length - 1].indexOf('快照模式无法移动') === 0, 'D6b 提示快照模式原因');
    eq(api.fs.log, [], 'D6c 快照模式没有发出磁盘调用');
  }

  // D7 同目录 / 目标目录不存在
  {
    const fsStub = seedMoveEnv(null);
    const api = makeEnv({ fs: fsStub, files: [{ path: 'a.md', name: 'a.md' }] });
    ok((await api.moveFile('a.md', '')) === false, 'D7 移到原目录被拒');
    eq(api.toasts[api.toasts.length - 1], '已经在该目录下', 'D7b 文案');
    ok((await api.moveFile('a.md', 'nope')) === false, 'D7c 目标目录不存在时失败');
    ok(api.toasts[api.toasts.length - 1].indexOf('目标目录不可用') > 0, 'D7d 原因');
    ok(readBytes(fsStub, 'a.md') !== null, 'D7e 源文件仍在');
  }

  // D8 移动途中断言顺序：目标同名判定要在写之前（exists 检查）
  {
    const fsStub = seedMoveEnv(new Uint8Array([1]));
    const api = makeEnv({ fs: fsStub, files: [{ path: 'a.md', name: 'a.md' }] });
    await api.moveFile('a.md', 'sub');
    ok(fsStub.log.indexOf('write:sub/a.md') < 0, 'D8 目标同名时一个字节都没写');
    ok(fsStub.log.indexOf('remove:a.md') < 0, 'D8b 源文件没被删');
  }

  // ============================================================
  // E. 目标目录候选
  // ============================================================
  console.log('\nE. listWorkspaceDirs');
  {
    const api = makeEnv({
      files: [{ path: 'notes/a.md' }, { path: 'b.md' }, { path: 'notes/deep/c.md' }],
      folders: ['archive', 'notes/', '']
    });
    eq(api.listWorkspaceDirs(), ['archive', 'notes', 'notes/deep'],
      'E1 所有文件的父目录 ∪ 空目录，去重、去根、按中文数字序');
  }

  // ============================================================
  // F. 静态约束
  // ============================================================
  console.log('\nF. 静态约束');
  {
    ok(htmlSrc.indexOf('id="btn-new-entry"') >= 0, 'F1 index.html 有 ＋ 新建入口');
    ok(bundled.indexOf('buildTree(filtered, extraFolders)') >= 0,
      'F2 renderTree 把空目录一并传给 buildTree');
    ok(bundled.indexOf('state.folders') >= 0, 'F3 拼接产物里带上了 state.folders');
    eq((bundled.match(/^  function buildFileMenuHtml\(/gm) || []).length, 1,
      'F4 菜单生成器只有一个定义（两份必然有一份先走偏）');
    eq((bundled.match(/^  async function moveEntryOnDisk\(/gm) || []).length, 1,
      'F5 moveEntryOnDisk 只有一个定义');
    // moveEntryOnDisk 的实现必须是「读 → 建 → 写 → 删源」；
    // 一旦有人改回 FileSystemFileHandle.move()，普通目录句柄会恒失败（§6.26 踩过）
    ok(!/\.move\s*\(/.test(sliceFunction(filesSrc, 'moveEntryOnDisk')),
      'F6 moveEntryOnDisk 没有退回 FileSystemFileHandle.move()');
    ok(/arrayBuffer\(\)/.test(sliceFunction(filesSrc, 'moveEntryOnDisk')),
      'F6b 移动按二进制读（text() 会改坏 GBK / BOM / 二进制）');

    // 菜单条目 id 必须与点击分发对得上：菜单由 buildFileMenuHtml 生成、点击在
    // bindSidebarMenuEvents 里按 id 分发，两处写死同一批字符串 —— 改一处忘另一处就是「点了没反应」
    const handlerSrc = sliceFunction(uiSrc, 'bindSidebarMenuEvents');
    ['ctx-new-doc', 'ctx-new-folder', 'ctx-move', 'ctx-copy-path', 'ctx-rename', 'ctx-remove']
      .forEach(function (id) {
        ok(handlerSrc.indexOf("'" + id + "'") >= 0, 'F7 点击分发里有 ' + id + ' 分支');
      });
    ok(handlerSrc.indexOf('showCreateDialog') >= 0, 'F8 ＋ / 新建菜单接到 showCreateDialog');
    ok(handlerSrc.indexOf('showMoveDialog') >= 0, 'F8b 移动到…接到 showMoveDialog');
    ok(handlerSrc.indexOf('btn-new-entry') >= 0, 'F8c 标题栏 ＋ 入口有绑定');
    // 「＋」与树空白处右键都传 kind:'root'，新建目录取 target.path；
    // 忘记按 kind 分支就会把文件路径当目录用（新建落在文件里）
    ok(handlerSrc.indexOf("target.kind === 'file' ? parentDirOf") >= 0,
      'F9 新建目录按目标类型推导（文件 → 其所在目录）');
  }

  console.log('\n' + (failures ? '✗ 失败 ' + failures + ' / ' + checks + ' 项' : '✓ 全部通过（' + checks + ' 项）'));
  process.exit(failures ? 1 : 0);
})();
