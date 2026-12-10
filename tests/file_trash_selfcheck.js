#!/usr/bin/env node
/* ============================================================
 * v1.1.42 自测：删除文件走 .trash/ 回收站（不真删）
 *
 * 运行：node tests/file_trash_selfcheck.js        退出码 0 = 通过
 * 反向验证：REVERSE=1 时应当失败（不会失败的检查等于没有检查）
 *
 * 验的是这一版要解决的问题本身：
 *   1. 「删除」= 把文件**移动**到工作区根 `.trash/<时间戳>-<原名>`，原路径消失、
 *      回收站里出现同名同内容（按**字节**比较，不是字符串比较）；
 *   2. `.trash/` 与其中的内容永远不进文件树 / 全文搜索 / 目录候选 / 浏览器缓存快照；
 *   3. 还原：放回**原目录**；原目录没了落根目录（并在 toast 里讲明）；同名冲突用 `a (2).md`；
 *      索引 index.json 丢了也能从文件名兜底还原到根目录；
 *   4. 删的正是当前文档：回欢迎页（resetToWelcome）+ 点名 toast + 清 lastPath / scrollByPath；
 *   5. 清空回收站必须**两次确认**（第一步只把按钮改成「⚠ 确认清空」，第二步才真删），
 *      不用 window.confirm；切走页签 / 4 秒超时都会复位确认态；
 *   6. 快照模式（dirReadOnly / 无句柄）：删除 / 还原 / 清空**如实拒绝**（toast 讲清原因），
 *      **不许**只改内存列表假装成功；菜单里删除项置灰 + title 写明原因（§6.4 / §6.11）；
 *   7. 静态约束：侧栏第三个页签存在、三块 panel 的显隐都由 setSidebarTab 一处切换、
 *      删除点击分发走 moveToTrash、删除与「从列表移除」是两个独立布尔（§6.10）。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const utilSrc = fs.readFileSync(path.join(ROOT, 'src', '10-core-util.js'), 'utf8');
const filesSrc = fs.readFileSync(path.join(ROOT, 'src', '24-core-files.js'), 'utf8');
const blockSrc = fs.readFileSync(path.join(ROOT, 'src', '31-core-block.js'), 'utf8');
const uiSrc = fs.readFileSync(path.join(ROOT, 'src', '60-ui-init.js'), 'utf8');
const dirSrc = fs.readFileSync(path.join(ROOT, 'src', '40-ui-dir.js'), 'utf8');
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

// 切出顶层 const/let/var 声明（可以是多行对象字面量，按花括号配平 + 行尾分号收口）
function sliceDecl(src, name) {
  const re = new RegExp('^  (?:const|let|var) ' + name + '\\s*=', 'm');
  const m = re.exec(src);
  if (!m) throw new Error('找不到声明 ' + name);
  let i = m.index;
  let depth = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') depth--;
    else if (ch === '\n' && depth === 0) {
      const line = src.slice(m.index, i);
      if (/;\s*$/.test(line)) break;
    }
    i++;
  }
  return src.slice(m.index, i + 1);
}

// ---------- 被测函数的依赖清单 ----------
const UTIL_FUNCS = [
  'baseName', 'trimDirPath', 'parentDirOf', 'joinDirName',
  'isMarkdownFile', 'isCodeFile', 'isSupportedFile', 'readFileText',
  'isTrashPath', 'trashPathOf', 'pad2', 'trashTimestamp', 'buildTrashName',
  'parseTrashName', 'trashMetaFromName', 'parseTrashIndexText', 'buildRestoreName'
];
const FILES_FUNCS = [
  'getDirectoryHandleByPath', 'ensureWritePermission', 'describeDiskReason', 'moveEntryOnDisk',
  'sortWorkspaceFiles', 'ensureTrashDirHandle', 'readTrashIndex', 'writeTrashIndex',
  'listTrashEntries', 'makeUniqueTrashName', 'refreshTrashEntries', 'formatTrashSize',
  'renderTrashPanel', 'moveToTrash', 'restoreFromTrash', 'emptyTrash'
];
const BLOCK_FUNCS = ['menuItemHtml', 'joinMenuGroups', 'buildFileMenuHtml'];

const parts = [];
parts.push(sliceDecl(utilSrc, 'EXT_LANG_MAP'));
parts.push(sliceDecl(utilSrc, 'FILENAME_LANG_MAP'));
parts.push(sliceDecl(utilSrc, 'TRASH_DIR'));
parts.push(sliceDecl(utilSrc, 'TRASH_INDEX_NAME'));
UTIL_FUNCS.forEach(function (n) { parts.push(sliceFunction(utilSrc, n)); });
FILES_FUNCS.forEach(function (n) { parts.push(sliceFunction(filesSrc, n)); });
BLOCK_FUNCS.forEach(function (n) { parts.push(sliceFunction(blockSrc, n)); });

const factory = new Function(
  'state', 'toast', 'document', 'escapeHtml', 'FileReader',
  'saveExpandedFolders', 'renderTree', 'resetToWelcome', 'saveReadingState',
  'isPageEditorOpen', 'closePageEditorNow',
  'console', 'URL', parts.join('\n') + '\n' +
  'return {' + UTIL_FUNCS.concat(FILES_FUNCS, BLOCK_FUNCS).map(function (n) {
    return n + ': ' + n;
  }).join(', ') + ', TRASH_DIR: TRASH_DIR, TRASH_INDEX_NAME: TRASH_INDEX_NAME};'
);

// ---------- 虚拟磁盘：目录是 Map，文件是 { type:'file', bytes } ----------
function makeFs(opts) {
  const o = opts || {};
  return {
    root: { type: 'dir', children: new Map() },
    log: [],
    permission: o.permission || 'granted'
  };
}
function joinPath(dir, name) { return dir ? dir + '/' + name : name; }
function getNode(fs, dirPath) {
  let node = fs.root;
  const segs = String(dirPath || '').split('/').filter(Boolean);
  for (const s of segs) {
    const next = node.children.get(s);
    if (!next || next.type !== 'dir') return null;
    node = next;
  }
  return node;
}
function readBytes(fs, filePath) {
  const i = filePath.lastIndexOf('/');
  const dir = i >= 0 ? filePath.slice(0, i) : '';
  const name = i >= 0 ? filePath.slice(i + 1) : filePath;
  const node = getNode(fs, dir);
  if (!node) return null;
  const entry = node.children.get(name);
  return entry && entry.type === 'file' ? entry.bytes : null;
}
function writeBytes(fs, filePath, bytes) {
  const i = filePath.lastIndexOf('/');
  const dir = i >= 0 ? filePath.slice(0, i) : '';
  const name = i >= 0 ? filePath.slice(i + 1) : filePath;
  let node = getNode(fs, dir);
  if (!node) throw new Error('no dir ' + dir);
  node.children.set(name, { type: 'file', bytes: new Uint8Array(bytes) });
}
function fileHandleFor(fs, node, name, dirPath) {
  const full = joinPath(dirPath, name);
  const entry = node.children.get(name);
  return {
    kind: 'file',
    name: name,
    getFile: async function () {
      fs.log.push('read:' + full);
      const bytes = entry.bytes;
      return {
        name: name,
        size: bytes.length,
        lastModified: 1700000000000,
        arrayBuffer: async function () {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
        text: async function () { return Buffer.from(bytes).toString('utf8'); }
      };
    },
    createWritable: async function () {
      fs.log.push('create-writable:' + full);
      return {
        write: async function (data) {
          fs.log.push('write:' + full);
          if (typeof data === 'string') node.children.get(name).bytes = new Uint8Array(Buffer.from(data, 'utf8'));
          else node.children.get(name).bytes = new Uint8Array(data);
        },
        close: async function () { fs.log.push('close:' + full); }
      };
    }
  };
}
function dirHandleFor(fs, node, dirPath) {
  return {
    kind: 'directory',
    name: dirPath ? dirPath.slice(dirPath.lastIndexOf('/') + 1) : '',
    queryPermission: async function () { fs.log.push('query-permission'); return fs.permission; },
    requestPermission: async function () {
      fs.log.push('request-permission');
      return fs.permission === 'granted' ? 'granted' : 'denied';
    },
    entries: function () {
      // 真实 FileSystemDirectoryHandle.entries() 是异步迭代器 —— 桩必须同形，
      // 否则被测代码改用 for await 时自测会假绿。
      const list = Array.from(node.children.entries());
      let i = 0;
      return {
        next: async function () {
          if (i >= list.length) return { done: true, value: undefined };
          const pair = list[i++];
          const child = pair[1];
          const childPath = joinPath(dirPath, pair[0]);
          return {
            done: false,
            value: [pair[0], child.type === 'dir' ? dirHandleFor(fs, child, childPath)
              : fileHandleFor(fs, node, pair[0], dirPath)]
          };
        }
      };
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
        return fileHandleFor(fs, node, name, dirPath);
      }
      if (!create) {
        const err = new Error('NotFoundError');
        err.name = 'NotFoundError';
        throw err;
      }
      node.children.set(name, { type: 'file', bytes: new Uint8Array(0) });
      fs.log.push('create-file:' + joinPath(dirPath, name));
      return fileHandleFor(fs, node, name, dirPath);
    },
    removeEntry: async function (name, options) {
      fs.log.push('remove:' + joinPath(dirPath, name));
      const entry = node.children.get(name);
      // recursive:true 才能删目录（原型上没有该方法时必须如实抛错，见 §6.26）
      if (entry && entry.type === 'dir' && !(options && options.recursive)) {
        const err = new Error('InvalidModificationError');
        err.name = 'InvalidModificationError';
        throw err;
      }
      node.children.delete(name);
    }
  };
}

// ---------- DOM / 环境桩 ----------
function makeEl(initial) {
  const listeners = [];
  const classes = new Set();
  return {
    disabled: !!(initial && initial.disabled),
    textContent: (initial && initial.textContent) || '',
    hidden: false,
    innerHTML: '',
    listeners: listeners,
    classList: {
      add: function (c) { classes.add(c); },
      remove: function (c) { classes.delete(c); },
      contains: function (c) { return classes.has(c); }
    },
    addEventListener: function (type, cb) { listeners.push({ type: type, cb: cb }); },
    click: function () { listeners.forEach(function (l) { if (l.type === 'click') l.cb({ target: this }); }, this); }
  };
}

function makeEnv(opts) {
  const o = opts || {};
  const editorState = { open: !!o.pageEditorOpen, closeCalls: 0 };
  const fsStub = o.fs || makeFs(o);
  const toasts = [];
  const welcomeCalls = [];
  const renderCalls = [];
  const saveReadingCalls = [];
  const els = {
    'trash-tree': makeEl(),
    'file-count': makeEl(),
    'btn-empty-trash': makeEl({ disabled: true }),
    'file-tree': makeEl()
  };
  const state = {
    files: o.files || [],
    folders: o.folders || [],
    expandedFolders: o.expandedFolders || new Set(),
    currentPath: o.currentPath || null,
    dirHandle: o.noHandle ? null : dirHandleFor(fsStub, fsStub.root, ''),
    dirReadOnly: !!o.dirReadOnly,
    readingState: o.readingState || { lastPath: null, scrollByPath: {} },
    searchTextCache: o.searchTextCache || {},
    trashEntries: [],
    trashView: !!o.trashView
  };
  const documentStub = {
    title: 'Markdown Viewer',
    getElementById: function (id) { return els[id] || null; }
  };
  function FileReaderStub() {}
  FileReaderStub.prototype.readAsText = function (file) {
    const self = this;
    setTimeout(function () {
      Promise.resolve(typeof file.text === 'function' ? file.text() : '')
        .then(function (t) { self.result = t; if (self.onload) self.onload(); });
    }, 0);
  };

  const api = factory(
    state,
    function (msg) { toasts.push(msg); },
    documentStub,
    function (s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    },
    FileReaderStub,
    function () {},
    function () { renderCalls.push(Date.now()); },
    function () { welcomeCalls.push(true); },
    function () { saveReadingCalls.push(true); },
    function () { return !!editorState.open; },
    function () { editorState.open = false; editorState.closeCalls++; },
    { log: function () {}, warn: function () {}, error: function () {} },
    { createObjectURL: function () { return 'blob:x'; }, revokeObjectURL: function () {} }
  );
  api.state = state;
  api.fs = fsStub;
  api.toasts = toasts;
  api.els = els;
  api.welcomeCalls = welcomeCalls;
  api.renderCalls = renderCalls;
  api.saveReadingCalls = saveReadingCalls;
  api.editorState = editorState;

  // restoreFromTrash 里会 push 文件项并要求读 file：给一个 file 桩
  api.makeFile = function (name, bytes) {
    return {
      name: name,
      size: bytes.length,
      text: async function () { return Buffer.from(bytes).toString('utf8'); }
    };
  };
  return api;
}

// 把某个文件放进虚拟磁盘并挂进 state.files（初始布局用）
function seedFile(env, filePath, content) {
  const i = filePath.lastIndexOf('/');
  const dir = i >= 0 ? filePath.slice(0, i) : '';
  const name = i >= 0 ? filePath.slice(i + 1) : filePath;
  if (dir) {
    // 逐级建目录
    let node = env.fs.root;
    String(dir).split('/').filter(Boolean).forEach(function (seg) {
      if (!node.children.has(seg)) node.children.set(seg, { type: 'dir', children: new Map() });
      node = node.children.get(seg);
    });
  }
  writeBytes(env.fs, filePath, Buffer.from(content, 'utf8'));
  env.state.files.push({
    path: filePath,
    name: name,
    file: env.makeFile(name, Buffer.from(content, 'utf8'))
  });
}

function menuIds(html) {
  const out = [];
  const re = /id="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

(async function () {
  console.log('=== v1.1.42 回收站自测' + (REVERSE ? '（反向验证）' : '') + ' ===\n');

  // ============================================================
  // A. 路径规则（纯函数）
  // ============================================================
  console.log('A. isTrashPath / 文件名规则');
  {
    const api = makeEnv();
    ok(api.isTrashPath('.trash/a.md'), 'A1 根级 .trash 命中');
    ok(api.isTrashPath('notes/.trash/a.md'), 'A2 任意层级的 .trash 都命中（兼容模式 webkitRelativePath）');
    ok(api.isTrashPath('.trash\\a.md'), 'A3 反斜杠分隔也命中');
    ok(api.isTrashPath('笔记\\.trash\\a.md'), 'A4 反斜杠 + 中文前缀');
    ok(!api.isTrashPath('a.md'), 'A5 普通文件不命中');
    ok(!api.isTrashPath('.trashcan/a.md'), 'A6 只是名字像 .trash 的目录不算（必须整级等于 .trash）');
    ok(!api.isTrashPath(''), 'A7 空路径不命中');
    eq(api.buildTrashName('a.md', '20260101-120000', 1), '20260101-120000-a.md', 'A8 回收站名 = 时间戳-原名');
    eq(api.buildTrashName('a.md', '20260101-120000', 2), '20260101-120000-2-a.md',
      'A8b 同名冲突序号插在时间戳之后（保证原名仍可解析）');
    eq(api.parseTrashName('20260101-120000-2-a.md'),
      { stamp: '20260101-120000', seq: 2, originalName: 'a.md' }, 'A9 能解析回原名');
    eq(api.parseTrashName('not-a-trash-name.md'), null, 'A9b 不合格式返回 null');
    eq(api.trashMetaFromName('20260101-120000-a.md').originalPath, 'a.md',
      'A10 index 丢失时从文件名兜底（还原到根目录）');
    eq(api.buildRestoreName('a.md', 1), 'a.md', 'A11 无冲突用原名');
    eq(api.buildRestoreName('a.md', 2), 'a (2).md', 'A11b 冲突序号插在扩展名前');
    eq(api.buildRestoreName('noext', 3), 'noext (3)', 'A11c 无扩展名加在末尾');
    eq(api.parseTrashIndexText('{"version":1,"entries":{"x":{"originalPath":"a.md"}}}').x.originalPath,
      'a.md', 'A12 索引能解析');
    eq(api.parseTrashIndexText('坏 JSON'), {}, 'A12b 坏索引回空表（不抛错）');
  }

  // ============================================================
  // B. 删除 = 移动到 .trash（字节一致）
  // ============================================================
  console.log('\nB. moveToTrash');
  {
    const env = makeEnv();
    // 用「非 UTF-8 友好」的字节序列：任何 text() 往返都会改坏 → 二进制比较才有意义
    const rawBytes = Buffer.from([0x61, 0x0d, 0x0a, 0xff, 0x00, 0x42, 0xed, 0xa0, 0x80]);
    const i = 'notes/b.md'.lastIndexOf('/');
    let node = env.fs.root;
    if (!node.children.has('notes')) node.children.set('notes', { type: 'dir', children: new Map() });
    node = node.children.get('notes');
    node.children.set('b.md', { type: 'file', bytes: new Uint8Array(rawBytes) });
    env.state.files.push({ path: 'notes/b.md', name: 'b.md', file: env.makeFile('b.md', rawBytes) });

    const done = await env.moveToTrash('notes/b.md');
    ok(done === true, 'B1 删除成功返回 true');
    ok(readBytes(env.fs, 'notes/b.md') === null, 'B2 原路径的文件真的从磁盘消失');
    const trashDir = getNode(env.fs, '.trash');
    ok(trashDir && trashDir.type === 'dir', 'B3 .trash 目录被创建');
    const names = trashDir ? Array.from(trashDir.children.keys()) : [];
    const fileNames = names.filter(function (n) { return n !== 'index.json'; });
    eq(fileNames.length, 1, 'B3b 回收站里正好 1 个文件');
    ok(/^\d{8}-\d{6}-b\.md$/.test(fileNames[0]), 'B3c 文件名 = <时间戳>-<原名>：' + fileNames[0]);
    const after = readBytes(env.fs, '.trash/' + fileNames[0]);
    eq(after && Array.from(after), Array.from(new Uint8Array(rawBytes)),
      'B4 回收站里的内容与原文件**逐字节一致**（测试里刻意含 0xFF / 0x00 / 代理字节）');
    ok(trashDir.children.has('index.json'), 'B5 写了 index.json（记录原始路径）');
    const indexText = Buffer.from(trashDir.children.get('index.json').bytes).toString('utf8');
    ok(indexText.indexOf('notes/b.md') >= 0, 'B5b 索引里记下了原路径');
    eq(env.state.files.length, 0, 'B6 文档列表里已移除');
    ok(env.toasts.join('|').indexOf('回收站') >= 0, 'B7 toast 告知去了回收站');
    ok(env.state.trashEntries.length === 1, 'B8 state.trashEntries 已刷新', JSON.stringify({entries: env.state.trashEntries, toasts: env.toasts, log: env.fs.log}));
    ok(env.state.readingState.lastPath === null, 'B9 lastPath 未被写成已删路径');

    // 同一秒删同名文件：不能互相覆盖
    const env2 = makeEnv();
    seedFile(env2, 'a.md', 'one');
    seedFile(env2, 'sub/a.md', 'two');
    await env2.moveToTrash('a.md');
    await env2.moveToTrash('sub/a.md');
    const t2 = getNode(env2.fs, '.trash');
    const n2 = Array.from(t2.children.keys()).filter(function (n) { return n !== 'index.json'; });
    eq(n2.length, 2, 'B10 两个同名文件在回收站里各占一条（不互相覆盖）');
    const contents = n2.map(function (n) { return Buffer.from(readBytes(env2.fs, '.trash/' + n) || []).toString('utf8'); }).sort();
    eq(contents, ['one', 'two'], 'B10b 两份内容都在（later 的没把 earlier 覆盖）；实际 ' + n2.join(','));
  }

  // ============================================================
  // C. 还原
  // ============================================================
  console.log('\nC. restoreFromTrash');
  {
    const env = makeEnv();
    seedFile(env, 'notes/deep/c.md', 'C-CONTENT');
    await env.moveToTrash('notes/deep/c.md');
    const t = getNode(env.fs, '.trash');
    const trashName = Array.from(t.children.keys()).filter(function (n) { return n !== 'index.json'; })[0];

    const done = await env.restoreFromTrash(trashName);
    ok(done === true, 'C1 还原成功');
    ok(readBytes(env.fs, 'notes/deep/c.md') !== null, 'C2 回到**原目录**');
    eq(Buffer.from(readBytes(env.fs, 'notes/deep/c.md')).toString('utf8'), 'C-CONTENT', 'C2b 内容不变');
    ok(getNode(env.fs, '.trash').children.has('index.json'), 'C3 索引文件保留（只是摘掉这一条）');
    const idxText = Buffer.from(getNode(env.fs, '.trash').children.get('index.json').bytes).toString('utf8');
    ok(idxText.indexOf(trashName) < 0, 'C3b 索引里已删除该条');
    const listed = env.state.files.filter(function (f) { return f.path === 'notes/deep/c.md'; })[0];
    ok(!!listed, 'C4 回到文档列表（同原路径）');
    ok(env.state.expandedFolders.has('notes/deep'), 'C5 原目录被展开，还原后能立刻看到它');

    // 同名冲突 → a (2).md
    const env2 = makeEnv();
    seedFile(env2, 'a.md', 'OLD');
    await env2.moveToTrash('a.md');
    writeBytes(env2.fs, 'a.md', Buffer.from('NEW', 'utf8'));   // 删完之后又建了一个同名文件
    const tName = Array.from(getNode(env2.fs, '.trash').children.keys())
      .filter(function (n) { return n !== 'index.json'; })[0];
    await env2.restoreFromTrash(tName);
    ok(readBytes(env2.fs, 'a.md') !== null, 'C6 新文件仍在原处（不被还原覆盖）');
    eq(Buffer.from(readBytes(env2.fs, 'a.md')).toString('utf8'), 'NEW', 'C6b 原文件内容没被覆盖');
    eq(Buffer.from(readBytes(env2.fs, 'a (2).md')).toString('utf8'), 'OLD',
      'C7 还原到 `a (2).md`，旧内容完整（create:true 静默覆盖 = 数据丢失）');

    // 索引丢失 → 兜底到根目录
    const env3 = makeEnv();
    seedFile(env3, 'notes/d.md', 'D-CONTENT');
    await env3.moveToTrash('notes/d.md');
    const t3 = getNode(env3.fs, '.trash');
    const tName3 = Array.from(t3.children.keys()).filter(function (n) { return n !== 'index.json'; })[0];
    t3.children.delete('index.json');        // 模拟索引被手删 / 从未写入
    const done3 = await env3.restoreFromTrash(tName3);
    ok(done3 === true, 'C8 索引丢失也能还原（从文件名兜底）');
    ok(readBytes(env3.fs, 'd.md') !== null, 'C8b 落到根目录');
    ok(env3.toasts.join('|').indexOf('已还原') >= 0, 'C8c toast 说明已还原（索引没了就不知道原目录，落根目录）');

    // 原目录不存在 → 落根目录并明说
    const env4 = makeEnv();
    seedFile(env4, 'gone/e.md', 'E-CONTENT');
    await env4.moveToTrash('gone/e.md');
    const t4 = getNode(env4.fs, '.trash');
    const tName4 = Array.from(t4.children.keys()).filter(function (n) { return n !== 'index.json'; })[0];
    getNode(env4.fs, '').children.delete('gone');   // 原目录在磁盘上没了
    await env4.restoreFromTrash(tName4);
    ok(readBytes(env4.fs, 'e.md') !== null, 'C9 原目录不存在时落到根目录（不失败）');
    ok(env4.toasts.join('|').indexOf('已不存在') >= 0, 'C9b toast 明说原目录已不存在');
  }

  // ============================================================
  // D. 删的正是当前文档
  // ============================================================
  console.log('\nD. 删除当前文档');
  {
    const env = makeEnv({
      currentPath: 'notes/cur.md',
      readingState: { lastPath: 'notes/cur.md', scrollByPath: { 'notes/cur.md': 120, 'other.md': 5 } },
      searchTextCache: { 'notes/cur.md': 'cache' }
    });
    seedFile(env, 'notes/cur.md', 'CURRENT');
    await env.moveToTrash('notes/cur.md');
    ok(env.welcomeCalls.length === 1, 'D1 回欢迎页（resetToWelcome 被调用一次）');
    ok(env.toasts.join('|').indexOf('cur.md') >= 0, 'D2 toast **点名**删了哪个文件');
    ok(env.state.readingState.lastPath === null, 'D3 lastPath 清掉（下次启动不会去找已删文件）');
    ok(!Object.prototype.hasOwnProperty.call(env.state.readingState.scrollByPath, 'notes/cur.md'),
      'D4 该文件的阅读位置也清掉');
    ok(Object.prototype.hasOwnProperty.call(env.state.readingState.scrollByPath, 'other.md'),
      'D4b 别的文件的阅读位置不受影响');
    ok(!Object.prototype.hasOwnProperty.call(env.state.searchTextCache, 'notes/cur.md'),
      'D5 搜索文本缓存清掉');
    ok(env.saveReadingCalls.length >= 1, 'D6 阅读现场已落盘');

    // 删「非当前文档」不该跳欢迎页
    const env2 = makeEnv({ currentPath: 'keep.md' });
    seedFile(env2, 'keep.md', 'KEEP');
    seedFile(env2, 'other.md', 'OTHER');
    await env2.moveToTrash('other.md');
    ok(env2.welcomeCalls.length === 0, 'D7 删的不是当前文档 → 不跳欢迎页');
    ok(env2.state.currentPath === 'keep.md', 'D7b 当前文档保持不变');

    // 正在整页编辑时删掉当前文档：弹层必须一起关（否则 Ctrl+S 会把旧内容写进新文档）
    const env3 = makeEnv({ currentPath: 'cur.md', pageEditorOpen: true });
    seedFile(env3, 'cur.md', 'CURRENT');
    await env3.moveToTrash('cur.md');
    ok(env3.editorState.closeCalls === 1, 'D8 删当前文档时关闭整页编辑弹层');
    ok(env3.editorState.open === false, 'D8b 弹层确实关上了');
  }

  // ============================================================
  // E. 清空回收站：只负责真删，确认态在 UI 层
  // ============================================================
  console.log('\nE. emptyTrash');
  {
    const env = makeEnv();
    seedFile(env, 'x.md', 'X');
    seedFile(env, 'y.md', 'Y');
    await env.moveToTrash('x.md');
    await env.moveToTrash('y.md');
    eq(env.state.trashEntries.length, 2, 'E1 两条记录');
    ok(getNode(env.fs, '.trash') !== null, 'E1b .trash 目录在磁盘上存在');
    const done = await env.emptyTrash();
    ok(done === true, 'E2 清空成功');
    ok(getNode(env.fs, '.trash') === null, 'E3 .trash 目录被**整枝删除**（recursive）');
    eq(env.state.trashEntries.length, 0, 'E4 列表清空');
    ok(env.els['btn-empty-trash'].disabled === true, 'E5 清空按钮置灰（没有东西可清）');

    // 本来就没有 .trash：当成成功（不抛错、不吓人）
    const env2 = makeEnv();
    const done2 = await env2.emptyTrash();
    ok(done2 === true, 'E6 回收站不存在时清空也返回成功（幂等）');

    // 快照模式：如实拒绝
    const env3 = makeEnv({ dirReadOnly: true });
    const done3 = await env3.emptyTrash();
    ok(done3 === false, 'E7 快照模式拒绝清空');
    ok(env3.toasts.join('|').indexOf('快照模式') >= 0, 'E7b toast 讲清原因（不是静默失败）');
  }

  // ============================================================
  // F. 快照模式 / 只读：三个动作都如实拒绝
  // ============================================================
  console.log('\nF. 只读模式');
  {
    const env = makeEnv({ dirReadOnly: true });
    seedFile(env, 'a.md', 'A');
    ok(await env.moveToTrash('a.md') === false, 'F1 只读模式拒绝删除');
    ok(readBytes(env.fs, 'a.md') !== null, 'F1b 文件一个字都没动（不假装成功）');
    ok(env.state.files.length === 1, 'F1c 列表里的文件也还在（磁盘与列表一致）');
    ok(env.toasts.join('|').indexOf('打开文件夹') >= 0, 'F1d 引导用户重新授权');
    ok(await env.restoreFromTrash('x.md') === false, 'F2 只读模式拒绝还原');

    const noHandle = makeEnv({ noHandle: true });
    ok(await noHandle.moveToTrash('a.md') === false, 'F3 无句柄（未打开目录）也拒绝删除');
  }

  // ============================================================
  // G. 菜单：删除项是独立布尔，快照模式置灰
  // ============================================================
  console.log('\nG. 菜单');
  {
    const api = makeEnv();
    const full = api.buildFileMenuHtml({
      canCopyPath: true, canRename: true, canRemoveFromList: true,
      canCreate: true, canMove: true, canTrash: true
    });
    eq(menuIds(full.html),
      ['ctx-new-doc', 'ctx-new-folder', 'ctx-copy-path', 'ctx-rename', 'ctx-move', 'ctx-trash', 'ctx-remove'],
      'G1 顺序：新建 → 复制/重命名 → 移动 → 删除/移除');
    ok(full.html.indexOf('删除到回收站') >= 0, 'G2 文案是「删除到回收站」，不是「删除」');

    const denied = api.buildFileMenuHtml({ canTrash: true, trashDenied: true, deniedTitle: '快照模式只读' });
    ok(/id="ctx-trash"[^>]* disabled/.test(denied.html), 'G3 快照模式：删除项**置灰**而不是消失');
    ok(denied.html.indexOf('快照模式只读') >= 0, 'G3b 置灰项 title 写明原因');

    // 与「从列表移除」互不牵连：关掉一个不能带走另一个（§6.10）
    const onlyTrash = api.buildFileMenuHtml({ canTrash: true });
    eq(menuIds(onlyTrash.html), ['ctx-trash'], 'G4 canRemoveFromList=false 不影响删除项');
    const onlyRemove = api.buildFileMenuHtml({ canRemoveFromList: true });
    eq(menuIds(onlyRemove.html), ['ctx-remove'], 'G4b canTrash=false 不影响从列表移除');
  }

  // ============================================================
  // H. 两次确认（真执行 bindTrashEvents 的点击逻辑）
  // ============================================================
  console.log('\nH. 清空回收站两步确认');
  {
    const clearBtn = makeEl({ disabled: false, textContent: '🗑️ 清空回收站' });
    const trashTree = makeEl();
    const docStub = {
      getElementById: function (id) {
        if (id === 'btn-empty-trash') return clearBtn;
        if (id === 'trash-tree') return trashTree;
        return null;
      },
      querySelectorAll: function () { return []; }
    };
    const toasts = [];
    const restoreCalls = [];
    const emptyCalls = [];
    const timers = [];
    const bindSrc = sliceFunction(uiSrc, 'bindTrashEvents');
    const bind = new Function(
      'document', 'toast', 'restoreFromTrash', 'emptyTrash', 'setTimeout', 'clearTimeout',
      'console', bindSrc + '\nreturn bindTrashEvents;'
    )(
      docStub,
      function (m) { toasts.push(m); },
      async function (name) { restoreCalls.push(name); return true; },
      async function () { emptyCalls.push(true); return true; },
      function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; },
      function () {},
      { log: function () {}, warn: function () {}, error: function () {} }
    );
    bind();
    const clickCb = clearBtn.listeners.filter(function (l) { return l.type === 'click'; })[0].cb;

    clickCb({});
    eq(emptyCalls.length, 0, 'H1 第一次点击**不执行**清空');
    ok(clearBtn.textContent.indexOf('确认清空') >= 0, 'H2 按钮文案变成「确认清空」');
    ok(clearBtn.classList.contains('is-armed'), 'H2b 按钮带上 is-armed（视觉危险态）');
    ok(toasts.join('|').indexOf('永久删除') >= 0, 'H3 toast 讲清后果');
    eq(timers.length, 1, 'H4 起了 4 秒自动复位定时器');

    clickCb({});
    eq(emptyCalls.length, 1, 'H5 第二次点击才真执行清空');
    ok(clearBtn.disabled === true, 'H6 执行时按钮先置灰（防连点）');
    eq(clearBtn.textContent, '🗑️ 清空回收站', 'H6b 文案复位');
    ok(!clearBtn.classList.contains('is-armed'), 'H6c is-armed 摘掉');

    // 超时复位：第一次点击后等定时器触发，按钮应回到未武装态
    const handler2 = clearBtn.listeners.filter(function (l) { return l.type === 'click'; })[0].cb;
    clearBtn.disabled = false;
    handler2({});
    eq(timers.length, 2, 'H7 重新武装');
    timers[timers.length - 1].fn();
    eq(clearBtn.textContent, '🗑️ 清空回收站', 'H7b 超时后自动复位（不会「随手点两次就删了」）');
    const before = emptyCalls.length;
    handler2({});
    eq(emptyCalls.length, before, 'H7c 复位后的一次点击仍只是武装，不执行');
  }

  // ============================================================
  // I. 静态约束
  // ============================================================
  console.log('\nI. 静态约束');
  {
    ok(htmlSrc.indexOf('data-sidebar-tab="trash"') >= 0, 'I1 index.html 有回收站页签');
    ok(htmlSrc.indexOf('id="trash-panel"') >= 0, 'I2 有回收站面板');
    ok(htmlSrc.indexOf('id="btn-empty-trash"') >= 0, 'I3 有清空按钮');
    ok(htmlSrc.indexOf('id="trash-tree"') >= 0, 'I4 有回收站列表容器');

    // setSidebarTab 必须**三块** panel 一起切：漏一块 → 切到回收站时文档列表还显示
    const setTabSrc = sliceFunction(filesSrc, 'setSidebarTab');
    ok(/trashPanel\.hidden = tab !== 'trash'/.test(setTabSrc), 'I5 setSidebarTab 同步回收站面板显隐');
    ok(/filesPanel\.hidden = tab !== 'files'/.test(setTabSrc), 'I5b 文档列表面板仍在同一处切');
    ok(/outlinePanel\.hidden = tab !== 'outline'/.test(setTabSrc), 'I5c 大纲面板仍在同一处切');
    ok(/回收站/.test(setTabSrc), 'I6 页签标题映射里有「回收站」');
    ok(/refreshTrashEntries\(\)\.then\(renderTrashPanel\)/.test(setTabSrc),
      'I7 切到回收站时从**磁盘**重读（可能被别的窗口/手改过）');

    // 点击分发：菜单 id 与处理分支必须对得上（改一处忘另一处 = 点了没反应）
    const handlerSrc = sliceFunction(uiSrc, 'bindSidebarMenuEvents');
    ok(handlerSrc.indexOf("'ctx-trash'") >= 0, 'I8 点击分发里有 ctx-trash 分支');
    ok(handlerSrc.indexOf('moveToTrash(') >= 0, 'I8b ctx-trash 走 moveToTrash');
    ok(handlerSrc.indexOf('trashDenied') >= 0, 'I8c 菜单把只读态传给 trashDenied（独立布尔）');

    // .trash 必须在所有索引入口被过滤：漏一个，删掉的笔记就会重新出现在列表 / 搜索里
    ['indexFiles', 'indexWrappedFiles', 'performContentSearch'].forEach(function (fn) {
      ok(sliceFunction(filesSrc, fn).indexOf('isTrashPath') >= 0,
        'I9 ' + fn + '() 过滤 .trash');
    });
    ok(sliceFunction(filesSrc, 'listWorkspaceDirs').indexOf('isTrashPath') >= 0,
      'I9b 「移动到…」的目标目录候选里没有 .trash');
    // 目录遍历的**源头**也要挡（否则快照 / 重载 / 搜索各自漏一遍）
    ok(sliceFunction(dirSrc, 'listFilesFromDirectoryHandle').indexOf('isTrashPath') >= 0,
      'I10 目录遍历源头跳过 .trash 整枝');
    ok(sliceFunction(dirSrc, 'buildFolderSnapshot').indexOf('isTrashPath') >= 0,
      'I10b 浏览器缓存快照里不存 .trash（否则下次恢复又冒出来）');
    ok(sliceFunction(dirSrc, 'restoreFromSnapshot').indexOf('isTrashPath') >= 0,
      'I10c 恢复旧快照时也挡掉 .trash');

    // 删除不走 removeEntry 直接删（那是不可恢复的）
    const moveSrc = sliceFunction(filesSrc, 'moveToTrash');
    ok(moveSrc.indexOf('moveEntryOnDisk') >= 0, 'I11 删除走 moveEntryOnDisk（移动，不是真删）');
    ok(!/removeEntry/.test(moveSrc), 'I11b 删除路径里没有 removeEntry（真删不可恢复）');
    ok(/isTrashPath/.test(sliceFunction(filesSrc, 'emptyTrash')) === false,
      'I11c 清空才允许 removeEntry（recursive），且不经过 isTrashPath 过滤');
    ok(/recursive: true/.test(sliceFunction(filesSrc, 'emptyTrash')), 'I11d 清空按 recursive 删整枝');
    // 还原前必须判「同名」：create:true 会静默覆盖
    ok(/buildRestoreName/.test(sliceFunction(filesSrc, 'restoreFromTrash')),
      'I12 还原时按 buildRestoreName 处理同名冲突');

    // 拼接产物里每个新函数只有一个定义（两份必然有一份先走偏）
    ['moveToTrash', 'restoreFromTrash', 'emptyTrash', 'listTrashEntries'].forEach(function (fn) {
      eq((bundled.match(new RegExp('^  (?:async )?function ' + fn + '\\(', 'gm')) || []).length, 1,
        'I13 ' + fn + ' 只有一个定义');
    });
    ok(cssHas('.trash-item'), 'I14 css 有 .trash-item 样式');
    ok(cssHas('.trash-clear.is-armed'), 'I14b css 有「确认清空」危险态样式');
  }

  function cssHas(sel) {
    const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    return css.indexOf(sel) >= 0;
  }

  console.log('\n' + (failures ? '✗ 失败 ' + failures + ' / ' + checks + ' 项' : '✓ 全部通过（' + checks + ' 项）'));
  process.exit(failures ? 1 : 0);
})();
