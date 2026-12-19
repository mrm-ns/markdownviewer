  // ---------- 正文编辑与撤销 ----------
  async function writeCurrentTextToDisk(text) {
    if (!state.currentPath) return false;
    const item = state.files.find(function (f) { return f.path === state.currentPath; });

    // 1) 单文件句柄（showOpenFilePicker 打开）：直接写回原文件
    if (item && item.fileHandle) {
      try {
        const writable = await item.fileHandle.createWritable();
        await writable.write(text);
        await writable.close();
        item.file = new File([text], item.name, { type: 'text/markdown' });
        return 'disk';
      } catch (e) {
        console.warn('写回单个文件失败', e);
        return false;
      }
    }

    // 2) 目录句柄（showDirectoryPicker / 拖入文件夹）：写回磁盘
    if (state.dirHandle) {
      try {
        const item2 = state.files.find(function (f) { return f.path === state.currentPath; });
        if (!item2) return false;
        const dir = state.currentPath.indexOf('/') >= 0 ? state.currentPath.replace(/[^/]*$/, '') : '';
        const parentHandle = await getDirectoryHandleByPath(state.dirHandle, dir);
        const fileHandle = await parentHandle.getFileHandle(item2.name);
        const writable = await fileHandle.createWritable();
        await writable.write(text);
        await writable.close();
        item2.file = new File([text], item2.name, { type: 'text/markdown' });
        return 'disk';
      } catch (e) {
        console.warn('写回磁盘失败', e);
        return false;
      }
    }

    // 3) 快照模式（Apache/HTTP 等只读环境）：无法写回磁盘，只能写回浏览器缓存
    if (state.dirReadOnly && state.snapshotData) {
      try {
        const entry = state.snapshotData.files.find(function (f) { return f.path === state.currentPath; });
        if (entry) {
          entry.content = text;
          state.snapshotData.savedAt = Date.now();
          const snapItem = state.files.find(function (f) { return f.path === state.currentPath; });
          if (snapItem) {
            snapItem.file = new File([text], snapItem.name, { type: 'text/markdown' });
          }
          // 仅当当前是默认目录会话时才持久化到默认缓存槽；普通浏览目录只更新内存
          if (state.isDefaultSession) {
            await saveSnapshotToDb(state.snapshotData);
            return 'cache';
          }
          return false; // 未设为默认目录：修改仅保留在内存
        }
      } catch (e) {
        console.warn('更新默认目录缓存失败', e);
      }
      return false;
    }

    return false;
  }

  function applySourceChange(newText) {
    if (state.currentText == null) return;
    state.undoStack.push(state.currentText);
    if (state.undoStack.length > 20) state.undoStack.shift();
    state.currentText = newText;

    // 重渲染会整体重建 #markdown-body 的 DOM（renderMarkdown 里是 innerHTML = ...），
    // 滚动容器 .content 的 scrollTop 因此在重建瞬间被清零，表现为「编辑/删除后页面跳到顶部再弹回」的闪屏。
    // 过去靠调用方在 applySourceChange 之后用 setTimeout + scrollToSourceLine 补救，
    // 但那是「先跳走、下一帧再拉回」，闪屏依然可见。
    // 正确做法：在这里就地跨渲染保存并恢复滚动位置（同步恢复，不经过帧调度）。
    const savedScroll = captureContentScroll();

    // 渲染失败（任何内容）不应阻断保存：无论如何都要尝试写回磁盘
    try {
      renderMarkdown(newText);
    } catch (e) {
      console.error('[Markdown Viewer] 渲染失败，但仍尝试保存修改', e);
    }

    // 立刻恢复滚动位置：DOM 已重建完成，此处同步写回不会产生可见跳动
    restoreContentScroll(savedScroll);

    // 写入结果按实际去向提示：'disk'（已写回磁盘）/ 'cache'（已写入浏览器缓存）/ false（仅内存）
    writeCurrentTextToDisk(newText).then(function (result) {
      if (result === 'disk') {
        toast('已保存修改（已写回磁盘）');
      } else if (result === 'cache') {
        toast('已保存到浏览器缓存（当前环境无法直接写回磁盘）');
      } else {
        toast('无法写回磁盘（当前环境只读），修改仅保留在内存中');
      }
    });
  }

  // ---------- 编辑模式与「点编辑」的分发（v1.1.26） ----------
  // 两种编辑面：
  //   · 分块编辑（'block'，默认）：只把被点的那个块换成 textarea ——
  //     startEditTextElement / startEditCodeBlock / startEditTableCells / startEditCodeFile，**失焦即保存**；
  //   · 整页编辑（'page'）：弹出覆盖全屏的弹层，编辑**整篇源码**，**必须显式保存**（Ctrl+S）。
  //     「失焦即保存」对整篇内容是不可接受的风险：点一下别处就把整篇写回磁盘，误操作代价太大。
  // 菜单里有两个「编辑」分发点（动态菜单 / 静态菜单兜底），一律走 startEditForTarget()，
  // 不要在调用点里各写一份 if —— 那样两处行为迟早走偏。

  // 整页编辑的会话状态：original = 打开时的原文（用于「有没有改过」与「未修改不落盘」），
  // discardArmed = 「要丢弃未保存修改」是否已确认过一次（两步放弃，见 requestClosePageEditor）。
  let pageEditorOriginal = '';
  let pageEditorDiscardArmed = false;
  // 打开弹层时**属于哪一份文档**。切换文档后 state.currentPath 已经变了，而 textarea 里还是上一篇的内容，
  // 此时保存会把上一篇写进新文件（写盘按 state.currentPath 找句柄）—— 所以保存前必须比对路径。
  let pageEditorPath = '';
  // v1.1.45 打开时要定位到的源码行（0-based）。在加 page-editor-open 锁之前读好，
  // 弹层可见后才用它落光标；关闭时必须清空，避免下一篇文档继承上一次的定位。
  let pageEditorTargetLine = 0;
  // 状态行（行数/字符数是 O(n)）在大文件上每按键都算会掉帧，input 里做 150ms 防抖
  let pageEditorStatusTimer = null;

  function isPageEditorOpen() {
    const overlay = document.getElementById('page-editor');
    return !!overlay && !overlay.hidden;
  }

  function isPageEditorDirty() {
    const textarea = document.getElementById('page-editor-textarea');
    return !!textarea && textarea.value !== pageEditorOriginal;
  }

  function editMenuLabel() {
    return normalizeEditMode(state.settings.editMode) === 'page' ? '✏️ 编辑整页' : '✏️ 编辑';
  }

  // 整页编辑框里的 Tab / Shift+Tab 缩进（纯函数，便于脱离浏览器断言）。
  // 为什么这里要接管 Tab：整页编辑是在写**源码**（Markdown 列表嵌套 / 代码缩进都要空格），
  // 而 Tab 默认会跳走焦点，等于在编辑面上写不了缩进。
  // 行为按编辑器惯例：有选区 → 整选区的行一起 +/-2 空格；无选区 → 只动光标所在那一行。
  function pageEditorIndentSelection(text, start, end, outdent) {
    const src = String(text == null ? '' : text);
    let s = Math.max(0, Math.min(Number(start) || 0, src.length));
    let e = Math.max(s, Math.min(Number(end) || 0, src.length));

    const lineStart = src.lastIndexOf('\n', s - 1) + 1; // s 恰在行首时得到 s 本身，不会吃上一行
    // 选区终点正好落在**下一行行首**时，那一行不算入选区（与 VS Code 同口径）：
    // 否则「从第 1 行拖到第 3 行行首」会连带缩进第 3 行；Shift+Tab 更会删掉**没被选中**那行的缩进。
    const lineEndFrom = (e > s && src[e - 1] === '\n') ? e - 1 : e;
    let lineEnd = src.indexOf('\n', lineEndFrom);
    if (lineEnd === -1) lineEnd = src.length;

    const block = src.slice(lineStart, lineEnd);
    const lines = block.split('\n');
    let firstDelta = 0;
    const next = lines.map(function (line, i) {
      if (!outdent) {
        if (i === 0) firstDelta = 2;
        return '  ' + line;
      }
      // 反缩进：优先去掉最多 2 个空格，其次 1 个制表符；行首本来就没缩进则保持原样
      const m = /^(?: {1,2}|\t)/.exec(line);
      const cut = m ? m[0].length : 0;
      if (i === 0) firstDelta = -cut;
      return line.slice(cut);
    }).join('\n');

    const outText = src.slice(0, lineStart) + next + src.slice(lineEnd);
    const endShift = outText.length - src.length;
    return {
      text: outText,
      // 起点夹到 lineStart：反缩进时 s + firstDelta 会变成负数，
      // 若只夹到 0，光标会跑到**上一行行尾**（选区块首行无缩进时最明显）
      start: Math.max(lineStart, s + firstDelta),
      end: Math.max(lineStart, e + endShift)
    };
  }

  function updatePageEditorStatus() {
    const textarea = document.getElementById('page-editor-textarea');
    const statusEl = document.getElementById('page-editor-status');
    if (!textarea || !statusEl) return;
    const text = textarea.value;
    const lines = text === '' ? 0 : text.split('\n').length;
    const dirty = text !== pageEditorOriginal;
    statusEl.textContent = '共 ' + lines + ' 行 · ' + text.length + ' 字符' + (dirty ? ' · 未保存' : '');
    statusEl.classList.toggle('is-dirty', dirty);
    // 取消按钮的文案随「是否已确认丢弃」变化，让「再点一次才丢」这件事看得见
    const cancelBtn = document.getElementById('btn-page-editor-cancel');
    if (cancelBtn) {
      cancelBtn.textContent = pageEditorDiscardArmed ? '⚠ 放弃修改' : '取消';
      cancelBtn.classList.toggle('is-danger', pageEditorDiscardArmed);
    }
  }

  // ---------- v1.1.45 打开整页编辑时的定位（像素 → 行号见 src/24-core-files.js） ----------
  // 只滚不落光标没用：一按键浏览器就把光标所在行滚进视野，等于白滚 —— 所以行首偏移与 scrollTop
  // 必须一起给。**定位不算修改**：绝不碰 textarea.value、绝不派发 input 事件（状态行、
  // 「未保存」标记、pageEditorOriginal 比对全靠「内容是否真的变了」这一条）。
  function pageEditorEstimatedScrollTop(textarea, src, lineIndex) {
    // 兜底：行号 × 行高（软换行多时偏小，但宁可差几行也不能不滚）
    let lineHeight = 0;
    try {
      const cs = typeof window !== 'undefined' && window.getComputedStyle
        ? window.getComputedStyle(textarea) : null;
      if (cs) {
        const raw = parseFloat(cs.lineHeight);
        if (raw > 0) lineHeight = raw;
        if (!lineHeight) {
          const fontSize = parseFloat(cs.fontSize);
          lineHeight = (fontSize > 0 ? fontSize : 13.5) * 1.6;
        }
      }
    } catch (e) {
      lineHeight = 0;
    }
    if (!lineHeight) lineHeight = 13.5 * 1.6;
    let top = lineIndex * lineHeight;
    // 夹到可滚范围（没量到 scrollHeight 就不夹）
    const maxTop = (typeof textarea.scrollHeight === 'number' && typeof textarea.clientHeight === 'number')
      ? textarea.scrollHeight - textarea.clientHeight : -1;
    if (maxTop > 0 && top > maxTop) top = maxTop;
    return Math.max(0, Math.round(top));
  }

  // 路线 A：镜像测量。隐藏 div 复制 textarea 的**实际**样式与内容宽度，塞入「目标行之前的源码 +
  // 一个标记」，标记的 offsetTop 即精确 scrollTop。样式一律从 getComputedStyle 读，不重抄常数
  // —— 设置里能改代码字号。构造失败返回 null 交给兜底。
  function pageEditorMirrorScrollTop(textarea, src, lineIndex) {
    if (typeof document.createElement !== 'function' || !document.body) return null;
    let cs = null;
    try {
      cs = typeof window !== 'undefined' && window.getComputedStyle
        ? window.getComputedStyle(textarea) : null;
    } catch (e) {
      return null;
    }
    if (!cs) return null;
    const padLeft = parseFloat(cs.paddingLeft) || 0;
    const padRight = parseFloat(cs.paddingRight) || 0;
    // clientWidth 已排除滚动条；再减左右 padding 得到文本实际可用宽度
    const contentWidth = (textarea.clientWidth || 0) - padLeft - padRight;
    if (!(contentWidth > 0)) return null;
    const mirror = document.createElement('div');
    mirror.style.position = 'absolute';
    mirror.style.left = '-99999px';
    mirror.style.top = '0';
    mirror.style.visibility = 'hidden';
    mirror.style.pointerEvents = 'none';
    mirror.style.boxSizing = 'border-box';
    mirror.style.width = contentWidth + 'px';
    mirror.style.margin = '0';
    mirror.style.padding = '0';
    mirror.style.border = '0';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.overflowWrap = 'anywhere';
    mirror.style.wordBreak = 'normal';
    mirror.style.fontFamily = cs.fontFamily;
    mirror.style.fontSize = cs.fontSize;
    mirror.style.fontWeight = cs.fontWeight;
    mirror.style.fontStyle = cs.fontStyle;
    mirror.style.lineHeight = cs.lineHeight;
    mirror.style.letterSpacing = cs.letterSpacing;
    const tabSize = cs.tabSize || (typeof cs.getPropertyValue === 'function' ? cs.getPropertyValue('tab-size') : '');
    if (tabSize) mirror.style.tabSize = tabSize;
    // 目标行之前的源码（不含目标行本身），末尾接一个标记：标记的 offsetTop = 目标行顶边
    mirror.textContent = src.slice(0, sourceLineStartOffset(src, lineIndex));
    const marker = document.createElement('span');
    // 零宽字符：不产生可见宽度，只在目标行建立行盒（目标行为空行时也能量到位置）
    marker.textContent = '\u200b';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    let top = null;
    try {
      top = marker.offsetTop;
    } finally {
      // 无论量到什么都要摘掉，绝不留一个整篇源码的镜像挂在 DOM 上
      if (mirror.parentNode) mirror.parentNode.removeChild(mirror);
    }
    return typeof top === 'number' && isFinite(top) ? top : null;
  }

  // 打开时的唯一定位实现：优先镜像测量（准确），失败/超大文件回退比例估算
  function pageEditorScrollTopForLine(textarea, lineIndex) {
    const src = String(textarea.value == null ? '' : textarea.value);
    const line = Math.max(0, Math.floor(Number(lineIndex) || 0));
    if (line <= 0 || !src) return 0;
    if (src.length > PAGE_EDITOR_MIRROR_MAX_CHARS) {
      return pageEditorEstimatedScrollTop(textarea, src, line);
    }
    try {
      const measured = pageEditorMirrorScrollTop(textarea, src, line);
      if (measured != null) return Math.max(0, Math.round(measured));
    } catch (e) {
      // 镜像构造异常（样式读不到 / DOM 不可用）→ 回退估算，不阻断打开
    }
    return pageEditorEstimatedScrollTop(textarea, src, line);
  }

  // 弹层已可见之后调用：光标落在目标行行首 + 编辑面滚到该行。
  // 顺序：先落光标再写 scrollTop —— 浏览器可能为了露出光标自动滚一次，最后一步必须是我们算的值。
  function applyPageEditorInitialSelection(textarea) {
    if (!textarea) return;
    const line = pageEditorTargetLine || 0;
    const offset = sourceLineStartOffset(textarea.value, line);
    try {
      textarea.setSelectionRange(offset, offset);
    } catch (e) {
      // 某些环境不支持 setSelectionRange，忽略
    }
    textarea.scrollTop = line > 0 ? pageEditorScrollTopForLine(textarea, line) : 0;
  }

  function openPageEditor() {
    if (state.currentText == null) {
      toast('请先打开一个文档');
      return;
    }
    const overlay = document.getElementById('page-editor');
    const textarea = document.getElementById('page-editor-textarea');
    if (!overlay || !textarea) return;
    // 已经打开：只把焦点交回编辑框，绝不覆盖正在写的内容（也绝不重新定位：会把用户正在滚的编辑面拽走）
    if (!overlay.hidden) {
      textarea.focus();
      return;
    }
    // v1.1.45：判定线必须在这里读 —— 下面的 classList.add('page-editor-open') 会锁住 .content 的
    // overflow，锁后滚动状态有被清零的风险；而隐藏的 textarea 又量不到 clientWidth。
    pageEditorTargetLine = resolvePageEditorLine();
    // 统一换行：CRLF 会让「行数 / 字符数」与光标位置都难以对齐（与 startEditCodeFile 同口径）。
    // 只有真的保存才写回，所以 CRLF 文件不编辑就永远不会被改写。
    pageEditorOriginal = (state.currentText || '').replace(/\r\n/g, '\n');
    pageEditorPath = state.currentPath || '';
    pageEditorDiscardArmed = false;
    textarea.value = pageEditorOriginal;
    const titleEl = document.getElementById('page-editor-title');
    if (titleEl) {
      const name = state.currentPath ? String(state.currentPath).split('/').pop() : '';
      titleEl.textContent = '✏️ 整页编辑' + (name ? ' · ' + name : '');
      titleEl.title = state.currentPath || '';
    }
    overlay.hidden = false;
    // 锁背景滚动：弹层是满屏的，正文若还能滚会让人以为编辑内容没盖住整页
    document.body.classList.add('page-editor-open');
    updatePageEditorStatus();
    textarea.focus();
    // 定位：滚到「当前正在读的那一行」并把光标放到该行行首（算不出 → 保持原行为停在第 1 行）
    applyPageEditorInitialSelection(textarea);
    // v1.1.43 层栈：Esc 交给 requestClosePageEditor() —— 它内含「二次确认丢弃」，
    // 所以第一次 Esc 只武装 stage、**不退出栈**（一按只影响一层，正是这里要的行为）。
    pushLayer('page-editor', requestClosePageEditor);
  }

  // 真正关闭（丢弃内存里的编辑内容）。所有关闭路径最终都走这里，避免有的路径忘了清状态。
  function closePageEditorNow() {
    const overlay = document.getElementById('page-editor');
    const textarea = document.getElementById('page-editor-textarea');
    if (overlay) overlay.hidden = true;
    // 整篇源码不留在 DOM 上：既省内存，也避免下次打开时闪一下旧内容
    if (textarea) textarea.value = '';
    pageEditorOriginal = '';
    pageEditorPath = '';
    pageEditorDiscardArmed = false;
    pageEditorTargetLine = 0;
    if (pageEditorStatusTimer) {
      clearTimeout(pageEditorStatusTimer);
      pageEditorStatusTimer = null;
    }
    document.body.classList.remove('page-editor-open');
    updatePageEditorStatus();
    popLayer('page-editor');
  }

  // 取消 / ✕ / Esc 的唯一入口：**有未保存修改时不直接丢**，第一次只「武装」丢弃，
  // 第二次才真的关。不用 window.confirm —— 整篇内容的系统模态框打断感太强，
  // 而且项目里其它地方都靠 toast + 再点一次（与「删除靠撤销栈兜底」的取舍一致）。
  function requestClosePageEditor() {
    if (!isPageEditorOpen()) return;
    const dirty = isPageEditorDirty();
    if (dirty && !pageEditorDiscardArmed) {
      pageEditorDiscardArmed = true;
      updatePageEditorStatus();
      toast('有未保存的修改：再点一次「取消」或再按一次 Esc 放弃修改');
      return;
    }
    closePageEditorNow();
  }

  function savePageEditor() {
    if (!isPageEditorOpen()) return;
    const textarea = document.getElementById('page-editor-textarea');
    if (!textarea) return;
    // 文档已经换过了：弹层里是上一篇的内容，写盘会按 state.currentPath 落到**新文件**上
    // （把 A 的内容覆盖进 B）。这种情况一律放弃保存，并说明内容属于谁。
    if ((state.currentPath || '') !== pageEditorPath) {
      const owner = pageEditorPath ? String(pageEditorPath).split('/').pop() : '上一份文档';
      closePageEditorNow();
      toast('文档已切换：整页编辑的内容属于「' + owner + '」，已放弃本次保存');
      return;
    }
    const newText = textarea.value.replace(/\r\n/g, '\n');
    if (newText === pageEditorOriginal) {
      closePageEditorNow();
      toast('内容未修改');
      return;
    }
    // 先记下要保存的内容，再关弹层：applySourceChange 会重渲染正文并 toast 保存去向
    closePageEditorNow();
    applySourceChange(newText);
  }

  // 「点编辑」的唯一分发点。target 为右键命中的块元素（可能为 null）。
  function startEditForTarget(target) {
    if (state.currentText == null) {
      toast('请先打开一个文档');
      return;
    }
    if (normalizeEditMode(state.settings.editMode) === 'page') {
      openPageEditor();
      return;
    }
    if (!target) {
      // 分块编辑但拿不到块目标：退回整页编辑，好过「点了没反应」（用户确实想改内容）
      openPageEditor();
      return;
    }
    if (target.tagName === 'PRE') {
      if (target.hasAttribute('data-code-file')) startEditCodeFile();
      else startEditCodeBlock(target);
    } else if (target.tagName === 'TABLE' || target.tagName === 'TD' || target.tagName === 'TH') {
      const tbl = target.tagName === 'TABLE' ? target : target.closest('table');
      if (tbl) startEditTableCells(tbl);   // v1.1.31：单元格就地编辑（降级路径见 startEditTableSource）
      else startEditTextElement(target);
    } else {
      startEditTextElement(target);
    }
  }

  // ---------- 选中文字着色（<font color>，代码块除外） ----------
  // 把渲染后 DOM 中的文字选区映射回源文件位置，插入 <font color='...'> 标签。
  // 原理：渲染元素带 data-source-line（表格单元格额外带 data-col），
  // 用「宽松正则」（允许 markdown 标记穿插在字符间；不含 HTML 标签，
  // 避免把已有 <font> 标签吞进匹配导致新颜色被内层旧颜色覆盖）定位选中文字。
  function buildLooseSourceRegex(text) {
    const inter = '(?:[*_~`]|\\*\\*|~~)*';
    const body = String(text).split('').map(function (ch) {
      return ch.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    }).join(inter);
    return new RegExp(inter + body + inter, 'gi');
  }

  // 在 scope 中查找选中文字，恰好命中一处才返回（多处视为无法确定，避免包错位置）
  function findUniqueSourceMatch(scope, selText) {
    if (!scope || !selText) return null;
    const re = buildLooseSourceRegex(selText);
    const matches = [];
    let m;
    while ((m = re.exec(scope)) !== null) {
      matches.push({ start: m.index, len: m[0].length, raw: m[0] });
      if (matches.length > 1) break;
      if (m.index === re.lastIndex) re.lastIndex++; // 防御零长度匹配死循环
    }
    if (matches.length === 1 && matches[0].len > 0) return matches[0];
    return null;
  }

  // ---------- 按「选区位置」精确定位（v1.1.07） ----------
  // 旧做法只按**文字内容**在源码里搜，同一行出现两次就报「无法唯一确定」，
  // 用户明明只选了一处却不让上色。这里改成用**选区的字符偏移**定位：
  // 把 DOM 里的可见文字逐字映射回源码下标，位置天然唯一，与重复无关。
  //
  // 关键点：DOM 文字是「源码去掉标记后的结果」——需要跳过三类不产生可见文字的片段：
  //   1. markdown 行内标记  **  __  ~~  *  _  `
  //   2. <font ...> / </font>（上色自己插入的）
  //   3. <br> / <br/>（渲染时把段内换行变成 <br>）
  // 跳过后做两指针扫描，得到「DOM 第 k 个字符对应源码第几个字符」的位置表。

  // 返回 src[i] 处「纯标记」的长度（0 表示这是可见字符）
  function markupLenAt(src, i) {
    if (src.charCodeAt(i) === 60 /* '<' */) {
      const rest = src.slice(i, i + 64);
      let m = /^<font\b[^>]*>/i.exec(rest) || /^<\/font\s*>/i.exec(rest);
      if (m) return m[0].length;
      m = /^<br\s*\/?>/i.exec(rest);
      if (m) return m[0].length;
      return 0;
    }
    const rest = src.slice(i, i + 3);
    let m = /^(\*\*|__|~~)/.exec(rest);
    if (m) return m[0].length;
    m = /^([*_`])/.exec(rest);
    if (m) return m[0].length;
    return 0;
  }

  // 把一段源码映射成 { text, pos }：text 是 DOM 可见文字，pos[k] 是第 k 个字符的源码下标
  function buildDomToSourceMap(src) {
    let text = '';
    const pos = [];
    let i = 0;
    while (i < src.length) {
      const skip = markupLenAt(src, i);
      if (skip) { i += skip; continue; }
      text += src[i];
      pos.push(i);
      i++;
    }
    return { text: text, pos: pos };
  }

  // 收集一个 DOM 元素内的「可见文字」，同时记录每个字符对应的 DOM 节点与节点内偏移，
  // 以便把「选区起点（节点+偏移）」换算成「元素内的字符序号」。
  // 跳过 <br>（它不产生文字，但在源码里对应一个换行，这里按 0 字符处理即可，
  // 因为段内多行会在下面按行分别映射）。
  function collectVisibleText(root) {
    const chars = [];   // chars[k] = { node, offset }
    (function walk(node) {
      const kids = node.childNodes;
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i];
        if (c.nodeType === 3) {
          const s = c.nodeValue || '';
          for (let k = 0; k < s.length; k++) chars.push({ node: c, offset: k });
        } else if (c.nodeType === 1) {
          const tag = c.tagName ? c.tagName.toUpperCase() : '';
          if (tag === 'BR') continue;              // 换行不产生文字
          if (tag === 'INPUT') continue;           // 任务列表的复选框
          walk(c);
        }
      }
    })(root);
    return chars;
  }

  // 把「DOM 节点 + 节点内偏移」换算成字符序号（在 collectVisibleText 的结果里查）。
  // 注意两种语义：
  //   - 选区**起点**：偏移指向「第 offset 个字符」，直接命中 chars 里的项。
  //   - 选区**终点**：偏移指向「最后一个字符之后」，即 offset = 该节点文字长度，
  //     此时 chars 里没有对应项，需要返回「该节点最后一个字符的下标 + 1」。
  //     （旧版只按起点语义查，导致选中加粗文字这类「结尾正好在节点末尾」的情况
  //       映射失败、整个定位回退甚至报错。）
  function domPointToIndex(chars, node, offset, isEnd) {
    for (let k = 0; k < chars.length; k++) {
      if (chars[k].node === node && chars[k].offset === offset) return k;
    }
    if (isEnd) {
      // 找该节点里最后一个字符，返回其后一个下标
      let last = -1;
      for (let k = 0; k < chars.length; k++) {
        if (chars[k].node === node) last = k;
      }
      if (last >= 0 && offset === lastOffsetInNode(chars, node) + 1) return last + 1;
    }
    return -1;
  }

  // 某文本节点在 chars 里最后一个字符的节点内偏移（不存在返回 -1）
  function lastOffsetInNode(chars, node) {
    let last = -1;
    for (let k = 0; k < chars.length; k++) {
      if (chars[k].node === node && chars[k].offset > last) last = chars[k].offset;
    }
    return last;
  }

  // 主定位：用选区位置把 DOM 文字映射回源码。
  // 成功返回 { norm, start, len, trimmed }；无法安全定位时返回 null（调用方回落到旧逻辑）。
  function locateBySelectionOffset(range, norm, lines, block, lineIndex) {
    if (!block || lineIndex == null) return null;

    // 段内多行：块首行 = lineIndex，块内每行源码用 <br> 分隔。
    // 先取该块的源码行范围（data-source-end 决定末行；缺失时向下找到空行/结构行为止）
    const blockEndAttr = block.getAttribute ? block.getAttribute('data-source-end') : null;
    let lastLine = blockEndAttr != null ? parseInt(blockEndAttr, 10) : lineIndex;
    if (isNaN(lastLine) || lastLine < lineIndex) lastLine = lineIndex;
    if (lastLine >= lines.length) lastLine = lines.length - 1;

    // 选区必须完整落在这个块内，否则位置映射不成立
    const chars = collectVisibleText(block);
    if (!chars.length) return null;
    const si = domPointToIndex(chars, range.startContainer, range.startOffset, false);
    const ei = domPointToIndex(chars, range.endContainer, range.endOffset, true);
    if (si < 0 || ei < 0 || ei <= si) return null;

    // 逐行尝试：把每一行映射成 DOM 文字，看选区的字符区间落在哪一行/哪几段里。
    // 段内多行时 DOM 文字是各行文字首尾相接（<br> 不产生字符），
    // 所以按行顺序累加长度即可定位到具体行。
    let consumed = 0;
    for (let li = lineIndex; li <= lastLine; li++) {
      const raw = lines[li];
      // 去掉行首的块标记（列表项 "- "、引用 "> "、有序列表 "1. "、标题 "# " 等），
      // 它们在 DOM 里不产生文字。
      const stripped = raw.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').replace(/^\s*>\s?/, '');
      const leadSkip = raw.length - stripped.length;
      const map = buildDomToSourceMap(stripped);
      const segLen = map.text.length;
      if (segLen === 0) { consumed += 0; continue; }

      // 选区与本行的 DOM 字符区间有交集？
      const lo = Math.max(si, consumed);
      const hi = Math.min(ei, consumed + segLen);
      if (hi > lo) {
        const a = lo - consumed;          // 本行内的起点
        const b = hi - consumed;          // 本行内的终点（不含）
        if (a >= map.pos.length || b - 1 >= map.pos.length) return null;
        const total = lineBaseOffset(lines, li);   // 本行行首在全文中的偏移
        const srcStart = total + leadSkip + map.pos[a];
        const srcEnd = total + leadSkip + map.pos[b - 1] + 1;
        const rawSpan = norm.substring(srcStart, srcEnd);
        const trimmed = rawSpan.trim();
        if (!trimmed) return null;
        // 匹配串首尾若含空白，把起点推进到真正的内容处
        const lead = rawSpan.indexOf(trimmed);
        return {
          norm: norm,
          start: srcStart + lead,
          len: trimmed.length,
          trimmed: trimmed
        };
      }
      consumed += segLen;
    }
    return null;
  }

  // 第 li 行行首在全文（norm）中的偏移
  function lineBaseOffset(lines, li) {
    let n = 0;
    for (let k = 0; k < li; k++) n += lines[k].length + 1;   // +1 是换行符
    return n;
  }

  function captureSelectionRange() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!range || range.collapsed) return null;
    return range;
  }

  // 把正文中的文字选区定位到源码，返回 { norm, start, len, trimmed }；
  // 失败时已 toast 原因并返回 null。
  function locateSelectionInSource(range) {
    if (!state.currentText) {
      toast('请先打开文档');
      return null;
    }
    if (!range || range.collapsed) {
      toast('请先在正文中选中文字');
      return null;
    }
    const selText = (range.toString() || '').trim();
    if (!selText) {
      toast('选中的文字为空');
      return null;
    }

    const container = range.commonAncestorContainer;
    const el = container && container.nodeType === 1 ? container : (container ? container.parentElement : null);
    if (!el || !el.closest || !el.closest('#markdown-body')) {
      toast('请先在正文中选中文字');
      return null;
    }
    // 代码块除外：检查选区两端是否落在 <pre> 内
    const startEl = range.startContainer && range.startContainer.nodeType === 1
      ? range.startContainer : (range.startContainer ? range.startContainer.parentElement : null);
    const endEl = range.endContainer && range.endContainer.nodeType === 1
      ? range.endContainer : (range.endContainer ? range.endContainer.parentElement : null);
    if ((startEl && startEl.closest && startEl.closest('pre')) ||
        (endEl && endEl.closest && endEl.closest('pre')) ||
        (el.closest && el.closest('pre'))) {
      toast('不能处理代码块内的文字');
      return null;
    }

    // 统一行尾，与现有编辑流程一致
    const norm = state.currentText.replace(/\r\n/g, '\n');
    const lines = norm.split('\n');

    let match = null;
    let scopeBase = 0; // 匹配范围起点在全文（norm）中的偏移
    const block = el.closest ? el.closest('[data-source-line]') : null;

    // ---- 首选：按「选区在块内的字符偏移」精确定位（v1.1.09）----
    // 位置天然唯一，同一行里出现两次相同文字也能区分开。
    if (block && block.tagName !== 'PRE') {
      const lineIndex0 = parseInt(block.getAttribute('data-source-line'), 10);
      if (!isNaN(lineIndex0) && lineIndex0 >= 0 && lineIndex0 < lines.length) {
        const located = locateBySelectionOffset(range, norm, lines, block, lineIndex0);
        if (located) return located;
      }
    }

    // ---- 回退：按文字内容在源码里搜（仅当位置映射不适用时）----
    // 例如选区横跨多个块、或块结构不是 data-source-line 能描述的
    // （表格单元格、嵌套列表等）——这时位置映射不保证成立，仍用内容搜索。
    if (block && block.tagName !== 'PRE') {
      const lineIndex = parseInt(block.getAttribute('data-source-line'), 10);
      if (!isNaN(lineIndex) && lineIndex >= 0 && lineIndex < lines.length) {
        let lineBase = 0;
        for (let k = 0; k < lineIndex; k++) lineBase += lines[k].length + 1; // 该行在全文中的起点
        let scope = lines[lineIndex];
        scopeBase = lineBase;
        const col = block.getAttribute('data-col');
        if (col != null) {
          const segs = scope.split('|');
          if (segs[col] !== undefined) {
            let cellBase = 0;
            for (let k = 0; k < col; k++) cellBase += segs[k].length + 1; // 单元格在该行内的起点
            scope = segs[col];
            scopeBase = lineBase + cellBase;
          }
        }
        match = findUniqueSourceMatch(scope, selText);
        // 表格单元格内匹配失败时，放宽到整行再试
        if (!match && col != null) {
          scopeBase = lineBase;
          match = findUniqueSourceMatch(lines[lineIndex], selText);
        }
      }
    }

    // 元素定位失败：在整个文档中唯一匹配
    if (!match) {
      scopeBase = 0;
      match = findUniqueSourceMatch(lines.join('\n'), selText);
    }

    if (!match) {
      toast('无法在源码中唯一确定选中的文字，请调整选择范围');
      return null;
    }

    // 修剪匹配串首尾空白，避免把多余空格包进标签
    const raw = match.raw;
    const trimmed = raw.trim();
    if (!trimmed) {
      toast('无法确定选中的文字位置');
      return null;
    }
    let start = scopeBase + match.start;
    let len = raw.length;
    if (trimmed !== raw) {
      const lead = raw.indexOf(trimmed);
      start += lead;
      len = trimmed.length;
    }
    return { norm: norm, start: start, len: len, trimmed: trimmed };
  }

  // 若选中文字恰好被一层或多层嵌套 <font> 包裹（标签紧邻、无其他内容），
  // 返回整段嵌套区间 [s, e)；否则返回 null。
  function findBalancedFontWrap(norm, start, len) {
    let s = start;
    let e = start + len;
    let openCount = 0;
    let b = norm.substring(0, s);
    let a = norm.substring(e);
    while (true) {
      const m = b.match(/<font\b[^>]*>$/i);
      if (!m) break;
      b = b.slice(0, -m[0].length);
      s -= m[0].length;
      openCount++;
    }
    let closeCount = 0;
    while (true) {
      const m = a.match(/^<\/font>/i);
      if (!m) break;
      a = a.slice(m[0].length);
      e += m[0].length;
      closeCount++;
    }
    if (openCount > 0 && openCount === closeCount) {
      return { s: s, e: e };
    }
    return null;
  }

  // 找出包含 [start, end) 的最外层 <font>...</font> 区间（跨嵌套全部层），找不到返回 null
  function findOutermostFontSpan(text, start, end) {
    const tagRe = /<font\b[^>]*>|<\/font>/gi;
    const tags = [];
    let m;
    while ((m = tagRe.exec(text))) {
      tags.push({ pos: m.index, open: m[0][1] !== '/', raw: m[0] });
    }
    const st = [];
    const pairs = [];
    tags.forEach(function (t) {
      if (t.open) {
        st.push(t);
      } else {
        const op = st.pop();
        if (op) pairs.push({ s: op.pos, e: t.pos + t.raw.length });
      }
    });
    let best = null;
    pairs.forEach(function (p) {
      if (p.s <= start && p.e >= end) {
        if (!best || p.s < best.s) best = p; // 取最外层（open 位置最早）
      }
    });
    return best;
  }

  // 返回 true 表示成功着色（已调用 applySourceChange）
  function applyColorToSelection(range, colorHex) {
    // 代码/配置文件不支持着色：插入 <font color> 会破坏源码
    if (isCodeFile(state.currentPath)) {
      toast('代码文件不支持文字着色（会破坏源码），请在 Markdown 文档中使用');
      return false;
    }
    const loc = locateSelectionInSource(range);
    if (!loc) return false;
    const norm = loc.norm;
    const start = loc.start;
    const len = loc.len;
    const trimmed = loc.trimmed;

    // 已着色的文字再次着色：若选中文本恰好被一层或多层 <font> 完整包裹，
    // 直接用新颜色替换整段（避免反复上色导致 <font> 无限嵌套叠加）
    const wrap = findBalancedFontWrap(norm, start, len);
    if (wrap) {
      const newText = norm.substring(0, wrap.s) +
        '<font color="' + colorHex + '">' + trimmed + '</font>' +
        norm.substring(wrap.e);
      applySourceChange(newText);
      return true;
    }

    const newText = norm.substring(0, start) +
      '<font color="' + colorHex + '">' + trimmed + '</font>' +
      norm.substring(start + len);
    applySourceChange(newText);
    return true;
  }

  // 取消文本颜色：移除选中文字周围（含嵌套全部层）的 <font> 标签，恢复为普通正文
  function removeColorFromSelection(range) {
    if (isCodeFile(state.currentPath)) {
      toast('代码文件不支持文字着色，无需取消颜色');
      return false;
    }
    const loc = locateSelectionInSource(range);
    if (!loc) return false;
    const norm = loc.norm;
    const start = loc.start;
    const len = loc.len;

    const span = findOutermostFontSpan(norm, start, start + len);
    if (!span) {
      toast('选中的文字没有可取消的颜色');
      return false;
    }
    const inner = norm.substring(span.s, span.e).replace(/<\/?font\b[^>]*>/gi, '');
    const newText = norm.substring(0, span.s) + inner + norm.substring(span.e);
    applySourceChange(newText);
    return true;
  }



  function resolveSourceLine(el, fallbackLine) {
    const text = (el.textContent || '').trim();
    const lines = state.currentText ? state.currentText.split('\n') : [];

    if (fallbackLine >= 0 && fallbackLine < lines.length) {
      const src = lines[fallbackLine];
      if (src.includes(text) || text.includes(src.trim())) {
        return fallbackLine;
      }
      // 部分着色文本会被 <font>/<br> 标签打断连续性，导致上面的包含判断失败；
      // 这里先剥掉允许的标签并归一化空白再比对，从而信任渲染时写入的真实行号，
      // 避免落入下方模糊扫描（可能命中空行/其他行，导致编辑框内容为空或错误）。
      const srcStripped = src.replace(ALLOWED_HTML_TAG_RE, ' ').replace(/\s+/g, ' ').trim();
      const textNorm = text.replace(/\s+/g, ' ').trim();
      if (srcStripped && textNorm &&
          (srcStripped.includes(textNorm) || textNorm.includes(srcStripped))) {
        return fallbackLine;
      }
    }

    if (el.tagName === 'PRE') {
      const code = ((el.querySelector('code') || el).textContent || '').replace(/\n$/, '').trim();
      for (let i = 0; i < lines.length; i++) {
        const open = matchFenceLine(lines[i]);
        if (!open) continue;
        // 结束围栏必须与本围栏同属一个引用块，否则块边界会算到引用块外
        const close = findFenceClose(lines, i, open.prefix);
        if (close < 0) continue;
        const buf = [];
        for (let j = i + 1; j < close; j++) {
          buf.push(stripFencePrefix(lines[j], open.prefix));
        }
        const blockCode = buf.join('\n').replace(/\n$/, '').trim();
        // 空块必须显式判等：blockCode 为空时 includes('') 恒为真，任意围栏行（含结束围栏）
        // 都会通过，于是「更改类型」会定位到毫不相干的代码块上
        if (!blockCode || !code) {
          if (blockCode === code) return i;
          continue;
        }
        if (blockCode === code || blockCode.includes(code) || code.includes(blockCode)) return i;
      }
      } else if (el.tagName === 'BLOCKQUOTE') {
        for (let i = 0; i < lines.length; i++) {
          if (/^\s*>/.test(lines[i])) {
            const buf = [];
            let j = i;
            while (j < lines.length && /^\s*>/.test(lines[j])) {
              buf.push(lines[j].replace(/^\s*>\s?/, ''));
              j++;
            }
            const joined = buf.join(' ').replace(/\s+/g, ' ').trim();
              const normalizedText = text.replace(/\s+/g, ' ').trim();
            if (joined === normalizedText) return i;
          }
        }

    } else if (/^H[1-6]$/.test(el.tagName)) {
      const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp('^\\s*#{1,6}\\s+' + escaped + '\\s*$');
      for (let i = 0; i < lines.length; i++) {
        if (re.test(lines[i])) return i;
      }
    } else if (el.tagName === 'LI') {
      const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp('^\\s*(?:[-*+]|\\d+\\.)\\s+' + escaped + '\\s*$');
      for (let i = 0; i < lines.length; i++) {
        if (re.test(lines[i])) return i;
      }
    } else {
      const textNorm = text.replace(/\s+/g, ' ').trim();
      for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (!t) continue; // 跳过空行，避免 text.includes('') 误命中空行
        if (t === text) return i;
        if (t.includes(text)) return i;
        const tStripped = t.replace(ALLOWED_HTML_TAG_RE, ' ').replace(/\s+/g, ' ').trim();
        if (tStripped && (tStripped.includes(textNorm) || textNorm.includes(tStripped))) return i;
      }
    }

    return fallbackLine;
  }

  // ---------- 编辑器聚焦：避免进入编辑时视图跳动 ----------
  // 直接 textarea.focus() 有两个副作用：
  //   1) 浏览器会把聚焦的编辑框「滚动进可视区」；
  //   2) 光标默认落在文本末尾，于是把「高编辑框 + 末尾光标」一起滚进视野。
  // 长文档里右键编辑正文/代码块就会突然跳到最下方，因此这里改为：
  // 聚焦但不滚动 + 光标置开头 + 编辑框内部滚回顶部。
  function focusEditorAtStart(editor) {
    try {
      editor.focus({ preventScroll: true });
    } catch (e) {
      editor.focus(); // 老浏览器不支持 preventScroll 选项
    }
    try {
      editor.setSelectionRange(0, 0);
    } catch (e) {
      // 某些类型不支持 setSelectionRange，忽略
    }
    editor.scrollTop = 0;
  }

  // 记录正文滚动位置（.content 为滚动容器）；替换 DOM 前后各调用一次
  function captureContentScroll() {
    const contentEl = document.querySelector('.content');
    return {
      content: contentEl ? contentEl.scrollTop : 0,
      win: window.scrollY || window.pageYOffset || 0
    };
  }

  function restoreContentScroll(saved) {
    if (!saved) return;
    const contentEl = document.querySelector('.content');
    if (contentEl) contentEl.scrollTop = saved.content;
    window.scrollTo(0, saved.win);
  }

  // 列表项里「属于嵌套内容」的块级标签：这些是渲染器放在 <li> 内部的子项
  // （子列表 / 围栏代码块 / 引用块 / 表格 / 嵌套段落…），编辑列表项时必须原样保留，
  // 否则会像旧实现那样「一编辑列表项，它下面的子项全消失」。
  // 其余元素（strong / em / del / code / img / input / a / font / br）都是本项自己的**行内**内容，
  // 已经整体出现在编辑框里，应当移除。
  const NESTED_BLOCK_TAGS = {
    P: 1, UL: 1, OL: 1, PRE: 1, BLOCKQUOTE: 1, TABLE: 1, HR: 1,
    H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1
  };

  function startEditTextElement(el) {
    const fallbackLine = parseInt(el.getAttribute('data-source-line'), 10);
    const sourceLine = resolveSourceLine(el, isNaN(fallbackLine) ? -1 : fallbackLine);
    if (sourceLine < 0) {
      toast('无法定位到源码行');
      return;
    }

    const allLines = state.currentText ? state.currentText.split('\n') : [];
    let endLine = sourceLine;
    if (el.tagName === 'BLOCKQUOTE') {
      while (endLine + 1 < allLines.length && /^\s*>/.test(allLines[endLine + 1])) endLine++;
    } else if (el.tagName === 'LI' || /^H[1-6]$/.test(el.tagName)) {
      endLine = sourceLine;
    } else {
      while (endLine + 1 < allLines.length &&
             allLines[endLine + 1].trim() !== '' &&
             !/^(#{1,6})\s/.test(allLines[endLine + 1]) &&
             !/^\s*```/.test(allLines[endLine + 1]) &&
             !/^\s*>\s?/.test(allLines[endLine + 1]) &&
             !/^\s*([-*+]|\d+\.)\s+/.test(allLines[endLine + 1])) {
        endLine++;
      }
    }

    // 引用块：编辑框里隐藏 "> " 前缀（与代码块编辑框隐藏 ``` 同理），保存时再原样加回。
    // 缩进保留在内容里（matchQuotePrefix 只吃一个可选空格），因此逐字节还原。
    const quotePrefix = el.tagName === 'BLOCKQUOTE'
      ? (matchQuotePrefix(allLines[sourceLine]) || '> ')
      : '';
    const rawBlock = allLines.slice(sourceLine, endLine + 1).join('\n').replace(/\r/g, '').replace(/\n$/, '');
    const oldRaw = quotePrefix
      ? rawBlock.split('\n').map(function (l) { return stripQuotePrefix(l, quotePrefix); }).join('\n')
      : rawBlock;
    const savedScroll = captureContentScroll();
    const textarea = document.createElement('textarea');
    textarea.className = 'inline-editor';
    textarea.name = 'inline-editor';
    textarea.autocomplete = 'off';
    textarea.value = oldRaw;
    textarea.style.width = '100%';
    
    // 列表项：只清掉「本项自己的行内内容」，**保留嵌套子元素**（子列表 / 代码块 / 引用块…）。
    //
    // 旧写法一律 el.innerHTML = '' 会把整棵子树一起抹掉 —— 因为渲染器把嵌套内容放在 <li> 内部
    // （22-core-inline-html.js 的 builtinParseList 写的是 '<li …>' + inner + nestedHtml + '</li>'），
    // 于是「编辑一个列表项」时它下面的子项全部从屏幕上消失。
    // 源码层面其实没丢（列表项只编辑自己那一行，endLine = sourceLine，子树的行原样保留），
    // 所以这里只需保住 DOM：编辑期间子项仍然可见，保存后整篇重渲染也照旧。
    if (el.tagName === 'LI') {
      Array.prototype.slice.call(el.childNodes).forEach(function (node) {
        // 元素节点且属于嵌套块级内容 → 保留；文本节点与行内标签 → 移除
        if (node.nodeType === 1 && NESTED_BLOCK_TAGS[node.tagName]) return;
        el.removeChild(node);
      });
      el.insertBefore(textarea, el.firstChild);
    } else {
      el.innerHTML = '';
      el.appendChild(textarea);
    }

    // 高度跟随内容：单行内容就是一行高，输入换行即增高、删回即缩回。
    // 不加 preHeight 下限——那会让单行段落的编辑框仍撑到原块高度。
    function autoResizeInlineEditor() {
      textarea.style.height = 'auto';
      textarea.style.height = textarea.scrollHeight + 'px';
    }
    textarea.addEventListener('input', autoResizeInlineEditor);

    autoResizeInlineEditor();

    focusEditorAtStart(textarea);
    restoreContentScroll(savedScroll);

    let finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      const newValue = textarea.value.replace(/\n$/, '');
      if (newValue === oldRaw) {
          // 跨渲染保存/恢复滚动，避免「未修改也闪一下」
          const saved = captureContentScroll();
          renderMarkdown(state.currentText);
          restoreContentScroll(saved);
          return;
        }
      const lines = state.currentText.split('\n');
      let newLines = newValue.split('\n');
      if (quotePrefix) {
        // 把隐藏掉的引用前缀加回每一行。空行只写前缀本身（去掉行尾空白），
        // 否则空行会把引用块截断，其后的行会掉出引用块（与代码块编辑同理）。
        const blankPrefix = quotePrefix.replace(/[ \t]+$/, '');
        newLines = newLines.map(function (l) {
          return l.trim() === '' ? blankPrefix : quotePrefix + l;
        });
      }
      // 内容被清空（整块只剩空白）→ 整行一起删除，而不是写回一个空行。
      // 写回空行会把列表从中间截断：渲染器里同级列表项之间的空行会终止列表
      // （`- a` / 空行 / `- c` 渲染成 2 个 <ul>），用户看到的就是「列表不再连续」。
      // 引用块除外：它的 "> " 前缀在编辑框里是隐藏的，空行靠前缀维持引用结构，
      // 整块删掉会连引用一起没了，所以仍按上面的原逻辑写回前缀行。
      if (!quotePrefix && newLines.every(function (l) { return l.trim() === ''; })) {
        const gone = deleteSourceLines(lines, sourceLine, endLine);
        const absorbed = gone.from < sourceLine || gone.to > endLine;
        applySourceChange(lines.join('\n'));
        toast('已删除该行' + (absorbed ? '（连同列表项之间的空行）' : ''));
        return;
      }
      lines.splice(sourceLine, endLine - sourceLine + 1, ...newLines);
      applySourceChange(lines.join('\n'));
    }
    textarea.addEventListener('blur', finish);
    textarea.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        textarea.blur();
      }
    });
  }
