  // ---------- 文件索引与树 ----------
  // 目录类加载后回到欢迎界面（不自动打开第一篇），由用户点击左侧文件打开
  function resetToWelcome() {
    state.currentPath = null;
    state.currentText = null;
    document.title = 'Markdown Viewer';
    renderMarkdown(null); // 显示欢迎界面
    renderTree();
  }

  function indexFiles(fileList, autoOpen) {
    resetImageMap();
    // webkitdirectory 文件夹选择：File System Access API 不可用的环境（如 Apache/HTTP）
    const isFolderInput = fileList.length > 0 && !!fileList[0].webkitRelativePath;
    state.dirHandle = null;
    state.dirReadOnly = isFolderInput;

    const files = [];
    const imageMap = {};
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const path = file.webkitRelativePath || file.name;
      // 回收站（v1.1.42）：.trash/ 下的内容永远不进文档列表与全文搜索
      if (isTrashPath(path)) continue;
      if (isSupportedFile(file.name)) {
        files.push({ path: path, name: file.name, file: file });
      } else if (isImageFile(file.name)) {
        try {
          imageMap[path] = URL.createObjectURL(file);
        } catch (e) {
          // ignore
        }
      }
    }
    files.sort(function (a, b) {
      return a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' });
    });
    state.files = files;
    state.imageMap = imageMap;
    // webkitdirectory 模式拿不到目录条目（浏览器只给文件），所以重建索引时清空空目录缓存，
    // 免得把上一次目录里的空文件夹挂到这一个目录上（v1.1.39）
    state.folders = [];
    renderTree();
    if (files.length > 0) {
      if (autoOpen) {
        openFile(files[0]);
      } else {
        resetToWelcome();
      }
      toast(isFolderInput
        ? '已加载 ' + files.length + ' 个文档（兼容模式：无法直接写回磁盘；点「默认目录 ▾ → 设定默认目录」后编辑可保存到浏览器缓存），点击左侧文件打开'
        : '已加载 ' + files.length + ' 个文档，点击左侧文件打开');
    } else {
      resetToWelcome();
      toast('没有找到 Markdown 文件');
    }

    // Apache / HTTP 等无法使用 File System Access API 的环境：
    // 把目录内容缓存到浏览器（IndexedDB），但「打开目录」不再自动成为默认目录；
    // 只有显式「设定默认目录」时才持久化为默认缓存
    if (isFolderInput) {
      state.isDefaultSession = false;
      buildSnapshotInMemory(folderItemsFromFileList(fileList));
    }
  }

  // 仅构建内存快照（供 dirReadOnly 编辑写缓存使用），不写入默认目录槽
  function buildSnapshotInMemory(items) {
    state.pendingSnapshot = buildFolderSnapshot(items).then(function (snapshot) {
      state.snapshotData = snapshot;
      return snapshot;
    }).catch(function (e) {
      console.warn('[Markdown Viewer] 构建目录缓存失败', e);
      return null;
    });
    return state.pendingSnapshot;
  }

  // 追加单个文件到现有列表（去重），不替换已有文件
  function appendFiles(fileList) {
    var added = 0;
    for (var i = 0; i < fileList.length; i++) {
      var file = fileList[i];
      if (!isSupportedFile(file.name)) continue;
      var path = file.webkitRelativePath || file.name;
      // 去重：同名文件已存在则跳过
      var exists = false;
      for (var j = 0; j < state.files.length; j++) {
        if (state.files[j].name === file.name) {
          exists = true;
          break;
        }
      }
      if (!exists) {
        state.files.push({ path: path, name: file.name, file: file });
        added++;
      }
    }
    if (added > 0) {
      state.files.sort(function (a, b) {
        return a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' });
      });
      renderTree();
      // 打开最新添加的第一个文件
      var firstNew = null;
      for (var k = 0; k < fileList.length; k++) {
        if (isSupportedFile(fileList[k].name)) {
          var n = fileList[k].name;
          for (var m = 0; m < state.files.length; m++) {
            if (state.files[m].name === n) {
              firstNew = state.files[m];
              break;
            }
          }
          if (firstNew) break;
        }
      }
      if (firstNew) openFile(firstNew);
      toast('已添加 ' + added + ' 个文档，共 ' + state.files.length + ' 个');
    } else {
      toast('文件已在列表中或类型不受支持');
    }
  }

  // 追加单个文件（可带 FileSystemFileHandle 可写句柄），去重并打开
  function appendFileItem(item) {
    const existing = state.files.find(function (f) { return f.name === item.name; });
    if (existing) {
      existing.file = item.file;
      if (item.fileHandle) existing.fileHandle = item.fileHandle;
      openFile(existing);
      toast('已打开：' + item.name);
      return;
    }
    state.files.push(item);
    state.files.sort(function (a, b) {
      return a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' });
    });
    renderTree();
    openFile(item);
    toast('已打开：' + item.name);
  }

  // extraFolders（v1.1.39）：显式新建的空目录。文件树是从文件路径反推的，
  // 空目录不在任何文件路径里 → 不把 state.folders 铺进来就永远看不到它。
  function buildTree(files, extraFolders) {
    const root = { name: '', children: new Map(), files: [] };
    // 先建目录节点（空目录也要有），再塞文件；节点 name 取最后一段。
    (extraFolders || []).forEach(function (dirPath) {
      const parts = String(dirPath || '').split(/[\\/]/).filter(Boolean);
      let node = root;
      parts.forEach(function (part) {
        if (!node.children.has(part)) {
          node.children.set(part, { name: part, children: new Map(), files: [] });
        }
        node = node.children.get(part);
      });
    });
    files.forEach(function (item) {
      const parts = item.path.split(/[\\/]/);
      const fileName = parts.pop();
      let node = root;
      parts.forEach(function (part) {
        if (!node.children.has(part)) {
          node.children.set(part, { name: part, children: new Map(), files: [] });
        }
        node = node.children.get(part);
      });
      node.files.push({
        path: item.path,
        name: fileName,
        file: item.file
      });
    });
    return root;
  }

  function indexWrappedFiles(wrapped, autoOpen) {
    resetImageMap();

    const files = [];
    const imageMap = {};
    const dirs = [];
    wrapped.forEach(function (item) {
      // 回收站（v1.1.42）：.trash 本身与其下内容都不进文档列表（含任何层级的 .trash）
      if (isTrashPath(item.path)) return;
      // 目录条目（dir: true，来自 listFilesFromDirectoryHandle）：只用来补出空目录
      if (item.dir) {
        const dirPath = trimDirPath(item.path);
        if (dirPath) dirs.push(dirPath);
        return;
      }
      if (isSupportedFile(item.name)) {
        files.push({ path: item.path, name: item.name, file: item.file });
      } else if (isImageFile(item.name)) {
        try {
          imageMap[item.path] = URL.createObjectURL(item.file);
        } catch (e) {
          // ignore
        }
      }
    });
    files.sort(function (a, b) {
      return a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' });
    });
    state.files = files;
    state.imageMap = imageMap;
    state.folders = dirs;
    renderTree();
    if (files.length > 0) {
      if (autoOpen) {
        openFile(files[0]);
      } else {
        resetToWelcome();
      }
      toast('已加载 ' + files.length + ' 个文档，点击左侧文件打开');
    } else {
      resetToWelcome();
      toast('没有找到 Markdown 文件');
    }
  }

  async function getDirectoryHandleByPath(rootHandle, dirPath) {
    let handle = rootHandle;
    if (!dirPath) return handle;
    const parts = dirPath.split('/').filter(Boolean);
    for (const part of parts) {
      handle = await handle.getDirectoryHandle(part);
    }
    return handle;
  }

  // 把 oldName 改名成 newName 真写到磁盘上（v1.1.38）。
  //
  // 为什么不用 fileHandle.move()：FileSystemFileHandle.move() 在 Chromium 里**只为 OPFS 实现**，
  // 用户通过 showDirectoryPicker / <input webkitdirectory> 选出来的普通目录句柄上
  // `typeof fileHandle.move !== 'function'` —— 于是历史实现恒为 false、磁盘一字未动，
  // 用户看到的是「提示已重命名（仅当前列表），刷新又变回去」。
  // File System Access API 没有 rename，只能「读旧字节 → 建新文件 → 写 → close → 删旧名」模拟。
  //
  // 顺序不能换：**删旧必须放最后**。删早了等于把原文件弄丢（写入中途失败就是文件消失 + 半成品）。
  // 返回值 { ok, reason }：reason 给上层决定「是能力不足（只能改列表名）还是真失败（整单放弃）」。
  async function renameEntryOnDisk(rootHandle, dir, oldName, newName) {
    if (!rootHandle) return { ok: false, reason: 'no-handle' };
    let parentHandle;
    try {
      parentHandle = await getDirectoryHandleByPath(rootHandle, dir);
    } catch (e) {
      return { ok: false, reason: 'no-dir' };
    }
    // 写权限先问再做：不要「写了一半才发现没权限」，那时磁盘上已经躺着半成品。
    const perm = await ensureWritePermission(parentHandle);
    if (!perm.ok) return perm;

    let created = false;
    try {
      const srcHandle = await parentHandle.getFileHandle(oldName);
      const srcFile = await srcHandle.getFile();
      // **按二进制读**（arrayBuffer），不要 text()：重命名不该改字节。
      // 走 text() 再按 UTF-8 写回会把 GBK / 带 BOM / 二进制内容改坏 —— 重命名不该有这种副作用。
      const data = await srcFile.arrayBuffer();
      const dstHandle = await parentHandle.getFileHandle(newName, { create: true });
      created = true;
      const writable = await dstHandle.createWritable();
      await writable.write(data);
      await writable.close();
      await parentHandle.removeEntry(oldName);   // 新文件确实写完之后才删旧名
      return { ok: true, reason: '' };
    } catch (e) {
      // 半成品必须清掉：否则磁盘上留一个同名空文件，用户再改一次就撞「同名已存在」
      if (created) {
        try { await parentHandle.removeEntry(newName); } catch (e2) { /* 清理失败不影响主判断 */ }
      }
      return { ok: false, reason: 'error:' + (e && e.message ? e.message : String(e)) };
    }
  }

  // 改名后把「阅读现场」里的旧路径搬到新路径（§6.23：lastPath + scrollByPath 的键）。
  // 不迁的话：从 A 改成 B 之后回到 A 找不到（启动时还会白查一次），B 也没有滚动位置。
  function migrateReadingStatePath(oldPath, newPath) {
    if (!oldPath || !newPath || oldPath === newPath) return;
    const rs = state.readingState || (state.readingState = { lastPath: null, scrollByPath: {} });
    if (!rs.scrollByPath || typeof rs.scrollByPath !== 'object') rs.scrollByPath = {};
    if (rs.lastPath === oldPath) rs.lastPath = newPath;
    if (Object.prototype.hasOwnProperty.call(rs.scrollByPath, oldPath)) {
      const top = rs.scrollByPath[oldPath];
      delete rs.scrollByPath[oldPath];
      // 重新插到末尾：对象 key 顺序就是「最近读过」的顺序，改名后的这篇仍是最新
      rs.scrollByPath[newPath] = top;
    }
    // 全文搜索的文本缓存也按路径索引，顺手搬走，省一次重读
    if (state.searchTextCache && Object.prototype.hasOwnProperty.call(state.searchTextCache, oldPath)) {
      state.searchTextCache[newPath] = state.searchTextCache[oldPath];
      delete state.searchTextCache[oldPath];
    }
    saveReadingState();
  }

  // 重命名：**真改磁盘**（v1.1.38）。历史上这里只有 fileHandle.move()（OPFS 专用），
  // 所以普通目录下永远只改 state.files、磁盘一字未动（刷新 / ⟳ 重载目录后又变回原名）。
  // 现在走 renameEntryOnDisk（读旧字节 → 建新 → 写 → close → 删旧名）。
  async function renameFile(path, newName) {
    const item = state.files.find(function (f) { return f.path === path; });
    if (!item) return false;
    // 校验只有一处（validateRenameName，纯函数）：弹层里的「输入即校验」与真正保存共用同一套规则，
    // 不会出现「弹层里能点确认、保存时才发现非法」。
    const checked = validateRenameName(newName, item, state.files);
    if (!checked.ok) {
      toast(checked.error);
      return false;
    }
    const cleanName = checked.name;
    const oldPath = item.path;
    const dir = oldPath.indexOf('/') >= 0 ? oldPath.replace(/[^/]*$/, '') : '';
    const newPath = dir + cleanName;

    // ---- 1) 磁盘改名 ----
    let renamedOnDisk = false;
    let diskNote = '';
    if (state.dirReadOnly) {
      // 快照模式（<input webkitdirectory>）没有任何可写句柄：这是浏览器能力边界，
      // 但必须**如实告知**（§6.11 / §6.14 口径），不能让人以为磁盘也改了。
      diskNote = '快照模式只能改列表名，磁盘文件名不变';
    } else if (!state.dirHandle) {
      diskNote = '没有目录句柄，只能改列表名，磁盘文件名不变';
    } else {
      const res = await renameEntryOnDisk(state.dirHandle, dir, item.name, cleanName);
      if (res.ok) {
        renamedOnDisk = true;
      } else if (res.reason === 'no-permission') {
        diskNote = '没有写入权限，只能改列表名，磁盘文件名不变';
      } else if (res.reason === 'no-handle' || res.reason === 'no-dir') {
        diskNote = '找不到所在目录的句柄，只能改列表名，磁盘文件名不变';
      } else {
        // 真的写失败了（读旧 / 建新 / 写 / 删旧任一步抛错）：磁盘上不能留半成品，
        // 列表也**不许半改** —— 原名与列表名都保持原样。
        toast('重命名失败：' + String(res.reason || '').replace(/^error:\s*/, ''));
        return false;
      }
    }

    // ---- 2) 列表 / 阅读现场 / 快照缓存一起搬 ----
    const wasCurrent = state.currentPath === oldPath;
    item.name = cleanName;
    item.path = newPath;

    // 阅读现场跟着迁移：否则从 A 改成 B 之后，回到 A 找不到、B 的滚动位置也丢了
    migrateReadingStatePath(oldPath, newPath);

    if (wasCurrent) {
      state.currentPath = newPath;
      document.title = cleanName + ' - Markdown Viewer';
    }
    // 快照模式：同步更新浏览器缓存中的路径（仅默认目录会话写入默认缓存槽）
    if (state.dirReadOnly && state.snapshotData) {
      const entry = state.snapshotData.files.find(function (f) { return f.path === oldPath; });
      if (entry) { entry.path = newPath; entry.name = cleanName; }
      const imgEntry = state.snapshotData.images.find(function (f) { return f.path === oldPath; });
      if (imgEntry) { imgEntry.path = newPath; imgEntry.name = cleanName; }
      if (state.isDefaultSession) {
        saveSnapshotToDb(state.snapshotData).catch(function (e) {
          console.warn('更新默认目录缓存失败', e);
        });
      }
    }
    state.files.sort(function (a, b) {
      return a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' });
    });
    renderTree();

    // 被改名的是当前打开的文档：按**新路径**重绑句柄并重渲染（keepScroll 保住阅读位置）。
    // 磁盘没改名（仅列表）时 getFreshFile 会因新名字取不到文件而回落 item.file（内容仍是它），
    // 所以这里两条分支都可以安全地走 openFile。
    if (wasCurrent) {
      await openFile(item, true);
    }

    toast(renamedOnDisk
      ? '已重命名（磁盘 + 列表）'
      : '已重命名（仅列表名：' + diskNote + '）');
    return true;
  }

  // ---------- 笔记库写操作：新建 / 移动（v1.1.39） ----------

  // 写盘权限的唯一判据（§6.11：句柄是「真正改磁盘」的增强路径，快照是兜底路径）。
  // 与 renameEntryOnDisk 原来是同一段内联代码，抽出来给新建 / 移动共用 —— 三处各写一份必然走偏。
  async function ensureWritePermission(handle) {
    if (!handle) return { ok: false, reason: 'no-handle' };
    try {
      if (typeof handle.queryPermission === 'function') {
        let perm = await handle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted' && typeof handle.requestPermission === 'function') {
          perm = await handle.requestPermission({ mode: 'readwrite' });
        }
        if (perm !== 'granted') return { ok: false, reason: 'no-permission' };
      }
    } catch (e) {
      return { ok: false, reason: 'no-permission' };
    }
    return { ok: true, reason: '' };
  }

  // 磁盘失败原因 → 中文。只在这里翻译一次，调用处一律 toast('…失败：' + describeDiskReason(reason))。
  function describeDiskReason(reason) {
    const r = String(reason || '');
    if (r === 'no-handle') return '当前没有目录句柄（快照模式或未打开目录）';
    if (r === 'no-permission') return '目录写入权限未授予';
    if (r === 'no-dir') return '目录在磁盘上不存在';
    if (r === 'no-target-dir') return '目标目录不可用';
    if (r === 'same-dir') return '已经在该目录下';
    if (r === 'exists') return '目标目录下已有同名文件';
    if (r === 'no-source') return '源文件在磁盘上不存在';
    if (r.indexOf('error:') === 0) return '写入失败：' + r.slice(6);
    return r || '未知原因';
  }

  // 新建空文档 / 空目录。kind: 'file' | 'folder'
  // 顺序：先建 → 再写 → 失败清半成品（与 renameEntryOnDisk 同一套纪律）。
  async function createEntryOnDisk(rootHandle, dir, name, kind) {
    if (!rootHandle) return { ok: false, reason: 'no-handle' };
    let parentHandle;
    try {
      parentHandle = await getDirectoryHandleByPath(rootHandle, dir);
    } catch (e) {
      return { ok: false, reason: 'no-dir' };
    }
    const perm = await ensureWritePermission(parentHandle);
    if (!perm.ok) return perm;

    let created = false;
    try {
      if (kind === 'folder') {
        await parentHandle.getDirectoryHandle(name, { create: true });
        return { ok: true, reason: '' };
      }
      const handle = await parentHandle.getFileHandle(name, { create: true });
      created = true;
      // 空文档也要**真的在磁盘上落一个 0 字节文件**：只往列表里加的话，
      // 写回内容时 getFileHandle(name)（不带 create）会 NotFoundError，刷新一次文档就没了。
      // 列表节点是先加、失败再回滚的，所以不会留下「磁盘上有、列表里没有」的孤儿文件。
      const writable = await handle.createWritable();
      await writable.write('');
      await writable.close();
      return { ok: true, reason: '' };
    } catch (e) {
      if (created) {
        try { await parentHandle.removeEntry(name); } catch (e2) { /* 清理失败不影响主判断 */ }
      }
      return { ok: false, reason: 'error:' + (e && e.message ? e.message : String(e)) };
    }
  }

  // 移动 = 复制到目标 + 删源。**不要**改用 FileSystemFileHandle.move()：
  // 那个方法在 Chromium 里只为 OPFS 实现，用户选中的普通目录句柄恒没有它（§6.26 已踩过）。
  // 三种不可继续的情况一律在「建任何东西之前」判掉：同目录、目标目录不可用、目标同名。
  //
  // dstName（v1.1.42）：目标文件名可与源不同 —— 回收站要把 `a.md` 存成 `<时间戳>-a.md`，
  // 还原时又要按原名（或 `a (2).md`）放回去。默认等于源文件名（新建/移动的既有行为不变）。
  async function moveEntryOnDisk(rootHandle, fromDir, name, toDir, dstName) {
    const dest = String(dstName == null || dstName === '' ? name : dstName);
    if (!rootHandle) return { ok: false, reason: 'no-handle' };
    if (trimDirPath(fromDir) === trimDirPath(toDir)) return { ok: false, reason: 'same-dir' };
    let srcHandle;
    let dstDirHandle;
    try {
      srcHandle = await getDirectoryHandleByPath(rootHandle, fromDir);
    } catch (e) {
      return { ok: false, reason: 'no-dir' };
    }
    try {
      dstDirHandle = await getDirectoryHandleByPath(rootHandle, toDir);
    } catch (e) {
      return { ok: false, reason: 'no-target-dir' };
    }
    const permSrc = await ensureWritePermission(srcHandle);
    if (!permSrc.ok) return permSrc;
    const permDst = await ensureWritePermission(dstDirHandle);
    if (!permDst.ok) return permDst;

    let created = false;
    try {
      // 目标同名必须先判：`getFileHandle(name, {create:true})` 会**静默覆盖**目标文件，
      // 那是数据丢失，比「移动失败」严重得多。不带 create 抛 NotFoundError 才说明「没有」。
      let exists = true;
      try {
        await dstDirHandle.getFileHandle(dest);
      } catch (e) {
        exists = false;
      }
      if (exists) return { ok: false, reason: 'exists' };

      const srcFile = await (await srcHandle.getFileHandle(name)).getFile();
      // **按二进制读**（arrayBuffer），不要 text()：移动不该改字节（GBK / BOM / 二进制）。
      const data = await srcFile.arrayBuffer();
      const dstHandle = await dstDirHandle.getFileHandle(dest, { create: true });
      created = true;
      const writable = await dstHandle.createWritable();
      await writable.write(data);
      await writable.close();
      await srcHandle.removeEntry(name);   // 新文件确实写完之后才删源
      return { ok: true, reason: '' };
    } catch (e) {
      if (created) {
        try { await dstDirHandle.removeEntry(dest); } catch (e2) { /* 清理失败不影响主判断 */ }
      }
      return { ok: false, reason: 'error:' + (e && e.message ? e.message : String(e)) };
    }
  }

  function sortWorkspaceFiles() {
    state.files.sort(function (a, b) {
      return a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' });
    });
  }

  // 「移动到…」的目标候选：所有文件的父目录 ∪ 显式空目录，按中文/数字排序。
  // 根目录（''）**不在**返回值里 —— 调用方自己加上（根是「取消/原地」之外的第一个选项）。
  function listWorkspaceDirs() {
    const set = new Set();
    (state.files || []).forEach(function (f) {
      set.add(parentDirOf(f.path));
    });
    (state.folders || []).forEach(function (d) {
      set.add(trimDirPath(d));
    });
    const dirs = [];
    set.forEach(function (d) { if (d && !isTrashPath(d)) dirs.push(d); });
    dirs.sort(function (a, b) {
      return a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' });
    });
    return dirs;
  }

  // 新建文档 / 文件夹：**先进列表、后写磁盘**，写失败按 path 精确回滚。
  // 反过来（先写磁盘）会让「列表里没有、磁盘上有」的孤儿文件留在用户目录里 —— 极难发现。
  async function createNewEntry(dir, name, kind) {
    const targetDir = trimDirPath(dir);
    const isFolder = kind === 'folder';
    const check = validateCreateName(name, {
      dir: targetDir,
      kind: kind,
      files: state.files,
      folders: state.folders
    });
    if (!check.ok) { toast(check.error); return false; }

    // 快照模式 / 没有句柄：浏览器**不允许**脚本重读用户选过的目录（§6.14），写盘不可能。
    // 如实告知并引导重新授权；绝不只往内存快照里塞一个条目假装成功。
    if (!state.dirHandle || state.dirReadOnly) {
      toast('快照模式无法新建：请用「打开文件夹」重新授权后再试');
      return false;
    }

    const newPath = check.path;
    let item = null;
    if (isFolder) {
      state.folders.push(newPath);
    } else {
      item = {
        path: newPath,
        name: check.name,
        file: new File([''], check.name, { type: isMarkdownFile(check.name) ? 'text/markdown' : 'text/plain' })
      };
      state.files.push(item);
      sortWorkspaceFiles();
    }
    // 目标目录（与新文件夹自身）必须展开：否则「新建成功，但树上什么都没变」。
    if (targetDir) state.expandedFolders.add(targetDir);
    if (isFolder) state.expandedFolders.add(newPath);
    saveExpandedFolders();
    renderTree();

    const res = await createEntryOnDisk(state.dirHandle, targetDir, check.name, kind);
    if (!res.ok) {
      // 回滚用 path 精确匹配，不按下标 —— 等待期间列表可能被别的操作改过。
      if (isFolder) {
        state.folders = state.folders.filter(function (d) { return d !== newPath; });
        state.expandedFolders.delete(newPath);
      } else {
        state.files = state.files.filter(function (f) { return f.path !== newPath; });
      }
      saveExpandedFolders();
      renderTree();
      toast('新建失败：' + describeDiskReason(res.reason));
      return false;
    }

    if (isFolder) {
      toast('已新建文件夹：' + check.name);
      return true;
    }
    toast('已新建文档：' + check.name);
    await openFile(item);
    return true;
  }

  // 移动文件到另一个目录：磁盘 + 列表 + 阅读现场 + 「当前文档」四处必须一起动。
  async function moveFile(path, toDir) {
    const item = state.files.find(function (f) { return f.path === path; });
    if (!item) return false;
    const targetDir = trimDirPath(toDir);
    const fromDir = parentDirOf(item.path);
    if (targetDir === fromDir) { toast('已经在该目录下'); return false; }

    // 列表里先判一次重名（能直接看出「树里已经有一个」）；磁盘判据在 moveEntryOnDisk 里
    // （挡住「树里没索引的同名文件」）。两处都判是刻意的，缺一处就会静默覆盖。
    const newPath = joinDirName(targetDir, item.name);
    const clash = (state.files || []).some(function (f) { return f.path === newPath; }) ||
      (state.folders || []).some(function (d) { return d === newPath; });
    if (clash) { toast('目标目录下已有同名文件'); return false; }

    if (!state.dirHandle || state.dirReadOnly) {
      toast('快照模式无法移动：请用「打开文件夹」重新授权后再试');
      return false;
    }

    const res = await moveEntryOnDisk(state.dirHandle, fromDir, item.name, targetDir);
    if (!res.ok) {
      // 磁盘没动 → 列表也一动不动（要么都改、要么都不改）
      toast('移动失败：' + describeDiskReason(res.reason));
      return false;
    }

    const wasCurrent = state.currentPath === path;
    item.path = newPath;
    migrateReadingStatePath(path, newPath);
    if (wasCurrent) {
      state.currentPath = newPath;
      document.title = item.name + ' - Markdown Viewer';
    }
    if (targetDir) state.expandedFolders.add(targetDir);
    saveExpandedFolders();
    sortWorkspaceFiles();
    renderTree();
    // 当前文档按新路径重绑句柄并重渲染（keepScroll 保住阅读位置）
    if (wasCurrent) await openFile(item, true);
    toast('已移动到：' + (targetDir || '根目录'));
    return true;
  }

  // ---------- 回收站（v1.1.42） ----------
  // 「删除」永远不会真删文件：移动到工作区根的 `.trash/`，随时可还原。
  // 为什么不用 `removeEntry()` 直接删：File System Access 下它**不可恢复**，而撤销栈只有
  // 20 步且不跨文件 —— 手滑删掉一篇笔记是不可接受的失败模式（见 TASKLIST v1.1.42）。
  //
  // 磁盘布局：
  //   .trash/<时间戳>-<原名>   ← 真身（保持可读，按名字排序即按删除时间排序）
  //   .trash/index.json        ← 文件名 → 原始路径 / 原名 / 删除时间
  // index.json 只是「还原到原处」的增强信息：丢了也能从文件名还原到根目录。

  // 取 .trash 目录句柄（不存在就建：首次删除才创建，不预先在工作区里拉一个空目录）。
  async function ensureTrashDirHandle(rootHandle) {
    if (!rootHandle) return { ok: false, handle: null, reason: 'no-handle' };
    try {
      const handle = await rootHandle.getDirectoryHandle(TRASH_DIR, { create: true });
      return { ok: true, handle: handle, reason: '' };
    } catch (e) {
      return { ok: false, handle: null, reason: 'error:' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function readTrashIndex(rootHandle) {
    const dirRes = await ensureTrashDirHandle(rootHandle);
    if (!dirRes.ok) return { ok: false, entries: {}, reason: dirRes.reason };
    try {
      const fileHandle = await dirRes.handle.getFileHandle(TRASH_INDEX_NAME);
      const file = await fileHandle.getFile();
      return { ok: true, entries: parseTrashIndexText(await readFileText(file)), reason: '' };
    } catch (e) {
      // index.json 不存在（首次 / 被手删）= 空表；文件名里仍带原名，功能不受影响
      return { ok: true, entries: {}, reason: '' };
    }
  }

  // 索引写失败**不阻止删除**：文件已经在 .trash 里、能还原（只是会放回根目录）。
  // 所以这里只返回成败给调用方 toast 一句，绝不回滚已经完成的移动。
  async function writeTrashIndex(rootHandle, entries) {
    if (!rootHandle) return false;
    const dirRes = await ensureTrashDirHandle(rootHandle);
    if (!dirRes.ok) return false;
    try {
      const fileHandle = await dirRes.handle.getFileHandle(TRASH_INDEX_NAME, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(JSON.stringify({ version: 1, entries: entries || {} }, null, 2));
      await writable.close();
      return true;
    } catch (e) {
      console.warn('[Markdown Viewer] 写入回收站索引失败', e);
      return false;
    }
  }

  // 读回收站目录：以**磁盘**为准（列出 .trash 下的真实文件），index.json 只补元数据。
  // 这样即便用户手动往 .trash 里丢过文件，回收站视图也看得见（按文件名兜底还原）。
  async function listTrashEntries(rootHandle) {
    const dirRes = await ensureTrashDirHandle(rootHandle);
    if (!dirRes.ok) return { ok: false, entries: [], reason: dirRes.reason };
    const idx = await readTrashIndex(rootHandle);
    const indexEntries = idx.entries || {};
    const entries = [];
    try {
      const iterator = dirRes.handle.entries();
      let item = await iterator.next();
      while (!item.done) {
        const name = item.value[0];
        const handle = item.value[1];
        if (handle.kind === 'file' && name !== TRASH_INDEX_NAME) {
          let size = 0;
          let modified = 0;
          try {
            const file = await handle.getFile();
            size = file.size || 0;
            modified = file.lastModified || 0;
          } catch (e) {
            // 读不到大小不影响「能不能还原」
          }
          const meta = indexEntries[name] || trashMetaFromName(name);
          entries.push({
            name: name,
            originalPath: meta.originalPath || meta.originalName || name,
            originalName: meta.originalName || baseName(meta.originalPath || name),
            deletedAt: meta.deletedAt || modified || null,
            size: size
          });
        }
        item = await iterator.next();
      }
    } catch (e) {
      return { ok: false, entries: entries, reason: 'error:' + (e && e.message ? e.message : String(e)) };
    }
    // 最近删除的排前面；同一秒内按回收站文件名倒序（文件名里带时间戳）
    entries.sort(function (a, b) {
      const da = Number(a.deletedAt) || 0;
      const db = Number(b.deletedAt) || 0;
      if (db !== da) return db - da;
      return String(b.name).localeCompare(String(a.name));
    });
    return { ok: true, entries: entries, reason: '' };
  }

  // .trash 下不能有同名：同一秒删两个同名文件时要加序号（<时间戳>-2-a.md）
  async function makeUniqueTrashName(trashDirHandle, originalName) {
    const stamp = trashTimestamp();
    let last = buildTrashName(originalName, stamp, 1);
    for (let seq = 1; seq <= 999; seq++) {
      const candidate = buildTrashName(originalName, stamp, seq);
      last = candidate;
      let exists = false;
      try {
        await trashDirHandle.getFileHandle(candidate);
        exists = true;
      } catch (e) {
        exists = false;
      }
      if (!exists) return candidate;
    }
    return last;
  }

  // 从磁盘重读回收站条目（切到回收站页签 / 删除 / 还原 / 清空之后都走它）
  async function refreshTrashEntries() {
    if (!state.dirHandle || state.dirReadOnly) {
      state.trashEntries = [];
      return state.trashEntries;
    }
    const res = await listTrashEntries(state.dirHandle);
    state.trashEntries = res.ok ? res.entries : [];
    return state.trashEntries;
  }

  function formatTrashSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (Math.round(n / 102.4) / 10) + ' KB';
    return (Math.round(n / 104857.6) / 10) + ' MB';
  }

  // 回收站视图（#trash-tree）。条目 = 原名 + 原目录 + 大小 + 「♻ 还原」。
  // 行内按钮走事件委托（bindTrashEvents 只绑一次），这里只产 HTML。
  function renderTrashPanel() {
    const container = document.getElementById('trash-tree');
    const countEl = document.getElementById('file-count');
    const clearBtn = document.getElementById('btn-empty-trash');
    const entries = state.trashEntries || [];
    if (countEl) countEl.textContent = entries.length ? entries.length + ' 项' : '';
    if (clearBtn) clearBtn.disabled = !entries.length;
    if (!container) return;
    const writable = !!(state.dirHandle && !state.dirReadOnly);
    if (!entries.length) {
      container.innerHTML = '<div class="empty-tip">' +
        (writable
          ? '回收站是空的。<br>删除的文件会先放到这里，可随时还原。'
          : '回收站需要「打开文件夹」（可写目录）才能使用。<br>快照模式下浏览器不允许脚本重写目录。') +
        '</div>';
      return;
    }
    let html = '';
    entries.forEach(function (entry) {
      const display = entry.originalName || baseName(entry.name);
      const dir = parentDirOf(entry.originalPath || '');
      const sizeTip = formatTrashSize(entry.size);
      html += '<li class="trash-item" data-trash-name="' + escapeHtml(entry.name) + '">' +
        '<div class="trash-meta">' +
          '<span class="trash-name" title="原路径：' + escapeHtml(entry.originalPath || '') + '">' + escapeHtml(display) + '</span>' +
          '<span class="trash-sub">' + escapeHtml(dir || '根目录') + ' · ' + escapeHtml(sizeTip) + '</span>' +
        '</div>' +
        '<button class="trash-restore" type="button" title="还原到' + escapeHtml(dir ? '「' + dir + '」' : '根目录') + '">♻ 还原</button>' +
      '</li>';
    });
    container.innerHTML = '<ul class="trash-list">' + html + '</ul>';
  }

  // 删除 = 移动到回收站。磁盘真的搬完之后才动列表（§6.26：要么都改、要么都不改）。
  async function moveToTrash(path) {
    const item = state.files.find(function (f) { return f.path === path; });
    if (!item) return false;
    // 快照模式 / 无句柄：浏览器不允许脚本重写用户选过的目录（§6.11 / §6.14 口径）
    if (!state.dirHandle || state.dirReadOnly) {
      toast('快照模式无法删除到回收站：请用「打开文件夹」重新授权后再试');
      return false;
    }
    const trashDir = await ensureTrashDirHandle(state.dirHandle);
    if (!trashDir.ok) {
      toast('删除失败：' + describeDiskReason(trashDir.reason));
      return false;
    }
    const trashName = await makeUniqueTrashName(trashDir.handle, item.name);
    const fromDir = parentDirOf(item.path);
    const res = await moveEntryOnDisk(state.dirHandle, fromDir, item.name, TRASH_DIR, trashName);
    if (!res.ok) {
      // 磁盘没动 → 列表一动不动
      toast('删除失败：' + describeDiskReason(res.reason));
      return false;
    }

    // 索引：还原要放回原目录，所以原始路径必须记下来
    const idx = await readTrashIndex(state.dirHandle);
    idx.entries[trashName] = {
      originalPath: item.path,
      originalName: item.name,
      deletedAt: Date.now()
    };
    if (!(await writeTrashIndex(state.dirHandle, idx.entries))) {
      toast('已移到回收站，但索引写入失败：还原时会放回根目录');
    }

    const wasCurrent = state.currentPath === path;
    const pos = state.files.findIndex(function (f) { return f.path === path; });
    if (pos >= 0) state.files.splice(pos, 1);
    // 阅读现场：被删的那篇不能再被「上次读到」恢复出来（§6.23）
    const rs = state.readingState || (state.readingState = { lastPath: null, scrollByPath: {} });
    if (!rs.scrollByPath || typeof rs.scrollByPath !== 'object') rs.scrollByPath = {};
    if (rs.lastPath === path) rs.lastPath = null;
    if (Object.prototype.hasOwnProperty.call(rs.scrollByPath, path)) delete rs.scrollByPath[path];
    saveReadingState();
    if (state.searchTextCache) delete state.searchTextCache[path];

    if (wasCurrent) {
      // 删的正是当前文档：回欢迎页并**点名**删了哪个文件（不能静默跳走）。
      // 正在整页编辑时必须一起关掉 —— 弹层内容属于一篇已被移走的文档，
      // 再按 Ctrl+S 就会拿新路径写旧内容（§6.24 第 4 条最危险的那类 bug）。
      if (isPageEditorOpen()) closePageEditorNow();
      resetToWelcome();
    } else {
      renderTree();
    }
    toast('已删除「' + item.name + '」到回收站（可在「🗑️ 回收站」里还原）');
    await refreshTrashEntries();
    if (state.trashView) renderTrashPanel();
    return true;
  }

  // 还原：放回原目录；原目录没了落根目录（并明说）；同名冲突用 `a (2).md`。
  async function restoreFromTrash(trashName) {
    if (!state.dirHandle || state.dirReadOnly) {
      toast('快照模式无法还原：请用「打开文件夹」重新授权后再试');
      return false;
    }
    const idx = await readTrashIndex(state.dirHandle);
    const meta = idx.entries[trashName] || trashMetaFromName(trashName);
    const originalName = meta.originalName || baseName(trashName);
    const originalDir = trimDirPath(parentDirOf(meta.originalPath || originalName));

    // 原目录还在吗？不在就落根目录 —— 宁可换个位置也不能「还原失败」
    let targetDir = originalDir;
    let dirNote = '';
    try {
      await getDirectoryHandleByPath(state.dirHandle, originalDir);
    } catch (e) {
      targetDir = '';
      dirNote = '（原目录「' + (originalDir || '根目录') + '」已不存在，已还原到根目录）';
    }

    // 同名冲突：列表里有没有 + 磁盘上有没有，两者都要判（列表只是索引，磁盘才是事实）
    let restoreName = '';
    for (let seq = 1; seq <= 999; seq++) {
      const candidate = buildRestoreName(originalName, seq);
      const candidatePath = joinDirName(targetDir, candidate);
      const listClash = (state.files || []).some(function (f) { return f.path === candidatePath; }) ||
        (state.folders || []).some(function (d) { return d === candidatePath; });
      if (listClash) continue;
      let diskExists = false;
      try {
        const dirHandle = await getDirectoryHandleByPath(state.dirHandle, targetDir);
        await dirHandle.getFileHandle(candidate);
        diskExists = true;
      } catch (e) {
        diskExists = false;
      }
      if (diskExists) continue;
      restoreName = candidate;
      break;
    }
    if (!restoreName) {
      toast('还原失败：目标目录下同名文件过多');
      return false;
    }

    const res = await moveEntryOnDisk(state.dirHandle, TRASH_DIR, trashName, targetDir, restoreName);
    if (!res.ok) {
      toast('还原失败：' + describeDiskReason(res.reason));
      return false;
    }

    // 索引里摘掉这一条
    if (idx.entries[trashName]) {
      delete idx.entries[trashName];
      if (!(await writeTrashIndex(state.dirHandle, idx.entries))) {
        console.warn('[Markdown Viewer] 还原后清理回收站索引失败');
      }
    }

    // 回文档列表（只有可打开的类型才进列表；其它类型只回磁盘）
    const restoredPath = joinDirName(targetDir, restoreName);
    let listed = false;
    if (isSupportedFile(restoreName)) {
      try {
        const dirHandle = await getDirectoryHandleByPath(state.dirHandle, targetDir);
        const fileHandle = await dirHandle.getFileHandle(restoreName);
        const file = await fileHandle.getFile();
        state.files.push({ path: restoredPath, name: restoreName, file: file });
        sortWorkspaceFiles();
        listed = true;
      } catch (e) {
        console.warn('[Markdown Viewer] 还原后读取文件失败', e);
      }
    }
    if (targetDir) state.expandedFolders.add(targetDir);
    saveExpandedFolders();
    renderTree();
    await refreshTrashEntries();
    if (state.trashView) renderTrashPanel();
    toast('已还原「' + originalName + '」→ ' + (restoredPath || '根目录') + dirNote +
      (listed ? '' : '（该类型不进入文档列表，文件已回到磁盘）'));
    return true;
  }

  // 清空回收站 = **不可恢复**：调用方必须先过「两步放弃」（§6.24 口径，不用 window.confirm）。
  // 这里只负责「真的删」，不负责确认 —— 确认状态放在 UI 层（bindTrashEvents）。
  async function emptyTrash() {
    if (!state.dirHandle || state.dirReadOnly) {
      toast('快照模式无法清空回收站：请用「打开文件夹」重新授权后再试');
      return false;
    }
    const listing = await listTrashEntries(state.dirHandle);
    const count = listing.entries.length;
    try {
      await state.dirHandle.removeEntry(TRASH_DIR, { recursive: true });
    } catch (e) {
      if (e && e.name === 'NotFoundError') {
        // 已经被别处删掉了：当成成功，只把列表清空
        state.trashEntries = [];
        renderTrashPanel();
        toast('回收站本来就是空的');
        return true;
      }
      toast('清空回收站失败：' + (e && e.message ? e.message : '未知错误'));
      return false;
    }
    state.trashEntries = [];
    renderTrashPanel();
    toast('已清空回收站（永久删除 ' + count + ' 个文件）');
    return true;
  }
  function renderTree() {
    const container = document.getElementById('file-tree');
    const searchResultsEl = document.getElementById('search-results');
    const emptyTip = document.getElementById('empty-tip');
    // 回收站页签下 #file-count 显示的是「N 项」（renderTrashPanel 写的）：
    // 这里若再按文件数覆盖，切到回收站后计数会显示成「N 个文件」，与面板内容对不上。
    const countEl = state.trashView ? null : document.getElementById('file-count');

    // 全文搜索：有（可能为空）行级结果时渲染搜索结果面板
    const inContentResults = state.searchMode === 'content' && state.contentSearchResults !== null;
    if (inContentResults) {
      container.hidden = true;
      emptyTip.style.display = 'none';
      searchResultsEl.hidden = false;
      renderSearchResults(state.contentSearchResults || []);
      const n = state.contentSearchResults.length;
      // 额外标出其中的标题命中数，让「标题也参与搜索」一眼可见
      const headingCount = state.contentSearchResults.filter(function (r) { return r.isHeading; }).length;
      const headingTip = headingCount ? '（含 ' + headingCount + ' 条标题）' : '';
      if (countEl) {
        countEl.textContent = n
          ? (state.contentSearchTruncated ? n + '+ 条结果' : n + ' 条结果') + headingTip
          : '';
      }
      return;
    }

    container.hidden = false;
    searchResultsEl.hidden = true;

    const filtered = state.search
      ? state.files.filter(function (f) {
          return f.path.toLowerCase().includes(state.search.toLowerCase());
        })
      : state.files;

    // 搜索时不铺空目录：搜索结果里冒出「没命中的空文件夹」会让人以为它命中了。
    const extraFolders = state.search ? [] : (state.folders || []);
    const hasAnyNode = filtered.length > 0 || extraFolders.length > 0;

    if (countEl) countEl.textContent = filtered.length ? filtered.length + ' 个文件' : '';
    if (!hasAnyNode) {
      container.innerHTML = '';
      emptyTip.style.display = '';
      return;
    }
    emptyTip.style.display = 'none';
    expandAncestors(state.currentPath);
    container.innerHTML = renderNode(buildTree(filtered, extraFolders), '');
  }

  // 行片段高亮：从原始行文本切窗口（约 80 字符），再按位置分别转义并包裹 <mark>
  function buildSearchSnippet(text, keyword) {
    const lower = text.toLowerCase();
    const kwLower = keyword.toLowerCase();
    if (!kwLower || !lower.includes(kwLower)) {
      const short = text.length > 120 ? text.slice(0, 120) + '…' : text;
      return escapeHtml(short);
    }
    const firstIdx = lower.indexOf(kwLower);
    let start = Math.max(0, firstIdx - 28);
    let end = Math.min(text.length, firstIdx + kwLower.length + 52);
    if (start > 0) end = Math.max(end, start + 80);
    let html = '';
    if (start > 0) html += '…';
    let pos = start;
    let idx = lower.indexOf(kwLower, pos);
    while (idx >= 0 && idx < end) {
      html += escapeHtml(text.slice(pos, idx));
      html += '<mark class="search-hit">' + escapeHtml(text.slice(idx, idx + kwLower.length)) + '</mark>';
      pos = idx + kwLower.length;
      idx = lower.indexOf(kwLower, pos);
    }
    html += escapeHtml(text.slice(pos, end));
    if (end < text.length) html += '…';
    return html;
  }

  // === SEARCH_DIR_TREE_BEGIN ===
  // 把「按文件分组后的搜索结果」再按**目录**归类成一棵树（v1.1.23）。
  //
  // 为什么要这一步：以前是平铺的文件组，目录只作为文件名右侧的小字标注，
  // 几十个文件时完全看不出结构。现在按 path 的目录前缀建树，逐级嵌套，
  // 与左侧文件树的观感一致。
  //
  // 节点结构：{ name, path, dirs: [], files: [] }
  //   path 是「目录前缀」，统一带结尾斜杠（根目录为 ''），用作展开状态的 key。
  //   dirs 按名称排序（目录稳定可预期）；files 保持结果原有顺序（用户更关心命中先后）。
  //
  // 纯函数（不碰 DOM），可在 Node 里直接断言。
  function buildSearchDirTree(groups) {
    const root = { name: '', path: '', dirs: [], files: [] };
    const dirIndex = { '': root };

    // 按需创建某一级目录节点，返回它的节点
    function ensureDir(segments) {
      let node = root;
      let prefix = '';
      for (let i = 0; i < segments.length; i++) {
        prefix += segments[i] + '/';
        let child = dirIndex[prefix];
        if (!child) {
          child = { name: segments[i], path: prefix, dirs: [], files: [] };
          dirIndex[prefix] = child;
          node.dirs.push(child);
        }
        node = child;
      }
      return node;
    }

    groups.forEach(function (g) {
      // 目录前缀：去掉路径最后一段（文件名）。'a/b/c.md' → ['a','b']
      const slash = g.path.lastIndexOf('/');
      const dirPart = slash >= 0 ? g.path.slice(0, slash) : '';
      const segments = dirPart ? dirPart.split('/') : [];
      ensureDir(segments).files.push(g);
    });

    // 目录按名称排序（同级），保证每次渲染顺序稳定
    (function sortDirs(node) {
      node.dirs.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); });
      node.dirs.forEach(sortDirs);
    })(root);

    return root;
  }

  // 统计某个目录节点下的命中总数（递归），显示在目录头上
  function countSearchDirHits(node) {
    let n = 0;
    node.files.forEach(function (f) { n += f.items.length; });
    node.dirs.forEach(function (d) { n += countSearchDirHits(d); });
    return n;
  }
  // === SEARCH_DIR_TREE_END ===

  // 渲染全文搜索行级结果：**按目录归类**（目录 → 文件 → 命中行），文件与命中的折叠状态见 state
  // 注意：搜索结果每次（继续输入、跳转、打开文件等）都会整块重建 innerHTML，
  // 所以展开状态存放在 state.searchCollapsedDirs / state.searchExpandedFiles 里，渲染时按它决定。
  function renderSearchResults(results) {
    const el = document.getElementById('search-results');
    if (!el) return;
    if (!results || results.length === 0) {
      el.innerHTML = '<div class="search-empty">未找到匹配内容</div>';
      return;
    }
    const keyword = (state.search || '').toLowerCase();

    // 第一步：按文件分组（key 用完整 path，避免不同目录下的同名文件被并成一组）
    const groups = [];
    const groupIndex = {};
    results.forEach(function (r) {
      let g = groupIndex[r.path];
      if (!g) {
        g = { path: r.path, name: r.name, items: [] };
        groupIndex[r.path] = g;
        groups.push(g);
      }
      g.items.push(r);
    });

    // 第二步：按目录建树，然后递归渲染
    const tree = buildSearchDirTree(groups);

    // 渲染「一个文件」：组标题 + 命中行（与原实现一致，只是不再带目录小字）
    function renderFileGroup(g) {
      const open = state.searchExpandedFiles.has(g.path);
      let itemsHtml = '';
      g.items.forEach(function (r) {
        const crumb = r.breadcrumbs && r.breadcrumbs.length
          ? r.breadcrumbs.join(' / ')
          : '（无标题）';
        // 标题命中：给个「标题」小标签 + 缩进层级，便于和正文命中区分开
        // （同一个关键词常常标题和正文各命中一次，只靠行号分不出来）
        const hitBadge = r.isHeading
          ? '<span class="search-result-kind">标题 H' + (r.headingLevel || 1) + '</span>'
          : '';
        itemsHtml += '<div class="search-result' + (r.isHeading ? ' is-heading' : '') +
          '" data-path="' + escapeHtml(r.path) + '" data-line="' + r.lineIndex + '">' +
          '<div class="search-result-head">' +
            '<span class="search-result-heading">' + (r.isHeading ? '🏷️' : '📑') + ' ' + escapeHtml(crumb) + '</span>' +
            hitBadge +
            '<span class="search-result-line">L' + r.lineNumber + '</span>' +
          '</div>' +
          '<div class="search-result-snippet">' + buildSearchSnippet(r.text, keyword) + '</div>' +
        '</div>';
      });
      return '<div class="search-group' + (open ? ' open' : '') + '" data-path="' + escapeHtml(g.path) + '">' +
        '<div class="search-group-header" title="点击展开 / 收起此文件的匹配行">' +
          '<span class="search-group-name">📄 ' + escapeHtml(g.name || g.path) + '</span>' +
          '<span class="search-group-arrow">' + (open ? '▾' : '▸') + '</span>' +
          '<span class="search-group-count">' + g.items.length + '</span>' +
        '</div>' +
        '<div class="search-group-items"' + (open ? '' : ' style="display:none"') + '>' + itemsHtml + '</div>' +
      '</div>';
    }

    // 渲染一个目录节点：目录头 + （子树目录 / 直接子文件）
    // 目录默认**展开**，只有 state.searchCollapsedDirs 里登记过的才是收起的。
    function renderDir(node, isRoot) {
      // 根目录本身不画头，直接铺开它的子目录与文件（工作区根下常常有文件）
      if (isRoot) {
        let inner = '';
        node.dirs.forEach(function (d) { inner += renderDir(d, false); });
        node.files.forEach(function (g) { inner += renderFileGroup(g); });
        return inner;
      }
      const collapsed = state.searchCollapsedDirs.has(node.path);
      const hits = countSearchDirHits(node);
      let inner = '';
      node.dirs.forEach(function (d) { inner += renderDir(d, false); });
      node.files.forEach(function (g) { inner += renderFileGroup(g); });
      return '<div class="search-dir' + (collapsed ? ' collapsed' : '') + '" data-dir="' + escapeHtml(node.path) + '">' +
        '<div class="search-dir-header" title="点击展开 / 收起此目录下的搜索结果">' +
          '<span class="search-dir-arrow">' + (collapsed ? '▸' : '▾') + '</span>' +
          '<span class="search-dir-name">📁 ' + escapeHtml(node.name) + '</span>' +
          '<span class="search-dir-count">' + hits + '</span>' +
        '</div>' +
        '<div class="search-dir-items"' + (collapsed ? ' style="display:none"' : '') + '>' + inner + '</div>' +
      '</div>';
    }

    el.innerHTML = renderDir(tree, true);
  }

  const CONTENT_SEARCH_MAX_RESULTS = 1000; // 全文搜索结果上限

  // 读取文件文本（优先命中缓存；缓存按 lastModified/size 校验）
  async function readSearchFileText(item) {
    if (item.path === state.currentPath && state.currentText != null) {
      return { text: state.currentText, isFresh: true };
    }
    const cache = state.searchTextCache[item.path];
    const file = await getFreshFile(item);
    if (file && cache &&
        file.lastModified === cache.lastModified &&
        file.size === cache.size) {
      return { text: cache.text, isFresh: false };
    }
    const text = await readFileText(file);
    if (file) {
      state.searchTextCache[item.path] = { lastModified: file.lastModified, size: file.size, text: text };
    }
    return { text: text, isFresh: false };
  }

  // ---------- 全文搜索：单文件行扫描 ----------
  // 抽成纯函数（只依赖入参 lines / keyword，不碰文件系统与 DOM），便于脱离浏览器直接测试。
  // lines 必须是已把行尾归一化为 \n 之后的行数组。
  // limit 用于限制本次最多收集多少条（配合全局结果上限做提前退出），0 / 不传表示不限。
  // === SEARCH_SCAN_BEGIN ===
  function collectLineMatches(lines, keyword, limit) {
    const results = [];
    const headingStack = [];   // { level, text }，用于给出「所属标题」面包屑
    let inFence = false;       // 是否在代码围栏内
    for (let li = 0; li < lines.length; li++) {
      if (limit && results.length >= limit) break;
      const trimmed = String(lines[li] == null ? '' : lines[li]).trim();
      // 跟踪代码围栏：围栏内的 # 只是代码里的井号，不能当标题。
      // 用 matchFenceLine 而不是 startsWith('```')：先 trim 虽然能兼容缩进围栏，
      // 但**引用块内的围栏**（"> ```bash"）trim 后仍以 > 开头，会被漏掉，
      // 于是这类围栏里的 "# 注释" 会被当成标题、污染面包屑
      if (matchFenceLine(trimmed)) {
        inFence = !inFence;
        continue;
      }
      let isHeading = false;
      let headingLevel = 0;
      if (!inFence) {
        const hm = trimmed.match(/^(#{1,6})\s+(.*)$/);
        if (hm) {
          const level = hm[1].length;
          while (headingStack.length && headingStack[headingStack.length - 1].level >= level) {
            headingStack.pop();
          }
          headingStack.push({ level: level, text: hm[2].trim() });
          isHeading = true;
          headingLevel = level;
          // 这里**不能** continue：标题行自身也是搜索目标。
          // 早先命中标题后直接 continue，标题永远走不到下面的关键词匹配，
          // 于是搜索只能命中正文，看起来像「不支持搜标题」。
          // 标题的 breadcrumbs 用「含自身」的栈是正确的——跳转到该行后，
          // 这个标题就是它所在的章节。
        }
      }
      if (!trimmed.toLowerCase().includes(keyword)) continue;
      results.push({
        lineIndex: li,
        lineNumber: li + 1,
        text: trimmed,
        isHeading: isHeading,
        headingLevel: headingLevel,
        heading: headingStack.length ? headingStack[headingStack.length - 1].text : '',
        breadcrumbs: headingStack.map(function (h) { return h.text; })
      });
    }
    return results;
  }
  // === SEARCH_SCAN_END ===

  async function performContentSearch(query) {
    const keyword = (query || '').toLowerCase();
    const seq = ++state.searchReqSeq;
    if (!keyword) {
      state.contentSearchResults = null;
      renderTree();
      return;
    }
    const results = [];
    let truncated = false;

    for (const item of state.files) {
      // 回收站（v1.1.42）：已删除的内容不参与搜索（索引层已过滤，这里双保险）
      if (isTrashPath(item.path)) continue;
      if (results.length >= CONTENT_SEARCH_MAX_RESULTS) { truncated = true; break; }
      let text;
      try {
        const r = await readSearchFileText(item);
        text = (r.text || '').replace(/\r\n/g, '\n');
      } catch (e) {
        // 忽略无法读取的文件
        continue;
      }
      if (seq !== state.searchReqSeq) return; // 已有更新的搜索请求

      // 把行扫描交给纯函数；limit 传剩余额度，命中上限时不再白扫剩下的行
      const hits = collectLineMatches(text.split('\n'), keyword, CONTENT_SEARCH_MAX_RESULTS - results.length);
      for (let k = 0; k < hits.length; k++) {
        const h = hits[k];
        results.push({
          path: item.path,
          name: item.name,
          lineIndex: h.lineIndex,
          lineNumber: h.lineNumber,
          text: h.text,
          isHeading: h.isHeading,
          headingLevel: h.headingLevel,
          heading: h.heading,
          breadcrumbs: h.breadcrumbs
        });
      }
      // 读满上限即标记截断（与原逐条 push 后判定的行为一致）
      if (results.length >= CONTENT_SEARCH_MAX_RESULTS) truncated = true;
      if (seq !== state.searchReqSeq) return;
    }
    if (seq !== state.searchReqSeq) return;

    state.contentSearchResults = results;
    state.contentSearchTruncated = truncated;
    if (state.sidebarTab !== 'files') setSidebarTab('files');
    renderTree();
  }


  // 把当前文件的所有祖先目录标记为展开，保证打开文件后其在树中可见
  function expandAncestors(path) {
    if (!path) return;
    const parts = path.split('/');
    parts.pop(); // 去掉文件名
    let p = '';
    parts.forEach(function (part) {
      p = p ? p + '/' + part : part;
      if (p) state.expandedFolders.add(p);
    });
  }

  function renderNode(node, prefix) {
    let html = '<ul class="tree">';
    node.children.forEach(function (child) {
      const childPath = prefix ? prefix + '/' + child.name : child.name;
      const childHtml = renderNode(child, childPath);
      // 子目录默认收起，仅当用户展开过（或在 state.expandedFolders 中）才展开
      const collapsed = !state.expandedFolders.has(childPath);
      html += '<li>' +
        '<div class="folder-label" data-folder-path="' + escapeHtml(childPath) + '" title="点击折叠/展开">📁 ' + escapeHtml(child.name) + '</div>' +
        '<div class="folder-children"' + (collapsed ? ' style="display:none"' : '') + '>' + childHtml + '</div>' +
      '</li>';
    });
    node.files.forEach(function (f) {
      const active = f.path === state.currentPath ? ' active' : '';
      // 按文件类型显示图标；file-icons.js 未加载时回退为通用文档 emoji
      const icon = (typeof window.MD_FILE_ICON_HTML === 'function')
        ? window.MD_FILE_ICON_HTML(f.name)
        : '📄';
      html += '<li>' +
        '<div class="file-item' + active + '" data-path="' + escapeHtml(f.path) + '">' +
          '<span class="file-icon">' + icon + '</span>' +
          '<span class="file-name">' + escapeHtml(f.name) + '</span>' +
        '</div>' +
      '</li>';
    });
    html += '</ul>';
    return html;
  }

  // ---------- 侧边栏：文档列表 + 当前大纲 ----------
  function renderOutline() {
    const container = document.getElementById('outline-tree');
    if (!container) return;
    const headings = document.querySelectorAll('#markdown-body h1, #markdown-body h2, #markdown-body h3, #markdown-body h4, #markdown-body h5, #markdown-body h6');
    let html = '';
    headings.forEach(function (h) {
      const level = parseInt(h.tagName.charAt(1), 10);
      const id = h.id;
      const text = h.textContent || '';
      html += '<div class="outline-item" data-target="' + escapeHtml(id) + '" style="padding-left:' + (level * 12) + 'px">' + escapeHtml(text) + '</div>';
    });
    container.innerHTML = html || '<div class="empty-tip">当前文档没有标题</div>';
    // 大纲跟随阅读位置：重建 DOM 后立刻按当前滚动位置高亮一次，并确保滚动监听已挂上
    // （监听只挂一次；切到「当前大纲」页签、正文重渲染都会走到这里）
    bindOutlineSpy();
    scheduleOutlineActiveUpdate();
  }

  // 侧栏页签（v1.1.42 起三个：文档列表 / 当前大纲 / 回收站）。
  // 三块 panel 的显隐、标题与 page 状态必须**一起**切 —— 漏一个就会出现「两个 panel 都显示」或
  // 「切过去了但什么都没有」，所以这是唯一入口（bindSidebarMenuEvents 的通用 .sidebar-tab 循环也走这里）。
  function setSidebarTab(tab) {
    state.sidebarTab = tab;
    state.trashView = tab === 'trash';
    const filesPanel = document.getElementById('files-panel');
    const outlinePanel = document.getElementById('outline-panel');
    const trashPanel = document.getElementById('trash-panel');
    const title = document.getElementById('sidebar-title');
    document.querySelectorAll('.sidebar-tab').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-sidebar-tab') === tab);
    });
    if (filesPanel) filesPanel.hidden = tab !== 'files';
    if (outlinePanel) outlinePanel.hidden = tab !== 'outline';
    if (trashPanel) trashPanel.hidden = tab !== 'trash';
    if (title) title.textContent = tab === 'files' ? '文档列表' : (tab === 'outline' ? '当前大纲' : '回收站');
    if (tab === 'outline') renderOutline();
    // 切回文档列表要重画一次：回收站面板会改写 #file-count（「N 项」），
    // 不重画的话 n 个文件会一直显示成「N 项」。
    if (tab === 'files') renderTree();
    // 回收站是用**磁盘**当事实来源：每次切进来都重读一遍（可能被别的窗口/手改过）
    if (tab === 'trash') refreshTrashEntries().then(renderTrashPanel);
  }

  function updateSidebarHandle() {
    const handle = document.getElementById('sidebar-toggle-handle');
    if (handle) handle.textContent = state.sidebarCollapsed ? '▶' : '◀';
  }

  function toggleSidebar() {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    document.body.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
    updateSidebarHandle();
    try {
      localStorage.setItem('markdown-viewer-sidebar-collapsed', state.sidebarCollapsed ? '1' : '0');
    } catch (e) {
      // ignore
    }
  }

  function loadSidebarState() {
    try {
      state.sidebarCollapsed = localStorage.getItem('markdown-viewer-sidebar-collapsed') === '1';
    } catch (e) {
      // ignore
    }
    document.body.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
    updateSidebarHandle();
  }

  function updateToolbarHandle() {
    const handle = document.getElementById('toolbar-expand-handle');
    if (handle) handle.hidden = !state.toolbarCollapsed;
  }

  function toggleToolbar() {
    state.toolbarCollapsed = !state.toolbarCollapsed;
    document.body.classList.toggle('toolbar-collapsed', state.toolbarCollapsed);
    updateToolbarHandle();
    try {
      localStorage.setItem('markdown-viewer-toolbar-collapsed', state.toolbarCollapsed ? '1' : '0');
    } catch (e) {
      // ignore
    }
  }

  function loadToolbarState() {
    try {
      state.toolbarCollapsed = localStorage.getItem('markdown-viewer-toolbar-collapsed') === '1';
    } catch (e) {
      // ignore
    }
    document.body.classList.toggle('toolbar-collapsed', state.toolbarCollapsed);
    updateToolbarHandle();
  }

  // ---------- 阅读现场：会话恢复 / 侧栏宽度 / 目录展开态（v1.1.25） ----------
  // 三份数据都放 localStorage：它们只有几百字节，是「设置级」数据，且必须在启动时**同步**可用
  // （IndexedDB 是异步的，会让「恢复上次读到的位置」晚一拍、先闪一下页首）。
  const READING_STATE_KEY = 'markdown-viewer-reading-state';
  const READING_STATE_MAX_FILES = 40;   // 只记最近读过的 40 篇，避免长年累积
  const SIDEBAR_WIDTH_KEY = 'markdown-viewer-sidebar-width';
  const EXPANDED_FOLDERS_KEY = 'markdown-viewer-expanded-folders';
  const EXPANDED_FOLDERS_MAX = 500;     // 超大目录树也不至于把 localStorage 写爆
  const SIDEBAR_WIDTH_MIN = 200;
  const SIDEBAR_WIDTH_MAX = 560;
  const SIDEBAR_WIDTH_DEFAULT = 300;

  // 滚动位置一律夹取后再用：坏数据（负数 / 天文数字 / NaN）会把页面推到看不见的地方
  function sanitizeScrollTop(value) {
    const n = Number(value);
    if (!isFinite(n) || n <= 0) return 0;
    return Math.round(Math.min(n, 10000000));
  }

  function loadReadingState() {
    state.readingState.lastPath = null;
    state.readingState.scrollByPath = {};
    let parsed = null;
    try {
      parsed = JSON.parse(localStorage.getItem(READING_STATE_KEY) || 'null');
    } catch (e) {
      parsed = null;   // 坏数据直接丢弃：宁可没有阅读现场，也不要因为一段脏 JSON 起不来
    }
    if (!parsed || typeof parsed !== 'object') return;
    if (typeof parsed.lastPath === 'string' && parsed.lastPath) {
      state.readingState.lastPath = parsed.lastPath;
    }
    const scrollByPath = parsed.scrollByPath;
    if (scrollByPath && typeof scrollByPath === 'object') {
      Object.keys(scrollByPath).forEach(function (path) {
        if (typeof path !== 'string' || !path) return;
        state.readingState.scrollByPath[path] = sanitizeScrollTop(scrollByPath[path]);
      });
    }
  }

  function saveReadingState() {
    const snapshot = { lastPath: state.readingState.lastPath || null, scrollByPath: {} };
    // 对象 key 保持插入顺序，超出上限就丢掉最早写进去的那几篇
    const keep = Object.keys(state.readingState.scrollByPath).slice(-READING_STATE_MAX_FILES);
    keep.forEach(function (path) {
      snapshot.scrollByPath[path] = state.readingState.scrollByPath[path];
    });
    state.readingState.scrollByPath = snapshot.scrollByPath;
    try {
      localStorage.setItem(READING_STATE_KEY, JSON.stringify(snapshot));
    } catch (e) {
      // ignore（隐私模式 / 配额满：功能降级，但不影响阅读）
    }
  }

  // 记录「当前文档读到哪里」。正文区 .content 是主滚动容器，window 在个别场景（整页撑高）也会滚，
  // 取两者较大值即可（与 scrollToSourceLine 的口径一致）。
  function rememberCurrentReadingPosition() {
    if (!state.currentPath) return;
    const contentEl = document.querySelector('.content');
    const contentTop = contentEl ? contentEl.scrollTop : 0;
    const winTop = window.scrollY || document.documentElement.scrollTop || 0;
    const top = Math.max(contentTop, winTop);
    if (top > 0) state.readingState.scrollByPath[state.currentPath] = sanitizeScrollTop(top);
    state.readingState.lastPath = state.currentPath;
  }

  function restoreReadingPositionFor(path) {
    const top = path ? state.readingState.scrollByPath[path] : 0;
    if (!top) return;
    const contentEl = document.querySelector('.content');
    if (contentEl) contentEl.scrollTop = top;
    window.scrollTo(0, top);   // 兜底：window 滚动的情形（contentEl 没有可滚内容时它才是滚动的那个）
    scheduleOutlineActiveUpdate();
  }

  // 启动时恢复上次读到的文档。必须在 restoreDefaultDirectory() 之后调用（那时 state.files 才有内容）。
  // ?open= 入口优先：它是「用户明确要看这篇」，不能被上次的阅读现场抢走。
  async function restoreLastSessionDocument() {
    if (typeof readStartupOpenRequest === 'function' && readStartupOpenRequest()) return;
    const path = state.readingState.lastPath;
    if (!path) return;
    if (state.currentPath === path) return;      // 已经打开了，不重复渲染
    const item = state.files.find(function (f) { return f.path === path; });
    if (!item) {
      // 文档被删除 / 改名 / 换了工作区：清掉记忆，否则每次启动都白找一次
      state.readingState.lastPath = null;
      delete state.readingState.scrollByPath[path];
      saveReadingState();
      return;
    }
    await openFile(item);
  }

  // ---------- 工作区根路径（v1.1.47） ----------
  // 存在 localStorage 而不是 state.settings：它是「这个工作区在哪」的事实，不是阅读偏好，
  // 且必须启动时**同步**可用（菜单文案在第一次右键时就要对）。
  // 校验 / 规范化只在 normalizeWorkspaceRoot() 一处（10-core-util.js），这里只管读写。
  function loadWorkspaceRoot() {
    let raw = null;
    try {
      raw = localStorage.getItem(WORKSPACE_ROOT_KEY);
    } catch (e) {
      raw = null;
    }
    state.workspaceRoot = normalizeWorkspaceRoot(raw);
    return state.workspaceRoot;
  }

  function saveWorkspaceRoot(raw) {
    const value = normalizeWorkspaceRoot(raw);
    state.workspaceRoot = value;
    try {
      if (value) localStorage.setItem(WORKSPACE_ROOT_KEY, value);
      else localStorage.removeItem(WORKSPACE_ROOT_KEY);
    } catch (e) {
      // ignore（隐私模式 / 配额满：本次仍生效，只是刷新后丢）
    }
    return value;
  }

  // 从 ?root=<系统绝对路径> 读出启动时带入的根路径（用于做快捷方式）。
  // 与 ?open= 同口径：参数可能被百分号编码，解码失败就按原样用。
  function readStartupRootRequest() {
    const m = /[?&]root=([^&]*)/.exec(location.search || '');
    if (!m) return '';
    let value = m[1];
    try { value = decodeURIComponent(value); } catch (err) { /* 保留原样 */ }
    return normalizeWorkspaceRoot(value);
  }

  // ---------- 系统原生文件夹选择器（v1.1.47，BUG.md BUG-02） ----------
  // 为什么要服务器帮忙：浏览器没有「取得所选目录系统路径」的 API（句柄只有 name，
  // webkitRelativePath 也只有相对路径），所以只能请**浏览器之外**的进程在自己的桌面
  // 会话里弹一次系统原生文件夹对话框 —— 落点就是本项目自带的 serve.py
  // （`POST /api/choose-dir`，三条限制见 serve.py 顶部注释）。
  // 前端这一侧只做三件事：取一次性 token → POST 请求 → 把结果交回 saveWorkspaceRoot()。
  // **任何失败都只提示、不抛错**：没有服务器（file://）、缺 zenity、超时、用户取消
  // 一律退回「手动填写」，绝不能因为弹窗失败就阻断打开目录流程（§6.27 同款口径）。
  const WORKSPACE_PICK_HEADER = 'X-MD-Chooser';
  // 客户端超时要比服务端的 MD_DIR_CHOOSER_TIMEOUT（默认 180s）长一档：
  // 先让服务器自己收摊（它负责杀掉对话框进程），客户端只兜「服务器整个不见了」。
  const WORKSPACE_PICK_CLIENT_TIMEOUT = 200000;

  // 有没有「能弹系统对话框的本地服务器」：file:// 直接打开时必然没有。
  // 不要用 location.hostname 判断 —— 用户可能换端口或用反向代理，协议才是可靠判据。
  function workspacePickerAvailable() {
    return location.protocol !== 'file:';
  }

  // 失败原因 → 一句人话（**唯一**措辞出口，别在调用点各写一份）。
  // 返回 { message, retryable }：retryable=false = 这条路在你机器上走不通，请手填。
  function describeWorkspacePickFailure(reason) {
    const why = String(reason || 'failed');
    if (why === 'file-protocol') {
      return { message: '以 file:// 直接打开时没有本地服务器，无法弹出系统目录对话框；请手动填写路径', retryable: false };
    }
    if (why === 'no-server' || why === 'offline') {
      return { message: '没连上本地服务器（serve.py），无法弹出系统目录对话框；请用 python serve.py 打开本页，或手动填写路径', retryable: false };
    }
    if (why === 'forbidden') {
      return { message: '本地服务器拒绝了这次请求（该接口只对本机页面开放）；请手动填写路径', retryable: false };
    }
    if (why === 'no-zenity') {
      return { message: 'Linux 上缺少 zenity（系统对话框工具），无法弹出选择框；请手动填写路径', retryable: false };
    }
    if (why === 'unsupported-platform') {
      return { message: '当前操作系统没有可用的系统目录对话框；请手动填写路径', retryable: false };
    }
    if (why === 'timeout') {
      return { message: '系统目录对话框长时间没有操作，已放弃等待；可重试，或直接手动填写路径', retryable: true };
    }
    if (why === 'busy') {
      return { message: '已经有一个目录对话框开着，请先在那边选完再点', retryable: true };
    }
    if (why === 'bad-token') {
      return { message: '会话令牌失效（可能刷新过页面），请重试一次', retryable: true };
    }
    if (why === 'cancelled') {
      // 用户主动取消：**什么都不改**（不写值也不清值），由调用方静默处理、不弹提示
      return { message: '', retryable: true };
    }
    return { message: '没能弹出系统目录对话框（' + why + '）；请手动填写路径', retryable: true };
  }

  // 带超时的 fetch：服务器整个挂掉时 fetch 会一直挂着，界面看起来就是「点了没反应」。
  function fetchWithTimeout(url, options, timeoutMs) {
    const ms = timeoutMs || WORKSPACE_PICK_CLIENT_TIMEOUT;
    if (typeof AbortController !== 'function') return fetch(url, options);
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, ms);
    const opts = Object.assign({}, options || {}, { signal: controller.signal });
    return fetch(url, opts).then(function (resp) {
      clearTimeout(timer);
      return resp;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  // 请求头只在一处拼：这个自定义头会让跨站请求先触发 CORS 预检，
  // 而 serve.py 不回应预检 —— 等于在浏览器层面就断掉了「任意网页弹本机对话框」。
  function getWorkspacePickHeaders() {
    const headers = {};
    headers[WORKSPACE_PICK_HEADER] = '1';
    return headers;
  }

  // 取一次性 token（用掉即废，所以每次点按钮都重新取）。
  function readWorkspacePickToken() {
    return fetchWithTimeout('/api/session-token', {
      method: 'GET',
      headers: getWorkspacePickHeaders(),
      credentials: 'same-origin',
      cache: 'no-store'
    }, WORKSPACE_PICK_CLIENT_TIMEOUT).then(function (resp) {
      if (!resp.ok) throw new Error(resp.status === 403 ? 'forbidden' : 'no-server');
      return resp.json();
    }).then(function (data) {
      return data && data.token ? String(data.token) : null;
    });
  }

  // 请求服务器弹一次系统原生文件夹对话框。
  // 返回 Promise<{ ok, path, reason, message, retryable }>；**永不 reject**（调用方只需 then）。
  // opts.initial 只是「希望对话框从哪起步」的建议值：前端并不知道系统路径，
  // 只能把已有的根路径带上；服务端拿不到就退回「上次选择」。
  function requestWorkspaceRootPick(opts) {
    const o = opts || {};
    const failWith = function (reason) {
      const fail = describeWorkspacePickFailure(reason);
      return { ok: false, path: '', reason: reason, message: fail.message, retryable: fail.retryable };
    };
    if (!workspacePickerAvailable()) return Promise.resolve(failWith('file-protocol'));
    const initial = normalizeWorkspaceRoot(o.initial == null ? state.workspaceRoot : o.initial);
    return readWorkspacePickToken().then(function (token) {
      if (!token) return failWith('bad-token');
      return fetchWithTimeout('/api/choose-dir', {
        method: 'POST',
        headers: Object.assign(getWorkspacePickHeaders(), {
          'Content-Type': 'application/json; charset=utf-8'
        }),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({ token: token, initial: initial })
      }, WORKSPACE_PICK_CLIENT_TIMEOUT).then(function (resp) {
        if (resp.status === 403) return failWith('forbidden');
        if (!resp.ok) return failWith('failed');
        return resp.json();
      }).then(function (data) {
        if (!data || data.ok !== true) return failWith((data && data.reason) || 'failed');
        const path = normalizeWorkspaceRoot(data.path);
        if (!path) return failWith('failed');
        return { ok: true, path: path, reason: 'picked', message: '', retryable: false };
      });
    }, function (err) {
      // 网络层失败（服务器没起 / 被中断）：按「没有服务器」处理，静默退回手输
      return failWith(err && err.name === 'AbortError' ? 'timeout' : 'no-server');
    });
  }

  // ---------- 侧栏宽度（拖拽条） ----------
  function clampSidebarWidth(width) {
    const n = Number(width);
    if (!isFinite(n) || n <= 0) return SIDEBAR_WIDTH_DEFAULT;
    return Math.round(Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, n)));
  }

  function applySidebarWidth(width) {
    const w = clampSidebarWidth(width);
    state.sidebarWidth = w;
    // 只写一个 CSS 变量：.sidebar 的 width 由它决定，收起态等其它规则都不用改
    document.documentElement.style.setProperty('--sidebar-width', w + 'px');
    return w;
  }

  function loadSidebarWidth() {
    let raw = null;
    try {
      raw = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    } catch (e) {
      raw = null;
    }
    // 注意 Number(null) 是 0、Number('') 也是 0 —— 必须显式判「没存过」，否则默认值会被夹成下限
    applySidebarWidth(raw == null || raw === '' ? SIDEBAR_WIDTH_DEFAULT : raw);
  }

  function saveSidebarWidth(width) {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clampSidebarWidth(width)));
    } catch (e) {
      // ignore
    }
  }

  // ---------- 目录展开态持久化 ----------
  // state.expandedFolders 原本只在内存里，刷新页面后整棵树回到全收起（几百个目录要点开一遍）。
  function loadExpandedFolders() {
    let parsed = null;
    try {
      parsed = JSON.parse(localStorage.getItem(EXPANDED_FOLDERS_KEY) || 'null');
    } catch (e) {
      parsed = null;
    }
    if (!Array.isArray(parsed)) return;
    parsed.slice(0, EXPANDED_FOLDERS_MAX).forEach(function (path) {
      if (typeof path === 'string' && path) state.expandedFolders.add(path);
    });
  }

  function saveExpandedFolders() {
    try {
      localStorage.setItem(EXPANDED_FOLDERS_KEY,
        JSON.stringify(Array.from(state.expandedFolders).slice(0, EXPANDED_FOLDERS_MAX)));
    } catch (e) {
      // ignore
    }
  }

  // ---------- 侧栏跟手：把当前文档滚进文档列表视野 ----------
  // renderTree 每次整块重建 DOM，且只给当前文件挂 .active —— 深目录里的文档打开后，
  // 侧栏那条根本不在可见区域，用户以为「没选中」。这里只在确实跑出视野时才滚（避免每点一次都抖一下）。
  function revealActiveFileInTree() {
    if (state.sidebarTab !== 'files') return;
    const tree = document.getElementById('file-tree');
    if (!tree) return;
    const active = tree.querySelector('.file-item.active');
    if (!active) return;
    const treeRect = tree.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    if (rect.top >= treeRect.top && rect.bottom <= treeRect.bottom) return;   // 已经在视野里
    if (typeof active.scrollIntoView === 'function') active.scrollIntoView({ block: 'center' });
  }

  // ---------- 大纲跟随阅读位置 ----------
  // CSS 里早就有 .outline-item.active（css/style.css），但从来没人赋值 ——
  // 「当前大纲」于是只是一份死列表：读到哪里都不会高亮，也看不出当前在哪一节。
  let outlineSpyRaf = 0;
  let outlineSpyBound = false;

  // 判定线：标题顶边进入「内容区顶部往下 96px」即算正在读（约等于阅读视线起点）
  const OUTLINE_ACTIVE_OFFSET = 96;

  function updateOutlineActive() {
    outlineSpyRaf = 0;
    const tree = document.getElementById('outline-tree');
    const body = document.getElementById('markdown-body');
    if (!tree || !body) return;
    const items = tree.querySelectorAll('.outline-item');
    if (!items.length) return;
    const scrollEl = document.querySelector('.content');
    const refRect = (scrollEl || document.documentElement).getBoundingClientRect();
    const lineY = refRect.top + OUTLINE_ACTIVE_OFFSET;
    // renderOutline 按「正文里标题的出现顺序」逐条生成，所以下标天然对齐
    const headings = body.querySelectorAll('h1, h2, h3, h4, h5, h6');
    let activeIndex = -1;
    headings.forEach(function (h, i) {
      if (h.getBoundingClientRect().top <= lineY) activeIndex = i;
    });
    if (activeIndex > items.length - 1) activeIndex = items.length - 1;
    items.forEach(function (item, i) {
      item.classList.toggle('active', i === activeIndex);
    });
    // 高亮项跟着滚进大纲面板的视野（block:'nearest' = 已在视野里就不动）
    if (activeIndex >= 0 && items[activeIndex] && typeof items[activeIndex].scrollIntoView === 'function') {
      items[activeIndex].scrollIntoView({ block: 'nearest' });
    }
  }

  function scheduleOutlineActiveUpdate() {
    if (!state.currentPath) return;
    if (state.sidebarTab !== 'outline') return;
    if (outlineSpyRaf) return;
    if (typeof requestAnimationFrame !== 'function') {
      updateOutlineActive();
      return;
    }
    outlineSpyRaf = requestAnimationFrame(updateOutlineActive);
  }

  function bindOutlineSpy() {
    if (outlineSpyBound) return;
    outlineSpyBound = true;
    const scrollEl = document.querySelector('.content');
    if (scrollEl) scrollEl.addEventListener('scroll', scheduleOutlineActiveUpdate, { passive: true });
    window.addEventListener('scroll', scheduleOutlineActiveUpdate, { passive: true });
    window.addEventListener('resize', scheduleOutlineActiveUpdate);
  }

  // ---------- 整页编辑打开时的定位（v1.1.45） ----------
  // 阅读位置本来就在 DOM 里（每个块都带 data-source-line），但整页编辑打开时固定停在第 1 行 ——
  // 读到文档中段点「编辑整页」，得自己滚回刚才那一段，文档越长越难找。
  //
  // 三个阶段，顺序**不能挪**（判定线必须在 body 加 page-editor-open 之前读：
  // 锁住 .content 的 overflow 后滚动状态有被清零的风险；隐藏节点又量不到 clientWidth）：
  //   ① resolvePageEditorLine() —— 读 .content 的判定线（与大纲高亮同口径：OUTLINE_ACTIVE_OFFSET）
  //   ② overlay.hidden = false  —— 弹层可见后 textarea 才有真实内容宽度
  //   ③ applyPageEditorInitialSelection()（src/30-core-fence.js）—— 镜像测量 scrollTop + 光标落行首
  //
  // 「像素 → 行号」「行号 → 行首字符偏移」两个纯函数放在本文件：判定线口径与 data-source-line
  // 收集都在这里，纯逻辑也方便桩数组断言；30-core-fence.js 拼接在后，可直接调用。
  const PAGE_EDITOR_MIRROR_MAX_CHARS = 200000;

  // 像素 → 源码行：blocks 按文档顺序给出 [{line, top, bottom}]，取「顶边 ≤ 判定线」的**最后一个**块。
  // 判定线落在两块之间 → 上一块（不是下一块）；空集合 / 全在判定线下方 → 0（= 第 1 行）。
  function pickSourceLineAtPoint(blocks, lineY) {
    let line = 0;
    (blocks || []).forEach(function (b) {
      if (!b) return;
      if (b.top <= lineY) line = b.line;
    });
    return line;
  }

  // 行号（0-based）→ 该行行首在源码里的字符偏移；越界回落到末尾（setSelectionRange 不能越界）
  function sourceLineStartOffset(text, lineIndex) {
    const src = String(text == null ? '' : text);
    const line = Math.max(0, Math.floor(Number(lineIndex) || 0));
    let offset = 0;
    let n = 0;
    while (n < line) {
      const next = src.indexOf('\n', offset);
      if (next < 0) return src.length;
      offset = next + 1;
      n++;
    }
    return Math.min(offset, src.length);
  }

  // 收集正文块的像素坐标（文档顺序，**含嵌套块**：列表项 / 表格单元格 / 引用里的段落
  // 各有自己的 data-source-line，越靠内层换算越精确）。
  function collectSourceLineBlocks() {
    const body = document.getElementById('markdown-body');
    if (!body || !body.querySelectorAll) return [];
    const blocks = [];
    body.querySelectorAll('[data-source-line]').forEach(function (el) {
      const line = parseInt(el.getAttribute('data-source-line'), 10);
      if (isNaN(line) || line < 0) return;
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (!rect) return;
      blocks.push({ line: line, top: rect.top, bottom: rect.bottom });
    });
    return blocks;
  }

  // 判定线正在读的源码行；0 = 正文在顶部 / 算不出（调用方保持「第 1 行」的历史行为）
  function resolvePageEditorLine() {
    try {
      const scrollEl = document.querySelector('.content');
      // 正文还在顶部：判定线会落在正文前几个块上，取到的「当前行」是 2~3 行而不是第 1 行 ——
      // 打开编辑面就跳过去反而不符合预期，明确保持第 1 行。
      const scrolled = Math.max(
        scrollEl ? (scrollEl.scrollTop || 0) : 0,
        (typeof window !== 'undefined' && window.scrollY) || 0
      );
      if (scrolled <= 0) return 0;
      const refRect = (scrollEl || document.documentElement).getBoundingClientRect();
      const lineY = refRect.top + OUTLINE_ACTIVE_OFFSET;
      const blocks = collectSourceLineBlocks();
      if (!blocks.length) return 0;
      return pickSourceLineAtPoint(blocks, lineY);
    } catch (e) {
      // 量不出来不能让「打开编辑面」跟着失败：回落到第 1 行
      return 0;
    }
  }

  // ---------- 阅读现场落盘（滚动时节流写，离开页面前立刻写） ----------
  let readingSaveTimer = 0;

  function bindReadingStateTracking() {
    const persist = function () {
      rememberCurrentReadingPosition();
      saveReadingState();
    };
    const schedule = function () {
      if (readingSaveTimer) return;
      readingSaveTimer = setTimeout(function () {
        readingSaveTimer = 0;
        persist();
      }, 600);
    };
    const scrollEl = document.querySelector('.content');
    if (scrollEl) scrollEl.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    // beforeunload + visibilitychange 两条都挂：前者覆盖关闭 / 刷新，后者覆盖切标签页 / 手机后台
    window.addEventListener('beforeunload', persist);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') persist();
    });
  }



  async function getFreshFile(item) {
    // 单个文件（showOpenFilePicker 打开）：用可写句柄读取最新内容
    if (item && item.fileHandle) {
      try {
        const freshFile = await item.fileHandle.getFile();
        item.file = freshFile;
        return freshFile;
      } catch (e) {
        console.warn('获取最新文件失败，使用缓存文件', e);
        return item.file;
      }
    }
    if (!state.dirHandle || !item) return item.file;
    try {
      const dir = item.path.indexOf('/') >= 0 ? item.path.replace(/[^/]*$/, '') : '';
      const parentHandle = await getDirectoryHandleByPath(state.dirHandle, dir);
      const fileHandle = await parentHandle.getFileHandle(item.name);
      const freshFile = await fileHandle.getFile();
      item.file = freshFile;
      return freshFile;
    } catch (e) {
      console.warn('获取最新文件失败，使用缓存文件', e);
      return item.file;
    }
  }


  async function openFile(item, keepScroll) {
    if (!item || !item.file) return;
    // 整页编辑弹层还开着就切到**另一篇**：弹层里的内容属于上一篇，继续开着会让人以为在改新文件，
    // 保存时还会按 state.currentPath 把它写进新文件 —— 切换时直接关掉。
    // 同一篇重载（keepScroll / 重载目录）不动弹层，避免把正在写的内容丢掉。
    if (isPageEditorOpen() && (state.currentPath || '') !== (item.path || '')) {
      const wasDirty = isPageEditorDirty();
      closePageEditorNow();
      if (wasDirty) toast('已切换文档，未保存的整页编辑内容已放弃');
    }
    // 切走之前先记住上一篇读到哪儿（此时 state.currentPath 还是上一篇）
    rememberCurrentReadingPosition();
    try {
      const file = await getFreshFile(item);
      const text = await readFileText(file);
      state.currentPath = item.path;
        state.currentText = text;
        if (!state.undoStacks[item.path]) {
            state.undoStacks[item.path] = [];
          }
          state.undoStack = state.undoStacks[item.path];

      renderMarkdown(text);
      // 切换文件时滚动到顶部；keepScroll（如刷新当前文件）时保留原滚动位置
      if (!keepScroll) {
        const contentEl = document.querySelector('.content');
        if (contentEl) contentEl.scrollTop = 0;
        window.scrollTo(0, 0);
      }

      document.title = item.name + ' - Markdown Viewer';
      renderTree();
      // 侧栏跟手：让当前文档那条滚进文档列表可见区域
      revealActiveFileInTree();
      // 会话恢复：记下「当前在读哪篇」，并把这篇上次读到的位置滚回来。
      // 注意 keepScroll 分支在上面已把 scrollTop 归零/保留，这里统一覆盖为记忆值：
      // 刷新当前文件时记忆值就等于刚才的位置，行为与历史一致。
      state.readingState.lastPath = item.path;
      saveReadingState();
      restoreReadingPositionFor(item.path);
    } catch (err) {
      console.error(err);
      toast('读取文件失败：' + err.message);
    }
  }

  function openFileByPath(path) {
    const item = state.files.find(function (f) { return f.path === path; });
    if (item) openFile(item);
  }

  // ---------- 搜索结果跳转 ----------
  // 在渲染后的正文中滚动到源码行：取 data-source-line ≤ lineIndex 的最大元素
  //
  // opts.keepInView（v1.1.17）：
  //   编辑 / 删除 / 插入 / 缩进后回定位用 true —— **只在目标确实跑出视口时才滚动**，
  //   目标本来就在视野内则**一个像素都不动**。
  //   旧实现一律 scrollIntoView({ block: 'start' })，语义是「把目标顶到视口最上沿」，
  //   于是每次增删块都会把那一块硬拉到页面顶端、滚动条大幅跳动（用户报告的「闪屏」）。
  //   搜索结果跳转仍用默认的 false —— 那种场景用户就是要「跳过去」，顶到顶端是合理的。
  function scrollToSourceLine(lineIndex, opts) {
    const keepInView = !!(opts && opts.keepInView);
    const body = document.getElementById('markdown-body');
    let target = null;
    let best = -1;
    if (body) {
      body.querySelectorAll('[data-source-line]').forEach(function (el) {
        const n = parseInt(el.getAttribute('data-source-line'), 10);
        if (!isNaN(n) && n <= lineIndex && n > best) {
          best = n;
          target = el;
        }
      });
    }
    const contentEl = document.querySelector('.content');
    if (!target) {
      if (contentEl) contentEl.scrollTop = 0;
      window.scrollTo(0, 0);
      return;
    }

    // 代码文件整份内容在一个 <pre> 里（只有 data-source-line="0"）：
    // 按行号比例估算位置，避免总是停在文件顶部（pre-wrap 折行时为近似值）
    const isCodeFileBlock = target.tagName === 'PRE' && target.hasAttribute('data-code-file');
    if (isCodeFileBlock && lineIndex > 0 && state.currentText != null) {
      const totalLines = state.currentText.split('\n').length;
      if (totalLines > 1) {
        const ratio = Math.max(0, Math.min(1, lineIndex / (totalLines - 1)));
        const scrollParent = contentEl || document.scrollingElement;
        // keepInView 时同样只在目标行跑出视口才滚动（代码文件整块占位很高，
        // 一律 scrollTo 会导致每次编辑都把视口拉到该块的中段）
        let needScroll = true;
        if (keepInView && scrollParent) {
          const targetTop = target.offsetTop + ratio * target.offsetHeight;
          const viewTop = scrollParent.scrollTop;
          const viewBottom = viewTop + (scrollParent.clientHeight || window.innerHeight);
          needScroll = targetTop < viewTop + 24 || targetTop > viewBottom - 24;
        }
        if (needScroll && scrollParent) {
          const targetTop = target.offsetTop + ratio * target.offsetHeight;
          scrollParent.scrollTo({ top: Math.max(0, targetTop - 24), behavior: 'smooth' });
        }
        // 闪烁提示整个代码块区域，表明已定位到文件内的位置
        target.classList.remove('jump-flash');
        void target.offsetWidth;
        target.classList.add('jump-flash');
        setTimeout(function () {
          target.classList.remove('jump-flash');
        }, 1800);
        return;
      }
    }

    // 闪烁提示：重放动画需要先移除再强制重排
    target.classList.remove('jump-flash');
    void target.offsetWidth;
    target.classList.add('jump-flash');
    setTimeout(function () {
      target.classList.remove('jump-flash');
    }, 1800);

    if (keepInView) {
      // 编辑 / 删除 / 插入场景：目标还在视野里就什么都不做。
      // 判定用视口矩形而非 scrollTop 计算，这样无论滚动容器是 .content 还是窗口都成立。
      const rect = target.getBoundingClientRect();
      const vh = window.innerHeight || document.documentElement.clientHeight;
      // 上下各留 24px 余量，避免元素边缘贴着视口边、看起来像被切掉
      const margin = 24;
      const fullyVisible = rect.top >= margin && rect.bottom <= vh - margin;
      if (fullyVisible) return;
      // 只有真的看不见才滚动，且用 nearest —— 能少滚就少滚，不做「顶到最上沿」
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // 打开文件并跳转到源码行；目标即当前文件时不重载直接滚动
  async function openFileAndJumpToLine(path, lineIndex) {
    const item = state.files.find(function (f) { return f.path === path; });
    if (!item) {
      toast('找不到文件：' + (path || ''));
      return;
    }
    if (path === state.currentPath) {
      scrollToSourceLine(lineIndex);
      return;
    }
    try {
      await openFile(item); // 渲染同步完成后再滚动
      scrollToSourceLine(lineIndex);
    } catch (e) {
      toast('打开文件失败：' + (e && e.message ? e.message : e));
    }
  }
