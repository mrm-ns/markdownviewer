  // ---------- 初始化 ----------
  // 打开单个文件：优先用 showOpenFilePicker（拿到可写句柄，编辑可写回原文件），
  // 不支持时（非安全上下文 / 老浏览器）回退到传统 <input type="file">
  async function openSingleFile() {
    if (window.showOpenFilePicker) {
      try {
        const handles = await window.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'Markdown 文档',
              accept: { 'text/markdown': ['.md', '.markdown', '.mdown', '.mkd'] }
            },
            {
              // 代码 / 配置文件：统一用 text/plain 分组（实际过滤依据是扩展名列表）
              description: '文本 / 代码 / 配置文件',
              accept: {
                'text/plain': ['.txt', '.py', '.sh', '.bash', '.zsh', '.ksh', '.js',
                               '.json', '.yaml', '.yml', '.ini', '.conf', '.sql', '.promql']
              }
            }
          ]
        });
        if (!handles || !handles.length) return;
        const handle = handles[0];
        const file = await handle.getFile();
        appendFileItem({ path: file.name, name: file.name, file: file, fileHandle: handle });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return; // 用户取消选择
        console.warn('[Markdown Viewer] showOpenFilePicker 失败，回退到文件输入框', e);
      }
    }
    const fileInput = document.getElementById('file-input');
    fileInput.value = '';
    fileInput.click();
  }

  // === BIND_EVENTS_BEGIN ===
  // 事件绑定按「功能域」拆成若干命名子函数。
  // 为什么拆：原来这里是单个 1400+ 行、最深 9 层嵌套的函数，改任何一处都要在
  // 深层缩进里定位，极易改错。拆开后每个功能域一个函数，改侧边栏就只看 bindSidebarEvents。
  // 子函数之间没有调用关系，顺序无关；由 bindEvents 统一调度。
  //
  // ⚠ 跨功能域共用的辅助函数必须放在这里（IIFE 顶层），不能塞进某个子函数里：
  //   拆分前它们都是 bindEvents 内部的嵌套函数，所有调用点都在同一个函数里，天然可见；
  //   拆开后若把它们留在某个子函数内，其它子函数调用就会 ReferenceError（踩过）：
  //   closeExportMenu 曾被留在 bindContentMenuEvents 里，
  //   而 bindFileOpenEvents 也调用它 → 点「打开默认目录」直接抛
  //   "closeExportMenu is not defined"。
  //   以后新增子函数时，先确认它调用的辅助函数是不是定义在别的子函数里。

  // 关闭「导出 ▾」下拉（被 bindContentMenuEvents 与 bindFileOpenEvents 共用）
  // 每次现查元素而不是缓存引用：本函数在 bind* 之前就可能被调用，
  // 且 element 引用留在子函数里会重新引入上面说的作用域问题。
  function closeExportMenu() {
    var menu = document.getElementById('export-dropdown-menu');
    if (menu) menu.hidden = true;
  }

  // 切换「导出 ▾」下拉的展开 / 收起
  function toggleExportMenu() {
    var menu = document.getElementById('export-dropdown-menu');
    if (!menu) return;
    menu.hidden = !menu.hidden;
  }

  function bindEvents() {
    // Esc 层栈（v1.1.43）：**唯一**的 document 级 keydown 监听。
    // 必须最先绑：later 绑定的子域若还留着 Esc 分支就会抢先响应（现已全部清空）。
    bindEscapeLayerStack();
    bindFileOpenEvents();
    bindThemeDrawerEvents();
    bindReadingSettingsEvents(); // 设置抽屉：阅读与显示（字号/注释斜体/图片背景）
    bindSettingsSectionEvents(); // 设置抽屉：分组折叠（记 localStorage）+ PDF 区首次展开时刷预览
    bindSidebarEvents();
    bindSidebarMenuEvents();
    bindTrashEvents(); // 回收站（v1.1.42）：还原 / 两步确认清空
    bindContentMenuEvents();
    bindContentJumpEvents();
    bindCodeToolbarEvents(); // 代码块工具条（v1.1.40）：复制 / 折行（事件委托）
    // 工具栏 / 侧栏的快捷交互（一键深色、侧栏拖宽）
    bindQuickToggleEvents();
    // 整页编辑弹层（v1.1.26）：保存 / 取消 / Ctrl+S / Tab 缩进
    bindPageEditorEvents();
    bindGlobalEvents();
  }

  // 整页编辑弹层的事件绑定（v1.1.26）。只在启动时绑一次 ——
  // 弹层是 index.html 里的**常驻节点**（不像分块编辑框那样每次编辑都新建一个），
  // 所以不能写在 openPageEditor() 里，否则每开一次就多叠一套监听。
  function bindPageEditorEvents() {
    const overlay = document.getElementById('page-editor');
    const textarea = document.getElementById('page-editor-textarea');
    const saveBtn = document.getElementById('btn-page-editor-save');
    const cancelBtn = document.getElementById('btn-page-editor-cancel');
    const closeBtn = document.getElementById('btn-page-editor-close');
    if (saveBtn) saveBtn.addEventListener('click', savePageEditor);
    if (cancelBtn) cancelBtn.addEventListener('click', requestClosePageEditor);
    if (closeBtn) closeBtn.addEventListener('click', requestClosePageEditor);
    // 点遮罩空白处关闭：判 event.target === overlay，点弹层内部不关（与图片弹层同口径）
    if (overlay) {
      overlay.addEventListener('mousedown', function (e) {
        if (e.target === overlay) requestClosePageEditor();
      });
    }
    if (!textarea) return;

    textarea.addEventListener('input', function () {
      // 一旦继续输入，「放弃修改」的武装状态复位：避免「刚确认丢弃 → 又改了两行 → 一按 Esc 就丢」
      pageEditorDiscardArmed = false;
      // 状态行要数行数与字符数（O(n)）：十万行级别的文档每按一键都全篇扫会掉帧，
      // 这里只防抖状态刷新；「是否脏」本身是 O(n) 比较，同样受益。
      if (pageEditorStatusTimer) clearTimeout(pageEditorStatusTimer);
      pageEditorStatusTimer = setTimeout(function () {
        pageEditorStatusTimer = null;
        updatePageEditorStatus();
      }, 150);
    });
    textarea.addEventListener('keydown', function (e) {
      if (e.key === 'Tab') {
        // 整页编辑是在写源码：Tab 必须缩进，不能跳走焦点
        e.preventDefault();
        // Tab 是直接改 value，**不会触发 input 事件** —— 武装状态必须在这里也复位，
        // 否则「确认放弃 → 按一次 Tab 又改了内容 → 再按一次 Esc」会把改动静默丢掉。
        pageEditorDiscardArmed = false;
        const res = pageEditorIndentSelection(
          textarea.value, textarea.selectionStart, textarea.selectionEnd, !!e.shiftKey
        );
        textarea.value = res.text;
        try {
          textarea.setSelectionRange(res.start, res.end);
        } catch (err) {
          // 忽略：不支持选区操作的环境不影响文本本身
        }
        updatePageEditorStatus();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        savePageEditor();
        return;
      }
      // Esc 不在这里处理：v1.1.43 起统一交给 layerStack 的唯一 document 级监听
      // （弹层打开时它已在栈顶，一次 Esc 只关它；textarea 里的 keydown 会冒泡到 document）。
    });
    // document 级兜底（只在弹层打开时生效）：焦点落在「保存 / 取消 / ✕」按钮上时，
    // textarea 上的 keydown 收不到事件 —— Ctrl+S 仍要能保存。
    // （Esc 已不需要这里兜底：layerStack 的监听本来就在 document 上，与焦点无关。）
    document.addEventListener('keydown', function (e) {
      if (!isPageEditorOpen()) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        savePageEditor();
      }
    });
  }

  // 工具栏 / 侧栏快捷交互（v1.1.25）：一键深色 + 侧栏宽度拖拽。
  // 两者都只碰 CSS 变量 / localStorage，不重建正文 DOM，代价可以忽略。
  function bindQuickToggleEvents() {
    const darkBtn = document.getElementById('btn-toggle-dark');
    if (darkBtn) {
      darkBtn.addEventListener('click', toggleDarkMode);
    }
    bindSidebarResize();
  }

  // 侧栏拖宽：mousedown 时才把 mousemove / mouseup 挂到 document，
  // 这样鼠标拖到正文、甚至拖出窗口也不会丢事件；松手立刻摘掉，避免常驻监听。
  function bindSidebarResize() {
    const resizer = document.getElementById('sidebar-resizer');
    if (!resizer) return;
    let dragging = false;
    let startX = 0;
    let startWidth = 0;

    function onMove(e) {
      if (!dragging) return;
      applySidebarWidth(startWidth + (e.clientX - startX));
    }

    function onUp() {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove('resizing-sidebar');
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      saveSidebarWidth(state.sidebarWidth);
    }

    resizer.addEventListener('mousedown', function (e) {
      if (e.button !== 0 || state.sidebarCollapsed) return;
      dragging = true;
      startX = e.clientX;
      startWidth = state.sidebarWidth || SIDEBAR_WIDTH_DEFAULT;
      document.body.classList.add('resizing-sidebar');
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      e.preventDefault();   // 否则拖拽会变成「选中一片文字」
    });

    // 双击回到默认宽度（拖窄了不必一点点拖回来）
    resizer.addEventListener('dblclick', function () {
      applySidebarWidth(SIDEBAR_WIDTH_DEFAULT);
      saveSidebarWidth(SIDEBAR_WIDTH_DEFAULT);
    });
  }

  // 打开文件 / 打开文件夹 / 默认目录下拉
  function bindFileOpenEvents() {
    const fileInput = document.getElementById('file-input');
    const folderInput = document.getElementById('folder-input');
    const themeInput = document.getElementById('theme-input');

    document.getElementById('btn-open-file').addEventListener('click', openSingleFile);

      document.getElementById('btn-reload-file').addEventListener('click', function () {
        if (!state.currentPath) {
          toast('当前没有打开文件');
          return;
        }
        const item = state.files.find(function (f) { return f.path === state.currentPath; });
        if (!item) {
          toast('找不到当前文件');
          return;
        }
        // 刷新当前文件：保留当前滚动位置，不跳回顶部
        openFile(item, true).then(function () {
          toast('文件已刷新');
        });
      });


    // 打开文件夹：先走目录选择器（可写回磁盘），失败/取消再退回 webkitdirectory 输入框
    const openFolderFlow = async function () {
      let result = false;
      try {
        result = await openDirectoryPicker();
      } catch (e) {
        console.error('[Markdown Viewer] 打开目录失败', e);
      }
      if (result === 'aborted') return; // 用户取消，不再弹出第二个对话框
      if (result === 'special') state.pendingCompatibleNote = true;
      if (result !== true) {
        folderInput.value = '';
        folderInput.click();
      } else {
        // v1.1.47：打开目录成功后再问一次「工作区根路径」（问过就不再问）。
        // **不等待结果、也不因取消而中断** —— 目录已经打开了，这只是可选的补充信息（§6.14 口径）。
        askWorkspaceRootOnce();
      }
    };
    document.getElementById('btn-open-folder').addEventListener('click', openFolderFlow);

    // 欢迎页（v1.1.46）：空状态里的两个行动入口只做转发，不复制打开逻辑。
    // 节点用 if 判空 —— 欢迎页节点若被移除，这里不该抛错拖垮整页初始化。
    const welcomeOpenFile = document.getElementById('welcome-open-file');
    if (welcomeOpenFile) welcomeOpenFile.addEventListener('click', openSingleFile);
    const welcomeOpenFolder = document.getElementById('welcome-open-folder');
    if (welcomeOpenFolder) welcomeOpenFolder.addEventListener('click', openFolderFlow);

      // 「默认目录 ▾」下拉：打开默认目录 / 设定默认目录
      var defaultDirMenuBtn = document.getElementById('btn-default-dir-menu');
      var defaultDirMenu = document.getElementById('default-dir-menu');
      function toggleDefaultDirMenu() {
        if (defaultDirMenu) defaultDirMenu.hidden = !defaultDirMenu.hidden;
      }
      function closeDefaultDirMenu() {
        if (defaultDirMenu) defaultDirMenu.hidden = true;
      }
      if (defaultDirMenuBtn) {
        defaultDirMenuBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          toggleDefaultDirMenu();
        });
      }
      if (defaultDirMenu) {
        defaultDirMenu.addEventListener('click', function (e) {
          e.stopPropagation();
        });
      }
      const openDefaultDirBtn = document.getElementById('btn-open-default-dir');
      if (openDefaultDirBtn) {
        openDefaultDirBtn.addEventListener('click', function () {
          closeDefaultDirMenu();
          closeExportMenu();
          // v1.1.47：打开默认目录后同样补问一次工作区根路径（未设置且没问过时才会真的弹，
          // 取消不影响目录已经打开 —— TASKLIST 验收要求「取消录入不阻断打开目录」）。
          const done = openDefaultDirectoryManually();
          if (done && typeof done.then === 'function') done.then(function () { askWorkspaceRootOnce(); });
        });
      }
      const setDefaultDirBtn = document.getElementById('btn-set-default-dir');
      if (setDefaultDirBtn) {
        setDefaultDirBtn.addEventListener('click', function () {
          closeDefaultDirMenu();
          closeExportMenu();
          // v1.1.47：设定默认目录后补录 / 修改工作区根路径（已设置过就只更新，不打断）
          const done = setCurrentDirectoryAsDefault();
          if (done && typeof done.then === 'function') done.then(function () { askWorkspaceRootOnce(); });
        });
      }
      // v1.1.47（BUG.md BUG-01）：「工作区根路径…」是「系统绝对路径」的**主动**入口 ——
      // 上面两处是「打开 / 设定目录时顺带问」，这里是用户随时补录、修改、清除的入口。
      // 与设置抽屉里的同名输入框共用 saveWorkspaceRoot()，两边不会出现两个口径。
      const workspaceRootDirBtn = document.getElementById('btn-workspace-root-dir');
      if (workspaceRootDirBtn) {
        workspaceRootDirBtn.addEventListener('click', function () {
          closeDefaultDirMenu();
          closeExportMenu();
          showWorkspaceRootDialog({}, function (value) {
            const saved = saveWorkspaceRoot(value);
            markWorkspaceRootAsked();
            const input = document.getElementById('workspace-root-input');
            if (input) input.value = saved;
            toast(saved
              ? '已保存工作区根路径：复制文件路径将得到系统绝对路径'
              : '已清除工作区根路径：复制文件路径仍是工作区相对路径');
          });
        });
      }
      // 点页面其他位置关闭默认目录下拉
      document.addEventListener('click', function () {
        closeDefaultDirMenu();
      });


  }

  // 主题抽屉 / 配色编辑器 / PDF 预览 / 主题导入导出
  function bindThemeDrawerEvents() {
    // 这三个 input 的 change 监听属于本功能域（导入主题文件 / 快速打开文件与文件夹）。
    // 拆分前它们声明在 bindEvents 顶部被全函数共享；拆成子函数后必须在本函数内重新获取，
    // 否则会出现「声明在别的子函数里、这里却引用」的未定义错误（拆分时踩过）。
    const fileInput = document.getElementById('file-input');
    const folderInput = document.getElementById('folder-input');
    const themeInput = document.getElementById('theme-input');

    // 设置抽屉（标题栏齿轮）：开合 + 里面的行为开关
    const btnSettings = document.getElementById('btn-settings');
    const btnCloseSettings = document.getElementById('btn-close-settings');
    const settingsMask = document.getElementById('settings-drawer-mask');
    if (btnSettings) btnSettings.addEventListener('click', openSettingsDrawerExclusive);
    if (btnCloseSettings) btnCloseSettings.addEventListener('click', closeSettingsDrawer);
    if (settingsMask) settingsMask.addEventListener('click', closeSettingsDrawer);

    // 链接打开方式（两个独立开关）：纯行为开关，不需要重渲染 ——
    // 判定发生在点击时（见 bindContentJumpEvents），改完立刻生效。
    const openLinksToggle = document.getElementById('open-external-links-new-tab-toggle');
    if (openLinksToggle) {
      openLinksToggle.addEventListener('change', function () {
        state.settings.openLinksInNewTab = this.checked;
        saveSettings();
      });
    }
    const openInternalLinksToggle = document.getElementById('open-internal-links-new-tab-toggle');
    if (openInternalLinksToggle) {
      openInternalLinksToggle.addEventListener('change', function () {
        state.settings.openInternalLinksInNewTab = this.checked;
        saveSettings();
        // 提示「只在默认目录下生效」这一前提，改完开关立刻说清楚，别等用户点了链接才发现
        if (this.checked && !state.isDefaultSession) {
          toast('当前文件夹不是「默认目录」，文档链接仍会在应用内打开');
        }
      });
    }

    // 工作区根路径（v1.1.47，BUG.md BUG-01）：设置抽屉里唯一的手动修改入口。
    // 「保存」走 normalizeWorkspaceRoot（唯一校验入口），非法 / 空值一律按「清除」处理；
    // 「清除」把值置空后继续复制相对路径 —— 用户必须能反悔（这值会误导复制结果，见 TASKLIST 风险项）。
    const workspaceRootInput = document.getElementById('workspace-root-input');
    const workspaceRootSaveBtn = document.getElementById('btn-workspace-root-save');
    const workspaceRootClearBtn = document.getElementById('btn-workspace-root-clear');
    const workspaceRootPickBtn = document.getElementById('btn-workspace-root-pick');
    // 「📁 选择」只在有本地服务器时可用（file:// 下置灰 + title 说明原因）：
    // 弹框由 serve.py 用系统原生对话框完成，浏览器自己拿不到目录的系统路径（§6.27）。
    markWorkspacePickButton(workspaceRootPickBtn, '\uD83D\uDCC1 \u9009\u62E9');
    if (workspaceRootPickBtn) {
      workspaceRootPickBtn.addEventListener('click', function () {
        runWorkspaceRootPick(workspaceRootPickBtn, function (path) {
          const saved = saveWorkspaceRoot(path);
          markWorkspaceRootAsked();
          if (workspaceRootInput) workspaceRootInput.value = saved;
          toast(saved
            ? '\u5DF2\u4FDD\u5B58\u5DE5\u4F5C\u533A\u6839\u8DEF\u5F84\uFF1A\u590D\u5236\u6587\u4EF6\u8DEF\u5F84\u5C06\u5F97\u5230\u7CFB\u7EDF\u7EDD\u5BF9\u8DEF\u5F84'
            : '\u6CA1\u80FD\u4FDD\u5B58\u5DE5\u4F5C\u533A\u6839\u8DEF\u5F84\uFF1A\u590D\u5236\u6587\u4EF6\u8DEF\u5F84\u4ECD\u662F\u5DE5\u4F5C\u533A\u76F8\u5BF9\u8DEF\u5F84');
        });
      });
    }
    if (workspaceRootSaveBtn) {
      workspaceRootSaveBtn.addEventListener('click', function () {
        const saved = saveWorkspaceRoot(workspaceRootInput ? workspaceRootInput.value : '');
        if (workspaceRootInput) workspaceRootInput.value = saved;
        if (saved) {
          toast('已保存工作区根路径：复制文件路径将得到系统绝对路径');
        } else {
          toast('已清除工作区根路径：复制文件路径仍是工作区相对路径');
        }
      });
    }
    if (workspaceRootClearBtn) {
      workspaceRootClearBtn.addEventListener('click', function () {
        saveWorkspaceRoot('');
        if (workspaceRootInput) workspaceRootInput.value = '';
        toast('已清除工作区根路径：复制文件路径仍是工作区相对路径');
      });
    }
    if (workspaceRootInput) {
      // 回车 = 保存（与弹层口径一致）；输入时不做实时落盘，避免半截路径被写进 localStorage
      workspaceRootInput.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (workspaceRootSaveBtn) workspaceRootSaveBtn.click();
      });
    }

    fileInput.addEventListener('change', function () {
      if (fileInput.files.length) appendFiles(fileInput.files);
    });

    folderInput.addEventListener('change', function () {
      if (folderInput.files.length) {
        // 打开文件夹：不自动打开第一篇，回到欢迎界面由用户点击
        indexFiles(folderInput.files, false);
        if (state.pendingCompatibleNote) {
          state.pendingCompatibleNote = false;
          toast('该目录受浏览器安全限制，已用兼容模式打开：只能浏览，编辑保存在浏览器缓存');
        }
        // v1.1.47：兼容模式（webkitdirectory 快照）也走同一个「问一次根路径」入口
        askWorkspaceRootOnce();
      }
    });

    themeInput.addEventListener('change', function () {
      const file = themeInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const imported = JSON.parse(reader.result);
          if (!imported || typeof imported !== 'object') throw new Error('格式不正确');
          const base = completeTheme(imported);
            const userTheme = {
              name: 'user-theme-' + Date.now(),
              label: (file.name || '导入主题').replace(/\.json$/i, ''),
              isDark: base.isDark,
              colors: base.colors,
              customCSS: base.customCSS || ''
            };
            state.userThemes.push(userTheme);
            saveUserThemes();
            renderThemePresets();
            state.theme = completeTheme(userTheme);
            state.theme.name = userTheme.name;
          // state.theme.name = 'custom';
          applyTheme();
          renderThemeEditor();
          saveThemeToStorage();
          // 如果导入的主题包含 PDF 配色，一并恢复
          if (imported.pdfColors && typeof imported.pdfColors === 'object') {
            Object.keys(PDF_BASE_COLORS).forEach(function (k) {
              if (imported.pdfColors[k] && /^#[0-9a-fA-F]{6}$/.test(imported.pdfColors[k])) {
                state.pdfColors[k] = imported.pdfColors[k];
              }
            });
            savePdfColors();
            renderPdfThemeEditor();
          }
          toast('主题导入成功，已添加到预设主题');
        } catch (err) {
          toast('导入失败：' + err.message);
        }
      };
      reader.readAsText(file, 'utf-8');
      themeInput.value = '';
    });

      document.getElementById('btn-save-theme').addEventListener('click', function () {
        const currentName = state.theme.name;
        const existing = state.userThemes.find(function (t) { return t.name === currentName; });
        const defaultLabel = existing
          ? existing.label
          : (currentName && currentName.indexOf('user-theme-') !== 0 ? currentName : '我的主题');
        const inputName = window.prompt('请输入主题名称：', defaultLabel);
        if (!inputName) return;
        const themeName = inputName.trim();
        if (!themeName) return;
        const data = themeExportData();

        if (existing) {
          existing.label = themeName;
          existing.colors = data.colors;
          existing.isDark = data.isDark;
          existing.customCSS = data.customCSS || '';
          state.theme.name = existing.name;
          
        } else {
          const userTheme = {
            name: 'user-theme-' + Date.now(),
            label: themeName,
            isDark: data.isDark,
            colors: data.colors,
            customCSS: data.customCSS || ''
          };
          state.userThemes.push(userTheme);
          state.theme.name = userTheme.name;
          
        }

        saveUserThemes();
        renderThemePresets();
          document.getElementById('theme-preset').value = state.theme.name;

        saveThemeToStorage();
        toast('主题已保存到预设主题');
      });


    document.getElementById('btn-export').addEventListener('click', function () {
      const data = JSON.stringify(themeExportData(), null, 2);
      download('markdown-theme.json', data, 'application/json');
      toast('主题已导出');
    });

    document.getElementById('btn-import').addEventListener('click', function () {
      themeInput.value = '';
      themeInput.click();
    });

    document.getElementById('btn-reset-theme').addEventListener('click', function () {
      const name = document.getElementById('theme-preset').value;
      setTheme(name);
      toast('已恢复预设：' + (THEMES[name] ? THEMES[name].label : name));
    });

    document.getElementById('btn-copy-theme').addEventListener('click', function () {
      const data = JSON.stringify(themeExportData(), null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(data).then(function () {
          toast('主题 JSON 已复制');
        }).catch(function () {
          toast('复制失败，请手动复制');
        });
      } else {
        const ta = document.createElement('textarea');
        ta.value = data;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
          toast('主题 JSON 已复制');
        } catch (e) {
          toast('复制失败，请手动复制');
        }
        document.body.removeChild(ta);
      }
    });

    document.getElementById('btn-download-theme').addEventListener('click', function () {
      const data = JSON.stringify(themeExportData(), null, 2);
      download('markdown-theme.json', data, 'application/json');
      toast('主题 JSON 已下载');
    });

    document.getElementById('theme-preset').addEventListener('change', function () {
      setTheme(this.value);
    });

    // 外观切换（v1.1.28）：浅色 / 深色两个主题槽 + 一键切换。
    // 状态与落盘全在 50-ui-theme.js（applyThemeSlot / toggleAppearance /
    // renderAppearanceSwitch），这里只转接点击。
    // 原来的「深色界面」复选框已随抽屉改版移除，它的 change 监听也一并删除。
    const appearanceLightBtn = document.getElementById('appearance-light');
    if (appearanceLightBtn) {
      appearanceLightBtn.addEventListener('click', function () { applyThemeSlot('light'); });
    }
    const appearanceDarkBtn = document.getElementById('appearance-dark');
    if (appearanceDarkBtn) {
      appearanceDarkBtn.addEventListener('click', function () { applyThemeSlot('dark'); });
    }
    const toggleAppearanceBtn = document.getElementById('btn-toggle-appearance');
    if (toggleAppearanceBtn) {
      toggleAppearanceBtn.addEventListener('click', function () { toggleAppearance(); });
    }

    document.getElementById('custom-css').addEventListener('input', function () {
        saveCurrentTheme();
      });

      document.getElementById('color-editor').addEventListener('input', function (event) {
        const target = event.target;
        const container = document.getElementById('color-editor');
        if (!container) return;
        if (target.matches('[data-color-key]')) {
          const key = target.getAttribute('data-color-key');
          const textInput = container.querySelector('[data-text-key="' + key + '"]');
          if (textInput) textInput.value = target.value;
        } else if (target.matches('[data-text-key]')) {
          const key = target.getAttribute('data-text-key');
          const colorInput = container.querySelector('[data-color-key="' + key + '"]');
          if (colorInput && /^#[0-9a-fA-F]{6}$/.test(target.value)) {
            colorInput.value = target.value;
          }
        }
        saveCurrentTheme();
      });

      // PDF 配色编辑器：同步色块与输入框，自动保存
      var pdfColorEditor = document.getElementById('pdf-color-editor');
      if (pdfColorEditor) {
        pdfColorEditor.addEventListener('input', function (event) {
          const target = event.target;
          const container = pdfColorEditor;
          if (target.matches('[data-color-key]')) {
            const key = target.getAttribute('data-color-key');
            const textInput = container.querySelector('[data-text-key="' + key + '"]');
            if (textInput) textInput.value = target.value;
          } else if (target.matches('[data-text-key]')) {
            const key = target.getAttribute('data-text-key');
            const colorInput = container.querySelector('[data-color-key="' + key + '"]');
            if (colorInput && /^#[0-9a-fA-F]{6}$/.test(target.value)) {
              colorInput.value = target.value;
            }
          }
          state.pdfColors = readColorEditor('pdf-color-editor');
          savePdfColors();
          refreshPdfPreviewDebounced();
        });

        // PDF 版式编辑器：改完就夹取回显、保存、刷新预览
        var pdfLayoutEditor = document.getElementById('pdf-layout-editor');
        if (pdfLayoutEditor) {
          pdfLayoutEditor.addEventListener('input', function (event) {
            if (event.target.matches('[data-layout-key]')) applyPdfLayoutEditor();
          });
          pdfLayoutEditor.addEventListener('change', function (event) {
            if (event.target.matches('[data-layout-key]')) applyPdfLayoutEditor();
          });
        }
      }

      // 即时样式预览 / 真实 PDF 预览
      var pdfPreviewOpenBtn = document.getElementById('btn-pdf-preview-real');
      if (pdfPreviewOpenBtn) {
        pdfPreviewOpenBtn.addEventListener('click', openPdfPreviewModal);
      }
      var pdfPreviewRegenBtn = document.getElementById('btn-pdf-preview-regen');
      if (pdfPreviewRegenBtn) {
        pdfPreviewRegenBtn.addEventListener('click', generatePdfPreview);
      }
      var pdfPreviewCloseBtn = document.getElementById('btn-pdf-preview-close');
      if (pdfPreviewCloseBtn) {
        pdfPreviewCloseBtn.addEventListener('click', closePdfPreviewModal);
      }
      var pdfPreviewModal = document.getElementById('pdf-preview-modal');
      if (pdfPreviewModal) {
        pdfPreviewModal.addEventListener('click', function (event) {
          if (event.target === pdfPreviewModal) closePdfPreviewModal();
        });
      }
      // 图片放大预览弹层：点遮罩空白处 / 点 ✕ / 按 Esc 都能关
      var imageLightbox = document.getElementById('image-lightbox');
      if (imageLightbox) {
        imageLightbox.addEventListener('click', function (event) {
          // 只有点到遮罩本身才关；点图片不关（✕ 有自己的处理，且关闭函数本身幂等）
          if (event.target === imageLightbox) closeImageLightbox();
        });
      }
      var imageLightboxCloseBtn = document.getElementById('image-lightbox-close');
      if (imageLightboxCloseBtn) {
        imageLightboxCloseBtn.addEventListener('click', closeImageLightbox);
      }

      // 图片缩放（v1.1.27）：滚轮以光标为锚点 / 拖动平移 / 工具条按钮 / 双击切换适应与原始大小。
      // 状态与位移计算全在 50-ui-theme.js（setImageLightboxZoom 等），这里只做事件转接。
      if (imageLightbox) {
        imageLightbox.addEventListener('wheel', function (event) {
          if (imageLightbox.hidden) return;
          event.preventDefault(); // 阻止滚轮穿透到正文（正文正是靠滚轮滚动的）
          var rect = imageLightbox.getBoundingClientRect();
          var cx = event.clientX - (rect.left + rect.width / 2);
          var cy = event.clientY - (rect.top + rect.height / 2);
          zoomImageLightboxBy(event.deltaY < 0 ? 1.15 : 1 / 1.15, cx, cy);
        }, { passive: false });
      }
      var imageLightboxImg = document.getElementById('image-lightbox-img');
      if (imageLightboxImg) {
        imageLightboxImg.addEventListener('mousedown', beginImageLightboxDrag);
        imageLightboxImg.addEventListener('dblclick', function () {
          if (!imageLightbox || imageLightbox.hidden) return;
          if (imageLightboxZoom > 1.0001) resetImageLightboxZoom();
          else showImageLightboxActualSize();
        });
      }
      // 拖动时鼠标会移出图片、甚至移出视口，所以 move/up 必须挂在 document 上（处理函数自己判空）
      document.addEventListener('mousemove', moveImageLightboxDrag);
      document.addEventListener('mouseup', endImageLightboxDrag);
      var imageLightboxZoomOut = document.getElementById('image-lightbox-zoom-out');
      if (imageLightboxZoomOut) {
        imageLightboxZoomOut.addEventListener('click', function () { zoomImageLightboxBy(1 / 1.25); });
      }
      var imageLightboxZoomIn = document.getElementById('image-lightbox-zoom-in');
      if (imageLightboxZoomIn) {
        imageLightboxZoomIn.addEventListener('click', function () { zoomImageLightboxBy(1.25); });
      }
      var imageLightboxFitBtn = document.getElementById('image-lightbox-fit');
      if (imageLightboxFitBtn) imageLightboxFitBtn.addEventListener('click', resetImageLightboxZoom);
      var imageLightboxActualBtn = document.getElementById('image-lightbox-actual');
      if (imageLightboxActualBtn) imageLightboxActualBtn.addEventListener('click', showImageLightboxActualSize);

      document.addEventListener('keydown', function (event) {
        // 图片预览的缩放快捷键：只在弹层打开时生效，且不抢 Ctrl/Alt/Cmd 组合键。
        // Esc 已统一交给 layerStack（v1.1.43），这里不再有任何 Escape 分支。
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (isPageEditorOpen()) return;
        var zoomBox = document.getElementById('image-lightbox');
        if (!zoomBox || zoomBox.hidden) return;
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          zoomImageLightboxBy(1.25);
        } else if (event.key === '-' || event.key === '_') {
          event.preventDefault();
          zoomImageLightboxBy(1 / 1.25);
        } else if (event.key === '0') {
          event.preventDefault();
          resetImageLightboxZoom();
        } else if (event.key === '1') {
          event.preventDefault();
          showImageLightboxActualSize();
        }
      });

      // v1.1.29：主题 / PDF 不再是互斥的两个 tab，而是设置抽屉里的两个折叠区 ——
      // 两个面板同时存在于 DOM 里（都没有 hidden），不需要模式切换逻辑。
      // 恢复 PDF 默认主题（配色 + 版式一起）
      var resetPdfBtn = document.getElementById('btn-reset-pdf-colors');
      if (resetPdfBtn) {
        resetPdfBtn.addEventListener('click', function () {
          state.pdfColors = Object.assign({}, PDF_BASE_COLORS);
          state.pdfLayout = Object.assign({}, PDF_LAYOUT_DEFAULTS);
          savePdfColors();
          savePdfLayout();
          renderPdfThemeEditor();
          refreshPdfPreview();
          toast('PDF 主题已恢复默认');
        });
      }

      // 导出 PDF 主题（配色 + 版式）
      var exportPdfColorsBtn = document.getElementById('btn-export-pdf-colors');
      if (exportPdfColorsBtn) {
        exportPdfColorsBtn.addEventListener('click', function () {
          const data = JSON.stringify({ pdfColors: state.pdfColors, pdfLayout: state.pdfLayout }, null, 2);
          download('markdown-pdf-theme.json', data, 'application/json');
          toast('PDF 主题已导出');
        });
      }

      // 导入 PDF 主题：老文件只有 pdfColors，此时版式保持当前值不动
      var importPdfColorsBtn = document.getElementById('btn-import-pdf-colors');
      var pdfColorsInput = document.getElementById('pdf-colors-input');
      if (importPdfColorsBtn && pdfColorsInput) {
        importPdfColorsBtn.addEventListener('click', function () {
          pdfColorsInput.value = '';
          pdfColorsInput.click();
        });
        pdfColorsInput.addEventListener('change', function () {
          const file = pdfColorsInput.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = function () {
            try {
              const imported = JSON.parse(reader.result);
              const src = (imported && imported.pdfColors) || imported;
              if (!src || typeof src !== 'object') throw new Error('格式不正确');
              let count = 0;
              Object.keys(PDF_BASE_COLORS).forEach(function (k) {
                if (src[k] && /^#[0-9a-fA-F]{6}$/.test(src[k])) {
                  state.pdfColors[k] = src[k];
                  count++;
                }
              });
              // 版式：只有在文件里带了才覆盖（只给后者，避免用导入的旧主题悄悄改掉当前版式）
              const layoutSrc = (imported && imported.pdfLayout) || null;
              if (layoutSrc && typeof layoutSrc === 'object') {
                state.pdfLayout = normalizePdfLayout(Object.assign({}, state.pdfLayout, layoutSrc));
                savePdfLayout();
                count++;
              }
              savePdfColors();
              renderPdfThemeEditor();
              refreshPdfPreview();
              toast(count ? 'PDF 主题导入成功' : '导入失败：未找到有效的 PDF 主题');
            } catch (err) {
              toast('导入失败：' + err.message);
            }
          };
          reader.readAsText(file, 'utf-8');
          pdfColorsInput.value = '';
        });
      }

      // 阅读宽度（设置抽屉）：只改正文栏最大宽度，导出产物不受影响
      const readingWidthSelect = document.getElementById('reading-width');
      if (readingWidthSelect) {
        readingWidthSelect.addEventListener('change', function () {
          state.settings.readingWidth = normalizeReadingWidth(this.value);
          applySettings();
          saveSettings();
        });
      }

      // 编辑模式（设置抽屉，v1.1.26）：分块编辑 / 整页编辑。
      // 纯行为开关：不重渲染、不需要 applySettings —— 判定发生在「点编辑」的那一刻
      //（见 startEditForTarget），同时右键菜单的「编辑」文案会跟着变。
      const editModeSelect = document.getElementById('edit-mode-select');
      if (editModeSelect) {
        editModeSelect.addEventListener('change', function () {
          state.settings.editMode = normalizeEditMode(this.value);
          saveSettings();
          // 回填一次，保证下拉显示的一定是「校验后」的值（非法值回落 block）
          renderSettingsEditor();
          toast(state.settings.editMode === 'page'
            ? '编辑模式：整页编辑（点「编辑」弹整篇源码，Ctrl+S 保存）'
            : '编辑模式：分块编辑（点哪块改哪块）');
        });
      }

  }

  // 设置抽屉：阅读与显示（v1.1.28 从 bindThemeDrawerEvents 搬出）。
  // 只搬位置不改逻辑：这些控件原先挂在主题抽屉里，改版后 HTML 已挪到设置抽屉，
  // 但 id 不变，所以绑定内容原样保留（每处仍 if (el) 判空、原 change/input 行为、
  // 原 toast 文案一律不动）。放在 IIFE 顶层是因为它是独立功能域（§6.8 / §6.15）。
  function bindReadingSettingsEvents() {
      const textSizeInput = document.getElementById('text-size');
      const codeSizeInput = document.getElementById('code-size');
      if (textSizeInput) {
        textSizeInput.addEventListener('input', function () {
          const val = parseFloat(this.value);
          if (!isNaN(val) && val > 0) {
            state.settings.textSize = val;
            applySettings();
            saveSettings();
          }
        });
      }
      if (codeSizeInput) {
        codeSizeInput.addEventListener('input', function () {
          const val = parseFloat(this.value);
          if (!isNaN(val) && val > 0) {
            state.settings.codeSize = val;
            applySettings();
            saveSettings();
          }
        });
      }
        const inlineCodeSizeInput = document.getElementById('inline-code-size');
        if (inlineCodeSizeInput) {
          inlineCodeSizeInput.addEventListener('input', function () {
            const val = parseFloat(this.value);
            if (!isNaN(val) && val > 0) {
              state.settings.inlineCodeSize = val;
              applySettings();
              saveSettings();
            }
          });
        }

      // 代码块注释是否斜体（默认正体：斜体对中文注释反而更难读）
      const commentItalicToggle = document.getElementById('comment-italic-toggle');
      if (commentItalicToggle) {
        commentItalicToggle.addEventListener('change', function () {
          state.settings.commentItalic = this.checked;
          applySettings();
          saveSettings();
        });
      }

      // 代码块自动折行（设置抽屉，v1.1.40）：与代码块工具条上的「⇄ 折行」是**同一个开关**
      //（一个写 state.settings.codeWrap，另一个跟着 sync 按钮文案）。
      // 只改 CSS 变量 + 不重渲染 —— 重建 DOM 会丢滚动位置（§6.18(b)）。
      const codeWrapToggle = document.getElementById('code-wrap-toggle');
      if (codeWrapToggle) {
        codeWrapToggle.addEventListener('change', function () {
          state.settings.codeWrap = this.checked;
          applySettings();
          saveSettings();
          refreshCodeToolbarWrapButtons();
        });
      }

      // 图片背景：开关 + 颜色（暗色主题下透明图片没有背景会看不清，默认开启白底）
      const imageBgToggle = document.getElementById('image-background-toggle');
      if (imageBgToggle) {
        imageBgToggle.addEventListener('change', function () {
          state.settings.imageBackground = this.checked;
          applySettings();
          saveSettings();
        });
      }
      const imageBgColor = document.getElementById('image-background-color');
      if (imageBgColor) {
        // input 事件在拖动取色盘时连续触发，正好用于实时预览
        imageBgColor.addEventListener('input', function () {
          state.settings.imageBackgroundColor = this.value;
          applySettings();
          saveSettings();
        });
      }
  }

  // 搜索框 / 侧边栏切换 / 搜索结果点击
  function bindSettingsSectionEvents() {
    // 每个设置分组都是 <details>：展开 / 收起时把 5 个布尔值整体写回 localStorage。
    // toggle 事件不冒泡，只能逐个挂；节点在页面里是静态的，不需要事件委托。
    var groups = document.querySelectorAll('#settings-drawer .settings-group[data-settings-section]');
    Array.prototype.forEach.call(groups, function (group) {
      group.addEventListener('toggle', function () {
        saveSettingsSections();
        // PDF 样式预览在「收起时」不渲染（省一次构建），所以首次展开要补一次
        if (group.open && group.getAttribute('data-settings-section') === 'pdf') refreshPdfPreview();
      });
    });
  }

  function bindSidebarEvents() {
    const searchBox = document.getElementById('search-box');
    const searchModeSelect = document.getElementById('search-mode');

    function updateSearchPlaceholder() {
      if (searchBox) {
        // 全文模式现在**包含标题**，占位文案里点明，否则用户会以为只能搜正文
        searchBox.placeholder = state.searchMode === 'content' ? '搜索全文（含标题）...' : '过滤文件...';
      }
    }
    updateSearchPlaceholder();

    if (searchBox) {
      searchBox.addEventListener('input', debounce(function (e) {
        state.search = e.target.value.trim();
        if (state.searchMode === 'content') {
          performContentSearch(state.search);
          return;
        }
        renderTree();
      }, 150));
    }

    if (searchModeSelect) {
      searchModeSelect.addEventListener('change', function () {
        state.searchMode = this.value;
        state.contentSearchResults = null;
        state.contentSearchTruncated = false;
        state.searchExpandedFiles.clear(); // 换了搜索范围，重新搜索时恢复默认折叠
        state.searchCollapsedDirs.clear(); // 目录默认展开，换搜索时一并复位
        state.search = searchBox ? searchBox.value.trim() : '';
        updateSearchPlaceholder();
        if (state.searchMode === 'content' && state.search) {
          performContentSearch(state.search);
        } else {
          renderTree();
        }
      });
    }

    // 搜索结果点击：目录头折叠 / 文件头折叠 / 具体结果行跳到对应源码行
    const searchResultsEl = document.getElementById('search-results');
    if (searchResultsEl) {
      searchResultsEl.addEventListener('click', function (e) {
        // 目录头：整组（含子树）收起 / 展开。
        // 只改 style.display 与箭头、并把状态记进 state（渲染是整块重建 innerHTML 的）
        const dirHeader = e.target.closest('.search-dir-header');
        if (dirHeader) {
          const dir = dirHeader.closest('.search-dir');
          const dirItems = dir ? dir.querySelector('.search-dir-items') : null;
          const dirPath = dir ? dir.getAttribute('data-dir') : null;
          if (!dir || !dirItems || dirPath == null) return;
          const nowOpen = dirItems.style.display === 'none';
          dirItems.style.display = nowOpen ? '' : 'none';
          dir.classList.toggle('collapsed', !nowOpen);
          const dirArrow = dir.querySelector('.search-dir-arrow');
          if (dirArrow) dirArrow.textContent = nowOpen ? '▾' : '▸';
          // 默认是展开的，所以状态存「收起的目录」
          if (nowOpen) state.searchCollapsedDirs.delete(dirPath);
          else state.searchCollapsedDirs.add(dirPath);
          return; // 目录头不触发跳转
        }
        const header = e.target.closest('.search-group-header');
        if (header) {
          const group = header.closest('.search-group');
          const items = group ? group.querySelector('.search-group-items') : null;
          if (!group || !items) return;
          const nowOpen = items.style.display === 'none';
          items.style.display = nowOpen ? '' : 'none';
          group.classList.toggle('open', nowOpen);
          const arrow = group.querySelector('.search-group-arrow');
          if (arrow) arrow.textContent = nowOpen ? '▾' : '▸';
          // 记录展开状态：搜索每次重渲染都重建 DOM，靠这里恢复
          const groupPath = group.getAttribute('data-path');
          if (groupPath) {
            if (nowOpen) state.searchExpandedFiles.add(groupPath);
            else state.searchExpandedFiles.delete(groupPath);
          }
          return; // 标题行不触发跳转
        }
        const item = e.target.closest('.search-result');
        if (!item) return;
        const path = item.getAttribute('data-path');
        const lineIndex = parseInt(item.getAttribute('data-line'), 10);
        openFileAndJumpToLine(path, isNaN(lineIndex) ? 0 : lineIndex);
      });
    }

    // 文档列表标题栏的「⟳ 重载当前目录」按钮：重读目录并刷新文件列表，
    // 保留当前打开的文档与滚动位置（详见 reloadCurrentDirectory）。
    // 重载期间给按钮加 .spinning 转圈反馈，并禁用重复点击（重读目录是异步的）。
    const reloadDirBtn = document.getElementById('btn-reload-dir');
    if (reloadDirBtn) {
      reloadDirBtn.addEventListener('click', function () {
        if (reloadDirBtn.disabled) return;      // 防连点：重载进行中直接忽略
        reloadDirBtn.disabled = true;
        reloadDirBtn.classList.add('spinning');
        Promise.resolve()
          .then(function () { return reloadCurrentDirectory(); })
          .catch(function (e) {
            console.error('[Markdown Viewer] 重载当前目录失败', e);
            toast('重载目录失败：' + (e && e.message ? e.message : '未知错误'));
          })
          .then(function () {
            reloadDirBtn.disabled = false;
            reloadDirBtn.classList.remove('spinning');
          });
      });
    }
  }

  // 文档列表右键菜单
  function bindSidebarMenuEvents() {
    document.getElementById('file-tree').addEventListener('click', function (e) {
      const folderLabel = e.target.closest('.folder-label');
      if (folderLabel) {
        const children = folderLabel.nextElementSibling;
        if (children) {
          const nowHidden = children.style.display === 'none';
          children.style.display = nowHidden ? '' : 'none';
          // 同步记录展开/收起状态，重渲染（打开文件、搜索等）后保持
          const path = folderLabel.getAttribute('data-folder-path');
          if (path) {
            if (nowHidden) state.expandedFolders.add(path);
            else state.expandedFolders.delete(path);
            // 持久化：刷新页面后目录仍保持展开（原来只在内存里，重启就全收起）
            saveExpandedFolders();
          }
        }
        return;
      }
      const fileItem = e.target.closest('.file-item');
      if (fileItem) {
        openFileByPath(fileItem.getAttribute('data-path'));
      }
    });

      // 侧边栏：文档 / 大纲切换
      document.querySelectorAll('.sidebar-tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          setSidebarTab(btn.getAttribute('data-sidebar-tab'));
        });
      });

      const outlineTree = document.getElementById('outline-tree');
      if (outlineTree) {
        outlineTree.addEventListener('click', function (e) {
          const item = e.target.closest('.outline-item');
          if (item) {
            const targetId = item.getAttribute('data-target');
            if (targetId) scrollToAnchor(targetId);
          }
        });
      }

      const sidebarToggleHandle = document.getElementById('sidebar-toggle-handle');
      if (sidebarToggleHandle) {
        sidebarToggleHandle.addEventListener('click', toggleSidebar);
      }

        const toolbarCollapseBtn = document.getElementById('toolbar-collapse-btn');
        const toolbarExpandHandle = document.getElementById('toolbar-expand-handle');
        if (toolbarCollapseBtn) {
          toolbarCollapseBtn.addEventListener('click', toggleToolbar);
        }
        if (toolbarExpandHandle) {
          toolbarExpandHandle.addEventListener('click', toggleToolbar);
        }



      // 文档列表右键菜单（v1.1.38：复制文件路径 / 重命名 / 从列表移除；
      // v1.1.39 增：新建文档 / 新建文件夹 / 移动到…）
      //
      // 右键目标不再只有「文件」一种：文件 / 目录 / 树空白处各自一组条目。
      // ctxTarget 存 { kind: 'file' | 'folder' | 'root', path }，条目生成与点击处理都按 kind 分支 ——
      // 三者共用同一个菜单节点，所以**目标必须先记下来**再用（hideCtxMenu 会清空它）。
      var ctxTarget = null;

      // 菜单节点挂在 body 上（index.html 里只有空壳）：条目按目标动态生成，
      // 所以「有没有某一项」由 buildFileMenuHtml / buildFolderMenuHtml 的**独立布尔**决定（§6.10）。
      var ctxMenu = document.getElementById('context-menu');
      if (ctxMenu && ctxMenu.parentNode !== document.body) {
        document.body.appendChild(ctxMenu);
      }

      function hideCtxMenu() {
        if (!ctxMenu) return;
        // hidden 与 display 同时收：样式表按 [hidden] 兜底，老代码里还有读 style.display 的判断
        ctxMenu.hidden = true;
        ctxMenu.style.display = 'none';
        ctxTarget = null;
        // v1.1.43 层栈：文档列表菜单也算一层（Esc 只关它，不会连带抽屉 / 灯箱）
        popLayer('file-menu');
      }
      hideCtxMenu();

      // 写操作（新建 / 移动）的可用性判据，只写这一处：
      //   · 打开过目录 → 渲染入口；没有目录句柄（快照模式 / 未授权）→ 渲染但**置灰**，
      //     并在 title 里写明为什么（宁可显示一个置灰项，也不要让功能凭空消失，§6.4 同款道理）；
      //   · 一次都没打开过目录 → 整组不渲染（点了也没地方落）。
      function writeMenuState() {
        var opened = !!(state.dirHandle || state.dirReadOnly);
        var denied = !state.dirHandle;
        return {
          render: opened,
          denied: denied,
          title: denied
            ? '快照模式只读：浏览器不允许脚本重写用户选过的目录，请用「打开文件夹」重新授权'
            : ''
        };
      }

      // 按目标生成菜单内容。返回 null 表示「这个目标没有可用条目」。
      function buildMenuForTarget(target) {
        var w = writeMenuState();
        if (target && target.kind === 'file') {
          var item = state.files.find(function (f) { return f.path === target.path; });
          if (!item) return null;
          return buildFileMenuHtml({
            canCopyPath: !!item.path,   // 拿不到 path 就不渲染该项，而不是渲染后点不动
            // v1.1.47：文案随「有没有工作区根路径」变（§6.10：文案是独立字符串参数，
            // 不复用 canCopyPath 这个可用性布尔）。未设置时明确写成「复制相对路径」，
            // 免得用户以为拿到的是绝对路径。
            copyPathLabel: state.workspaceRoot
              ? '📋 复制文件路径（系统绝对路径）'
              : '📋 复制文件路径（未设根路径，复制相对路径）',
            canRename: true,
            // 删除（v1.1.42）：删除 = 移到 .trash/ 回收站，必须真的能写盘，所以与新建/移动同一条判据。
            // 快照模式下入口**置灰**并写明原因（§6.4 / §6.11：宁可显示置灰项，也不要让功能消失）。
            canTrash: true,
            // 「从列表移除」只剩快照模式一条路：那里磁盘写不了，至少允许把它从当前列表摘掉。
            // 有句柄时不做「假删」—— 用户要的是删除，给他真删（进回收站）而不是骗他文件没了。
            canRemoveFromList: !w.render,
            canCreate: w.render,
            canMove: w.render,
            createDenied: w.denied,
            trashDenied: w.denied,
            moveDenied: w.denied,
            deniedTitle: w.title
          });
        }
        // 目录项与树空白处：只有「在这个目录下新建」这一组
        return buildFolderMenuHtml({
          canCreate: w.render,
          createDenied: w.denied,
          deniedTitle: w.title
        });
      }

      // 摆放：内容填好、节点挂进 body 之后再按**实测高度**夹进视口（§6.9）。
      // 不要回到 `left: Math.min(x, innerWidth - 180)` / `top: Math.min(y, innerHeight - 100)` 那种常数估算 ——
      // 菜单加了分组与危险项后变高，靠窗口下沿右键时最后一项会被裁掉。
      function showCtxMenu(x, y, target) {
        if (!ctxMenu) return;
        var built = buildMenuForTarget(target);
        if (!built || !built.hasAny) return;
        ctxTarget = target;
        ctxMenu.innerHTML = built.html;
        ctxMenu.style.left = x + 'px';   // 先落初始位，紧接着由 clampMenuIntoViewport 校正
        ctxMenu.style.top = y + 'px';
        ctxMenu.hidden = false;
        ctxMenu.style.display = 'block';
        clampMenuIntoViewport(ctxMenu, x, y);
        // v1.1.43 层栈：入栈后一次 Esc 只关这个菜单（原来是「Esc 处理器里先让位给重命名弹层」）
        pushLayer('file-menu', hideCtxMenu);
      }

      var fileTreeEl = document.getElementById('file-tree');
      if (fileTreeEl) {
        fileTreeEl.addEventListener('contextmenu', function (e) {
          // 目录行优先：右键目录项 = 在这个目录下新建（folder-label 不是 file-item 的子节点，
          // 所以两者互斥，不需要额外判断包含关系）。
          var folderLabel = e.target.closest('.folder-label');
          var fileItem = folderLabel ? null : e.target.closest('.file-item');
          var target;
          if (folderLabel) {
            target = { kind: 'folder', path: folderLabel.getAttribute('data-folder-path') || '' };
          } else if (fileItem) {
            var targetPath = fileItem.getAttribute('data-path');
            if (!targetPath) return;
            target = { kind: 'file', path: targetPath };
          } else {
            target = { kind: 'root', path: '' };   // 树空白处：在根目录下新建
          }
          e.preventDefault();
          e.stopPropagation();
          var x = e.clientX;
          var y = e.clientY;
          setTimeout(function () { showCtxMenu(x, y, target); }, 0);
        });
      }

      // 标题栏「＋」：与树空白处右键同一个菜单，只是用按钮矩形定位（看起来像按钮的下拉菜单）。
      // 目标目录取「当前文档所在目录」，没打开文档时就是根目录 —— 比恒定根目录更符合直觉。
      var newEntryBtn = document.getElementById('btn-new-entry');
      if (newEntryBtn) {
        newEntryBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (!state.dirHandle && !state.dirReadOnly) {
            toast('请先打开文件夹，再新建文档或文件夹');
            return;
          }
          var rect = newEntryBtn.getBoundingClientRect();
          showCtxMenu(rect.left, rect.bottom + 4, {
            kind: 'root',
            path: parentDirOf(state.currentPath || '')
          });
        });
      }

      if (ctxMenu) {
        ctxMenu.addEventListener('click', function (e) {
          var btn = e.target.closest('.context-menu-item');
          if (!btn || btn.disabled) return;
          var id = btn.id;
          // 先取走目标再隐藏：hideCtxMenu() 会把 ctxTarget 清空
          var target = ctxTarget || { kind: 'root', path: '' };
          hideCtxMenu();

          if (id === 'ctx-new-doc' || id === 'ctx-new-folder') {
            var kind = id === 'ctx-new-doc' ? 'file' : 'folder';
            // 右键文件时新建到「该文件所在目录」，右键目录时新建到该目录下
            var dir = target.kind === 'file' ? parentDirOf(target.path) : trimDirPath(target.path || '');
            showCreateDialog(kind, dir, function (name) {
              if (!name) return;
              createNewEntry(dir, name, kind).catch(function (err) {
                console.error('[Markdown Viewer] 新建失败', err);
                toast('新建失败：' + (err && err.message ? err.message : '未知错误'));
              });
            });
            return;
          }

          if (id === 'ctx-move') {
            var moveItem = state.files.find(function (f) { return f.path === target.path; });
            if (!moveItem) return;
            showMoveDialog(moveItem, function (toDir) {
              if (toDir == null) return;
              moveFile(moveItem.path, toDir).catch(function (err) {
                console.error('[Markdown Viewer] 移动失败', err);
                toast('移动失败：' + (err && err.message ? err.message : '未知错误'));
              });
            });
            return;
          }

          // 剩下三项只对「文件」有意义
          if (target.kind !== 'file') return;
          var item = state.files.find(function (f) { return f.path === target.path; });
          if (!item) return;

          if (id === 'ctx-copy-path') {
            // v1.1.47（BUG.md BUG-01）：设过「工作区根路径」就复制**系统绝对路径**
            // （`D:\notes\a.md`），没设就继续复制工作区相对路径，并在 toast 里讲清原因 ——
            // 绝不承诺一件浏览器做不到的事（File System Access API 不暴露绝对路径）。
            const absolute = workspaceAbsolutePath(state.workspaceRoot, item.path);
            if (state.workspaceRoot) {
              copyTextToClipboard(absolute, '已复制系统绝对路径');
            } else {
              copyTextToClipboard(absolute, '已复制工作区相对路径（未设置工作区根路径，无法拼出系统绝对路径）');
            }
          } else if (id === 'ctx-rename') {
            // 重命名走页面内弹层：输入即校验、能力边界（快照模式只改列表名）在弹层里就讲清，
            // 真改磁盘的逻辑在 renameFile（src/24-core-files.js）。
            showRenameDialog(item, function (newName) {
              if (newName) renameFile(item.path, newName);
            });
          } else if (id === 'ctx-trash') {
            // 删除 = 移动到 .trash/（不真删）；回欢迎页 / 清阅读现场 / toast 全在 moveToTrash 里统一处理
            moveToTrash(item.path).catch(function (err) {
              console.error('[Markdown Viewer] 删除失败', err);
              toast('删除失败：' + (err && err.message ? err.message : '未知错误'));
            });
          } else if (id === 'ctx-remove') {
            // 「从列表移除」是快照模式下的唯一出口：浏览器不允许脚本重写用户选过的目录（§6.11），
            // 磁盘删不了，但至少能把它从当前列表里摘掉。有句柄时请用「删除到回收站」。
            var idx = state.files.findIndex(function (f) { return f.path === target.path; });
            if (idx < 0) return;
            var removed = state.files.splice(idx, 1)[0];
            if (state.currentPath === target.path) {
              state.currentPath = null;
              document.getElementById('markdown-body').innerHTML = '';
              document.getElementById('welcome').style.display = '';
              document.title = 'Markdown Viewer';
            }
            renderTree();
            toast('已移除「' + removed.name + '」（剩余 ' + state.files.length + ' 个文件）');
          }
        });
      }

      // 点页面其它位置关闭菜单（用 hidden 判断，不再读内联 style）
      document.addEventListener('mousedown', function (e) {
        if (ctxMenu && !ctxMenu.hidden && !ctxMenu.contains(e.target)) {
          hideCtxMenu();
        }
      });

  }

  // 回收站面板的事件绑定（v1.1.42）。只在启动时绑一次：条目整块重建（innerHTML），
  // 所以「♻ 还原」按钮走**事件委托**；清空按钮是 index.html 的常驻节点。
  //
  // 清空 = 唯一**不可恢复**的操作，按项目口径走「两步放弃」（§6.24）：
  // 第一次点击只把按钮改成「⚠ 确认清空」并 toast 解释后果，第二次才真删。
  // 不用 window.confirm；armed 状态 4 秒后自动复位，切走页签也复位 ——
  // 避免「随手点了一下、过一会儿又随手点了一下」就把文件永久删掉。
  function bindTrashEvents() {
    var emptyArmed = false;
    var emptyTimer = null;
    var clearBtn = document.getElementById('btn-empty-trash');
    var trashTree = document.getElementById('trash-tree');

    function disarmEmpty() {
      emptyArmed = false;
      if (emptyTimer) { clearTimeout(emptyTimer); emptyTimer = null; }
      if (clearBtn) {
        clearBtn.classList.remove('is-armed');
        clearBtn.textContent = '🗑️ 清空回收站';
      }
    }

    if (trashTree) {
      trashTree.addEventListener('click', function (e) {
        var restoreBtn = e.target.closest('.trash-restore');
        if (!restoreBtn) return;
        var item = restoreBtn.closest('.trash-item');
        var trashName = item ? item.getAttribute('data-trash-name') : null;
        if (!trashName) return;
        restoreBtn.disabled = true;
        restoreFromTrash(trashName).then(function (done) {
          // 成功时整块已重渲染（按钮节点没了）；失败要把按钮放回去，否则这一条就再也点不动
          if (!done) restoreBtn.disabled = false;
        }).catch(function (err) {
          console.error('[Markdown Viewer] 还原失败', err);
          toast('还原失败：' + (err && err.message ? err.message : '未知错误'));
          restoreBtn.disabled = false;
        });
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (clearBtn.disabled) return;
        if (!emptyArmed) {
          emptyArmed = true;
          clearBtn.classList.add('is-armed');
          clearBtn.textContent = '⚠ 确认清空（不可恢复）';
          toast('清空回收站会**永久删除**里面的全部文件，且无法撤销。再点一次确认。');
          if (emptyTimer) clearTimeout(emptyTimer);
          emptyTimer = setTimeout(disarmEmpty, 4000);
          return;
        }
        disarmEmpty();
        clearBtn.disabled = true;
        emptyTrash().catch(function (err) {
          console.error('[Markdown Viewer] 清空回收站失败', err);
          toast('清空回收站失败：' + (err && err.message ? err.message : '未知错误'));
        });
      });
    }

    // 切走回收站页签就复位确认态：改用其它页签后再回来，第一次点击必须仍只是「武装」
    document.querySelectorAll('.sidebar-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.getAttribute('data-sidebar-tab') !== 'trash') disarmEmpty();
      });
    });
  }

  // 正文右键菜单：复制 / 编辑 / 插入 / 缩进 / 删除
  function bindContentMenuEvents() {
      // 正文右键菜单：复制 / 编辑
      var contentCtxMenu = document.getElementById('content-context-menu');
        if (!contentCtxMenu) {
          contentCtxMenu = document.createElement('div');
          contentCtxMenu.id = 'content-context-menu';
          contentCtxMenu.className = 'context-menu';
          contentCtxMenu.innerHTML = '<button id="ctx-content-copy" class="context-menu-item">📋 复制</button>' +
            '<button id="ctx-content-edit" class="context-menu-item">✏️ 编辑</button>';
          document.body.appendChild(contentCtxMenu);
        }
      var contentContextTarget = null;
        // 右键落点信息：contentInsertBlock = 命中的顶层块（用于上/下插入），
        // contentLineAtPoint = 落点解析出的源码行（精确到段落内部的某一行），
        // contentBlankCtx = 空白处右键时算出的插入上下文（在「当前处」插入）
        var contentInsertBlock = null;
        var contentLineAtPoint = null;
        var contentBlankCtx = null;

        // 菜单项 → 插入上下文。
        // 定位策略（v1.1.21，见 31-core-block.js 的 resolveInsertAnchor）：
        //   · 普通段落 / 列表项 → **行级**：按落点所在那一行 / 那一项插入；
        //   · 代码块 / 引用块 → **整块**：只在块外上下插入，绝不插进内部
        //     （插进去会变成代码或引用的一部分，插入围栏代码块还会把原代码块截断）。
        // 取不到落点行时退回按块边界（旧行为），不会插错位置。
        function computeMenuInsertCtx(kind, side) {
          if (contentLineAtPoint && contentInsertBlock) {
            const lines = state.currentText
              ? state.currentText.replace(/\r\n/g, '\n').split('\n')
              : [];
            const anchor = resolveInsertAnchor({
              lines: lines,
              hostTag: contentLineAtPoint.hostTag,
              hostRange: contentLineAtPoint.hostRange,
              topRange: getBlockRange(contentInsertBlock),
              clickLine: contentLineAtPoint.line,
              side: side
            });
            if (anchor) {
              return {
                line: anchor.line,
                anchorEl: contentInsertBlock,
                side: side === 'above' ? 'above' : 'below',
                insideBlock: anchor.insideBlock,
                // useLineRect 为 false 时传 null，让预览线改按块边界画，
                // 否则线会画在鼠标那一行、与实际插入点（块外）不符
                rect: anchor.useLineRect ? contentLineAtPoint.rect : null
              };
            }
          }
          if (contentInsertBlock) return makeInsertContext(contentInsertBlock, side);
          // 顶层块识别失败（如块本身即 #markdown-body 的唯一文本）时退回用命中的元素算
          if (contentContextTarget) return makeInsertContext(contentContextTarget, side);
          return contentBlankCtx;
        }

        // === CTX_MENU_BEGIN ===
        // 插入对象清单（v1.1.32）：一处定义、两个入口（右键正文块的二级菜单 / 右键空白处的平铺项）共用，
        // 避免「一处加了表格、另一处漏了」这种半套 UI。
        // 每项的 title 必须写清落点语义（上方 / 下方 / 在此处）—— 表格和注释块落错位置时
        // 渲染结果差异很明显（表格会被并进上一张表、注释块会把段落吞进引用里）。
        const INSERT_KIND_DEFS = [
          { kind: 'text', label: '📝 文本块', title: '插入一段按 Markdown 渲染的正文' },
          { kind: 'code', label: '💻 代码块', title: '插入围栏代码块（可指定语言）' },
          { kind: 'table', label: '📊 表格', title: '插入 3 列 Markdown 表格（含表头与分隔行）' },
          { kind: 'quote', label: '💬 注释块', title: '插入「> 引用块」，每行自动加 > ' }
        ];

        function insertKindButtons(side, cls) {
          return INSERT_KIND_DEFS.map(function (d) {
            return '<button class="context-menu-item ' + cls + '"' +
              (side ? ' data-insert-side="' + side + '"' : '') +
              ' data-insert-kind="' + d.kind + '"' +
              ' title="' + escapeHtml(d.title + '（' +
                (side === 'above' ? '上方' : side === 'below' ? '下方' : '在此处') + '）') + '">' +
              d.label + '</button>';
          }).join('');
        }

        // 右键正文块：「插入」二级菜单里 8 项 = 上/下 × 4 种对象。
        // 分组标签必须带 data-ctx-label：它要参与 positionCtxSubmenu 的折行估算，
        // 而 .context-menu-item 的选择器会让标签被当成菜单项计算宽度。
        const INSERT_BLOCK_ITEMS = '<div class="context-menu-group-label" data-ctx-label="1">⬆️ 在上方插入</div>' +
          insertKindButtons('above', 'ctx-insert') +
          '<div class="context-menu-sep"></div>' +
          '<div class="context-menu-group-label" data-ctx-label="1">⬇️ 在下方插入</div>' +
          insertKindButtons('below', 'ctx-insert');
        // 右键空白处：「在此处插入」，不带方向（语义见 resolveBlankInsertContext）。
        // 不渲染分组标签：空白处菜单本身就很短，再加一行标题只会拉长菜单、
        // 而 clampMenuIntoViewport 是按实测高度摆放的，多出来的高度会挤掉下方空间。
        const INSERT_BLANK_ITEMS = insertKindButtons('', 'ctx-insert-blank');

        // 生成正文右键菜单的 HTML（纯函数：只依赖入参，便于脱离浏览器直接验证结构）
        // opts.insertMode: 'block' 右键正文块（四个插入项收进「插入」二级菜单）
        //                  'blank' 右键空白处（只有两个插入项且没有「编辑」，保持平铺）
        //                  'none'  代码 / 配置文件，不提供插入
        // opts.indentMode: 'show' 显示「缩进」二级菜单（标题与整份代码文件为 'none'）
        // opts.canIndent / opts.canOutdent: 两个方向的可用性，不可用的按钮置灰 disabled 并带 title 说明原因
        // 菜单顺序：复制 / 更改类型 / 编辑 / 缩进（二级菜单） → 分隔线 → 插入（二级菜单），
        // 即「缩进」与「编辑」同组（都是改现有块），「插入」固定排在分隔线下方。
        // opts.hasBlockTarget: 是否有「块」目标（决定「复制 / 更改类型 / 编辑」是否渲染）
        // opts.canDelete:      是否允许删除（与 hasBlockTarget 分开：代码文件有块可编辑，
        //                      但没有「块的行范围」语义，所以不能整体删除）
        // opts.editLabel:      「编辑」项的文案（'page' 模式下传「✏️ 编辑整页」，
        //                      让用户一眼看出当前点下去会打开整页编辑弹层；默认「✏️ 编辑」）
        function buildContentCtxMenuHtml(opts) {
          const o = opts || {};
          const blockHtml = o.hasBlockTarget
            ? '<button id="ctx-content-copy" class="context-menu-item">📋 复制</button>' +
              (o.isCodeBlock ? '<button id="ctx-content-lang" class="context-menu-item">🏷️ 更改类型</button>' : '') +
              '<button id="ctx-content-edit" class="context-menu-item">' +
                escapeHtml(o.editLabel || '✏️ 编辑') + '</button>'
            : '';
          // 删除是不可逆观感的危险操作：单独放到菜单最下方并用分隔线隔开，减少误点。
          // 空白处右键（无块目标）没有块可删，不渲染；整份代码文件也不提供（见 showContentCtxMenu 的传参）。
          const deleteHtml = o.canDelete
            ? '<div class="context-menu-sep"></div>' +
              '<button id="ctx-content-delete" class="context-menu-item ctx-danger">🗑️ 删除</button>'
            : '';
          // 「缩进」二级菜单：只要这个块本身可缩进就显示，方向不可用时置灰并带 title 说明原因
          let indentHtml = '';
          if (o.indentMode === 'show') {
            indentHtml = '<div class="context-submenu-wrap">' +
              '<button type="button" class="context-menu-item ctx-submenu-trigger" aria-haspopup="true" aria-expanded="false">' +
                '<span class="ctx-submenu-label">⇥ 缩进</span>' +
                '<span class="ctx-submenu-arrow">▸</span>' +
              '</button>' +
              '<div class="context-submenu context-menu">' +
                '<button class="context-menu-item ctx-indent" data-indent-delta="-2"' +
                  (o.canOutdent ? '' : ' disabled title="已经在最左：这一行前面没有空格可减"') +
                  '>⬅️ 左移（-2 空格）</button>' +
                '<button class="context-menu-item ctx-indent" data-indent-delta="2"' +
                  (o.canIndent ? '' : ' disabled title="上方不是列表项，缩进后不会变成子级"') +
                  '>➡️ 右移（+2 空格）</button>' +
              '</div>' +
            '</div>';
          }
          let insertHtml = '';
          if (o.insertMode === 'block') {
            insertHtml = '<div class="context-submenu-wrap">' +
              '<button type="button" class="context-menu-item ctx-submenu-trigger" aria-haspopup="true" aria-expanded="false">' +
                '<span class="ctx-submenu-label">➕ 插入</span>' +
                '<span class="ctx-submenu-arrow">▸</span>' +
              '</button>' +
              '<div class="context-submenu context-menu">' +
                INSERT_BLOCK_ITEMS +
              '</div>' +
            '</div>';
          } else if (o.insertMode === 'blank') {
            // 空白处菜单：四个插入项直接平铺（各带 .ctx-insert-blank，
            // 与正文块的 .ctx-insert 一起被悬停预览 / 点击委托的选择器覆盖）。
            insertHtml = INSERT_BLANK_ITEMS;
          }
          const topHtml = blockHtml + indentHtml;
          return {
            html: topHtml +
              (topHtml && insertHtml ? '<div class="context-menu-sep"></div>' : '') +
              insertHtml +
              deleteHtml,
            hasAny: !!(topHtml || insertHtml || deleteHtml)
          };
        }
        // === CTX_MENU_END ===

        // 菜单摆放见 IIFE 顶层的 clampMenuIntoViewport（文档列表菜单也用它）——
        // 摆放逻辑只留一份，两处各写一遍必然有一个先走偏（§6.9）。

        // 「插入」二级菜单的摆放：默认在主菜单右侧展开；
        // 右侧空间不足则翻到左侧，下方空间不足则改为向上对齐，避免被窗口裁掉。
        // 两个分支都显式写全 left/right、top/bottom，保证可重复调用（窗口缩放后再开也正确），
        // 否则只写「翻转后」的值会残留上一次的内联样式。
        // 调用时子菜单必须已展开（wrap 带 open），否则量到的宽高为 0。
        //
        // v1.1.32：对象从 2 种变成 4 种（文本 / 代码 / 表格 / 注释块），
        //   · 纵向：子菜单比视口还高时，旧算法「底边贴视口底」会让顶部项跑到视口外、
        //     而主菜单没有 overflow（§6.9，绝不能加），出视口的部分就是**看不见也点不到**。
        //     所以放不下时先压缩 item 纵向内边距（最多 3 级），仍放不下才贴顶（至少能看到前几项）；
        //   · 横向：子菜单自身没有 overflow，折行由 .context-submenu.is-wrapped 的 max-width 完成，
        //     那几个常量是 css/style.css 里「子菜单折行」段的约定值，改一处必须同步另一处。
        const SUBMENU_SPACE_Y = 8;
        // 子菜单项高度压缩档位（px）。默认 --control-height（30px），放不下时逐档压缩。
        const SUBMENU_ITEM_H_COMPACT = [27, 24, 22];
        const SUBMENU_WIDE_MIN = 230;   // 可用宽度 ≥ 此值：单行展开（不折行）
        const SUBMENU_WRAP_W = 210;     // 可用宽度 ≥ 此值：并排 + 折行；再窄就翻到左侧

        // 纵向兜底：子菜单比视口还高时，先压缩项高，仍放不下再整体上移（至少能看到前几项）。
        // 每一步都**重新量**真实高度 —— 用「项数 × 估算高度」在含分隔线 / 分组标签时会算错。
        // 位置只按「贴住视口底的绝对目标」写一次，不拿旧 top 做增量，避免重复调用时越漂越远。
        function fitCtxSubmenuHeight(sub, wrapRect) {
          const avail = window.innerHeight - SUBMENU_SPACE_Y * 2;
          for (let i = 0; i < SUBMENU_ITEM_H_COMPACT.length; i++) {
            if (sub.getBoundingClientRect().height <= avail) break;
            sub.style.setProperty('--ctx-item-h', SUBMENU_ITEM_H_COMPACT[i] + 'px');
          }
          const h = sub.getBoundingClientRect().height;
          // 子菜单是 wrap 的绝对定位子元素：top 相对 wrap 顶（向上展开时则贴 wrap 的 bottom:0）
          const topNow = sub.style.top === 'auto' || sub.style.top === ''
            ? wrapRect.bottom - h - wrapRect.top
            : (parseFloat(sub.style.top) || 0);
          if (wrapRect.top + topNow + h > window.innerHeight - SUBMENU_SPACE_Y) {
            sub.style.top = (window.innerHeight - SUBMENU_SPACE_Y - h - wrapRect.top) + 'px';
            sub.style.bottom = 'auto';
          }
        }

        function positionCtxSubmenu(menu, wrap) {
          const sub = wrap.querySelector('.context-submenu');
          if (!menu || !sub) return;
          const subRect = sub.getBoundingClientRect();
          if (!subRect.width) return; // 仍未展开则不猜位置
          const menuRect = menu.getBoundingClientRect();
          const avail = window.innerWidth - menuRect.right;
          const canRight = avail >= SUBMENU_WIDE_MIN;
          const canLeft = menuRect.left >= SUBMENU_WIDE_MIN;

          // 横向：右侧够宽就向右展开（不够宽但 ≥ 折行宽度也能并排，靠折行收窄）；
          // 右侧太窄而左侧够宽 → 翻到左侧。两边都窄时仍向右（纯窄屏：折行是唯一选择）。
          if (avail < SUBMENU_WRAP_W && canLeft) {
            sub.style.left = 'auto';
            sub.style.right = '100%';
            sub.style.marginLeft = '0';
            sub.style.marginRight = '2px';
          } else {
            sub.style.left = '100%';
            sub.style.right = 'auto';
            sub.style.marginLeft = '2px';
            sub.style.marginRight = '0';
          }
          // 可用宽度达不到「不折行也能放下」就折行；可重复调用，所以两个方向都要复位内联样式，
          // 否则先窄后宽时残留的 --ctx-item-h 压缩值会让菜单一直「挤在一起」。
          if (!canRight) {
            sub.classList.add('is-wrapped');
          } else {
            sub.classList.remove('is-wrapped');
            sub.style.removeProperty('--ctx-item-h');
          }

          const wrapRect = wrap.getBoundingClientRect();
          if (window.innerHeight - (wrapRect.top + subRect.height) < SUBMENU_SPACE_Y) {
            sub.style.top = 'auto';
            sub.style.bottom = '0';
          } else {
            sub.style.top = '-5px';   // 抵消子菜单自身的 border + padding，与触发项对齐
            sub.style.bottom = 'auto';
          }
          // 最后一步：折行后可能重新变高，按实测高度兜底上移（顺序不能提前，否则量到的是旧位置）
          fitCtxSubmenuHeight(sub, wrapRect);
        }

        // 二级菜单的收起定时器：触发项与子菜单之间有 2px 间距，
        // 指针从触发项移向子菜单时会经过这段"既不在 wrap 内、也不在子菜单内"的空隙，
        // 立刻上报 mouseleave 会把子菜单关掉、鼠标根本追不上。
        // 所以延迟关闭，并在重新进入时取消（重新进入子菜单也会触发 wrap 的 mouseenter）。
        let ctxSubmenuCloseTimer = null;

        function cancelCtxSubmenuClose() {
          if (ctxSubmenuCloseTimer) {
            clearTimeout(ctxSubmenuCloseTimer);
            ctxSubmenuCloseTimer = null;
          }
        }

        function scheduleCtxSubmenuClose(wrap) {
          cancelCtxSubmenuClose();
          ctxSubmenuCloseTimer = setTimeout(function () {
            ctxSubmenuCloseTimer = null;
            closeCtxSubmenu(wrap);
            hideInsertPreview();
          }, 260);
        }

        function openCtxSubmenu(menu, wrap) {
          cancelCtxSubmenuClose();
          wrap.classList.add('open');
          const trig = wrap.querySelector('.ctx-submenu-trigger');
          if (trig) trig.setAttribute('aria-expanded', 'true');
          positionCtxSubmenu(menu, wrap);
        }

        function closeCtxSubmenu(wrap) {
          cancelCtxSubmenuClose();
          if (!wrap) return;
          wrap.classList.remove('open');
          const trig = wrap.querySelector('.ctx-submenu-trigger');
          if (trig) trig.setAttribute('aria-expanded', 'false');
        }
        contentCtxMenu.style.display = 'none';
        contentCtxMenu.hidden = true;


        function showContentCtxMenu(x, y) {
          var old = document.getElementById('content-context-menu');
          if (old && old.parentNode) old.parentNode.removeChild(old);

          var menu = document.createElement('div');
          menu.id = 'content-context-menu';
          menu.className = 'context-menu';
          // 位置：只给初始 left/top，随后由 clampMenuIntoViewport 按真实尺寸校正。
          // 视觉（position:fixed / min-width / 内边距 / 背景 / 边框 / 阴影 / z-index）全部来自
          // .context-menu 样式表，不再用 style.cssText 逐条抄一遍 —— 抄的那份迟早与样式表走偏。
          menu.style.left = x + 'px';
          menu.style.top = y + 'px';
          var isCodeFileBlock = contentContextTarget && contentContextTarget.tagName === 'PRE' &&
            contentContextTarget.hasAttribute('data-code-file');
          // 「更改类型」只对 Markdown 围栏代码块有效；代码文件本身没有围栏，写入会破坏源码
          var isCodeBlock = contentContextTarget && contentContextTarget.tagName === 'PRE' && !isCodeFileBlock;

          // 插入项：右键正文块 → 收进「插入」二级菜单（上/下 × 文本块/代码块/表格/注释块，v1.1.32）；
          // 右键空白处 → 只有四个插入项、没有「编辑」，用二级菜单反而多一次点击，仍平铺展示。
          // 代码文件（.py/.js…）整块纯文本渲染，插入 Markdown 表格 / 围栏都会破坏源码，故不提供插入项。
          var insertMode = 'none';
          if (!isCodeFile(state.currentPath)) {
            if (contentInsertBlock) insertMode = 'block';
            else if (contentBlankCtx) insertMode = 'blank';
          }

          // 缩进项：只有「上一级接得住」或「有缩进可减」时才提供，两个方向都不可用就整块不渲染。
          // 标题会被缩进摧毁（正则锚定行首），resolveIndentElement 已把它排除；
          // 整份代码文件（.py/.js…）也不提供——它就是一个 PRE 块，-2 会直接改坏源码缩进。
          var indentEl = (!isCodeFile(state.currentPath) && !isCodeFileBlock)
            ? resolveIndentElement(contentContextTarget)
            : null;
          var indentAvail = indentEl
            ? computeIndentAvailability(indentEl, (state.currentText || '').split('\n'))
            : null;
          // 只要这个块「本身可以缩进」就显示菜单项（标题 / 整份代码文件不显示），
          // 两个方向各自能不能用由按钮置灰体现。
          // 为什么不「两个方向都不可用就整块藏起来」：那样用户在「正文下面插了一个列表项、
          // 再右键它」这种最常见的情形下根本看不到缩进功能，会以为没实现（已踩过这个坑）。
          var indentMode = indentAvail ? 'show' : 'none';

          var hasBlockItems = !!(contentContextTarget);
          // 删除项：整份代码文件（pre[data-code-file]）不提供——它没有「块」的行范围语义，
          // 删掉就等于清空整个文件；与「缩进」的排除口径保持一致。
          var canDeleteBlock = hasBlockItems && !isCodeFileBlock && !isCodeFile(state.currentPath);
          var built = buildContentCtxMenuHtml({
            insertMode: insertMode,
            // 注意：hasBlockTarget 控制的是「复制 / 更改类型 / 编辑」这一组，
            // 与「删除」是两件事，必须分开传参。
            // 曾经这里错传成 canDeleteBlock，导致代码文件（canDeleteBlock=false）连
            // 「复制 / 编辑」一起消失、菜单甚至完全不弹（v1.0.72 引入的回归，已修复）。
            hasBlockTarget: hasBlockItems,
            canDelete: canDeleteBlock,
            isCodeBlock: isCodeBlock,
            indentMode: indentMode,
            canIndent: !!(indentAvail && indentAvail.canIndent),
            canOutdent: !!(indentAvail && indentAvail.canOutdent),
            // 文案跟随编辑模式：整页编辑模式下写成「✏️ 编辑整页」，用户点之前就知道会打开整篇
            editLabel: editMenuLabel()
          });
          // 没有任何可选项时（如代码文件的留白区：既无正文块可插，也不允许插 Markdown）不弹空菜单
          if (!built.hasAny) return;
          menu.innerHTML = built.html;

          // 二级菜单（「缩进」「插入」）：hover / 点击都展开，便于鼠标与键盘两种用法。
          // 逐个 wrap 绑定：以前只绑第一个（当时只有「插入」一个），现在必须遍历全部。
          Array.prototype.forEach.call(menu.querySelectorAll('.context-submenu-wrap'), function (subWrap) {
            var subTrig = subWrap.querySelector('.ctx-submenu-trigger');
            if (subTrig) {
              subTrig.addEventListener('mouseenter', function () {
                // 关掉同级其它已展开的二级菜单，保证同一时刻只展开一个
                Array.prototype.forEach.call(menu.querySelectorAll('.context-submenu-wrap.open'), function (w) {
                  if (w !== subWrap) closeCtxSubmenu(w);
                });
                openCtxSubmenu(menu, subWrap);
              });
              subTrig.addEventListener('click', function (e) {
                // 只负责「展开」，不做开关切换：鼠标移到触发项时 mouseenter 已经把子菜单打开了，
                // 若这里再 toggle，用户「划过→点击」会把刚展开的子菜单又关掉（触屏上表现为一闪一收）。
                // 收起交给指针移开（延迟关闭）与 Esc，和系统右键菜单的行为一致。
                e.stopPropagation();
                openCtxSubmenu(menu, subWrap);
              });
            }
            // 指针移出整块（含子菜单）才收起。
            // 注意 wrap 的 mouseleave 在指针移向子菜单时会先触发一次，
            // 所以这里只安排延迟关闭；进入 wrap 或子菜单都会取消它。
            subWrap.addEventListener('mouseleave', function () {
              scheduleCtxSubmenuClose(subWrap);
            });
            subWrap.addEventListener('mouseenter', cancelCtxSubmenuClose);
          });

          // 悬停（仅移到选项上，未点击）即预览插入位置：只画一条指示线，不改动源码与滚动位置
          Array.prototype.forEach.call(menu.querySelectorAll('.ctx-insert, .ctx-insert-blank'), function (item) {
            var kind = item.getAttribute('data-insert-kind');
            var side = item.getAttribute('data-insert-side');
            item.addEventListener('mouseenter', function () {
              showInsertPreview(computeMenuInsertCtx(kind, side));
            });
            item.addEventListener('mouseleave', hideInsertPreview);
          });
          menu.addEventListener('mouseleave', hideInsertPreview);

          menu.addEventListener('click', function (e) {
            var copyBtn = e.target.closest('#ctx-content-copy');
            var editBtn = e.target.closest('#ctx-content-edit');
            var langBtn = e.target.closest('#ctx-content-lang');
            var insertItem = e.target.closest('.ctx-insert, .ctx-insert-blank');
            var indentItem = e.target.closest('.ctx-indent');
            var deleteBtn = e.target.closest('#ctx-content-delete');
            if (!copyBtn && !editBtn && !langBtn && !insertItem && !indentItem && !deleteBtn) return;

            // 缩进走独立分支：要重新解析目标（菜单打开到点击之间 DOM 可能已重渲染），
            // 且置灰项用的是 disabled 属性，浏览器不会派发它的 click，这里不必再判禁用
            if (indentItem) {
              var indentDelta = parseInt(indentItem.getAttribute('data-indent-delta'), 10);
              var indentTarget = resolveIndentElement(contentContextTarget);
              hideContentCtxMenu();
              if (indentTarget && !isNaN(indentDelta)) applyIndentBlock(indentTarget, indentDelta);
              return;
            }

            // 插入走独立分支：target 可能是 null（空白处），不能沿用下面的 target 判空
            if (insertItem) {
              var insKind = insertItem.getAttribute('data-insert-kind');
              var insSide = insertItem.getAttribute('data-insert-side');
              var insCtx = computeMenuInsertCtx(insKind, insSide);
              hideContentCtxMenu();
              startInsertEditor(insCtx, insKind);
              return;
            }

            var target = contentContextTarget;
            hideContentCtxMenu();
            if (!target) return;

            // 删除走独立分支：与缩进同理，菜单打开到点击之间 DOM 可能已重渲染，重新解析目标
            if (deleteBtn) {
              if (/^(TD|TH)$/.test(target.tagName)) {
                var delTbl = target.closest('table');
                deleteBlock(delTbl || target);
              } else {
                deleteBlock(target);
              }
              return;
            }

            if (copyBtn) {
              var selectedText = window.getSelection ? window.getSelection().toString() : '';
              if (selectedText) {
                copyTextToClipboard(selectedText);
                return;
              }
              if (target.tagName === 'PRE') {
                var codeEl = target.querySelector('code');
                copyTextToClipboard(codeEl ? codeEl.textContent : target.textContent);
              } else {
                copyTextToClipboard(target.textContent || '');
              }
            } else if (langBtn) {
              if (target.tagName === 'PRE') changeCodeBlockType(target);
            } else if (editBtn) {
              // 编辑面由「设置 → 编辑模式」决定（分块 / 整页），分发逻辑只有一处：
              // startEditForTarget()（见 30-core-fence.js）。这里不要再各写一份 if。
              startEditForTarget(target);
            }
          });

          document.body.appendChild(menu);
          // 必须先插入 DOM 才能量到真实尺寸（未挂载时 getBoundingClientRect 全为 0），
          // 所以位置校正放在这里，而不是创建菜单的时候。
          clampMenuIntoViewport(menu, x, y);
          contentCtxMenu = menu;
          // v1.1.43 层栈：正文菜单整层入栈；它内部的「主菜单 → 二级菜单」两步退出仍由
          // escapeContentCtxMenuLayer() 自己完成（一次 Esc 只往内退一层，语义与 v1.1.32 相同）。
          pushLayer('content-menu', escapeContentCtxMenuLayer);
        }


      // Esc 逐层关闭（v1.1.32）：先关最内层已展开的二级菜单，再关主菜单。
      // 旧实现一次 Esc 连主菜单一起关，与系统右键菜单的层次感不一致；
      // 三层（主菜单 → 插入 → 方向分组）时尤其需要逐层退出。返回值表示「是否消费了这次 Esc」。
      function escapeContentCtxMenuLayer() {
        if (!contentCtxMenu || contentCtxMenu.style.display === 'none') return false;
        var opened = contentCtxMenu.querySelectorAll('.context-submenu-wrap.open');
        if (opened.length) {
          Array.prototype.forEach.call(opened, closeCtxSubmenu);
          hideInsertPreview();
          return true;
        }
        hideContentCtxMenu();
        return true;
      }

      function hideContentCtxMenu() {
        // 菜单整体隐藏时清掉二级菜单的延迟关闭定时器：
        // 否则它会在菜单已删/已隐藏后再跑一次 closeCtxSubmenu，访问已脱离文档的节点
        cancelCtxSubmenuClose();
        if (contentCtxMenu) {
          contentCtxMenu.hidden = true;
          contentCtxMenu.style.display = 'none';
        }
        contentContextTarget = null;
        contentInsertBlock = null;
        contentLineAtPoint = null;
        contentBlankCtx = null;
        hideInsertPreview();
        popLayer('content-menu');
      }

      // 空白处右键的判定：落点在 #markdown-body 内但不在任何正文块上，
      // 或落在 .content 的留白区（正文容器 max-width:900px，两侧留白不属于 #markdown-body）。
      // 未打开文档（state.currentText 为 null）时不提供插入，避免预览线画在欢迎页上。
      function resolveContextMenuTarget(e) {
        var t = e.target;
        // 右键落在正在编辑的插入框 / 内联编辑器上时不弹菜单，否则会把编辑框当成「空白处」
        if (t.closest && (t.closest('.insert-wrapper') || t.closest('.inline-editor') || t.closest('.code-editor'))) return false;
        var pre = t.closest ? t.closest('pre') : null;
        var blockquote = t.closest ? t.closest('blockquote') : null;
        var textEl = t.closest ? t.closest('h1,h2,h3,h4,h5,h6,p,li,td,th,table') : null;
        if (blockquote) textEl = blockquote;

        if (pre || textEl) {
          contentContextTarget = pre || textEl;
          // 上/下插入要相对「顶层块」计算行号：li/td 等嵌套元素的 data-source-line
          // 指向自身所在行，直接用它算「下方」会漏掉整个列表/表格的其余行
          contentInsertBlock = getTopLevelBlock(pre || textEl);
          // 精确到「落点所在的那一行」：多行段落里也能插到中间的某一行之后。
          // 解析失败会返回 null，插入随即退回按块边界（旧行为），不会插错位置。
          contentLineAtPoint = resolveLineAtPoint(e.clientX, e.clientY);
          contentBlankCtx = null;
          return true;
        }
        if (typeof state.currentText !== 'string') return false;
        // 代码 / 配置文件不提供插入，空白处右键就没有任何可选项：
        // 此时返回 false，让浏览器弹出原生右键菜单，而不是把它拦掉却什么都不显示
        if (isCodeFile(state.currentPath)) return false;
        contentContextTarget = null;
        contentInsertBlock = null;
        contentLineAtPoint = null;
        contentBlankCtx = resolveBlankInsertContext(e.clientY);
        return true;
      }

      var markdownBodyForMenu = document.getElementById('markdown-body');
      if (markdownBodyForMenu) {
        markdownBodyForMenu.addEventListener('contextmenu', function (e) {
          if (!resolveContextMenuTarget(e)) return;
          e.preventDefault();
          e.stopPropagation();
          setTimeout(function () { showContentCtxMenu(e.clientX, e.clientY); }, 0);
        });
      }

      // 兜底：如果 markdown-body 上的右键监听未生效，用 document 级监听
      document.addEventListener('contextmenu', function (e) {
        if (e.defaultPrevented) return;
        var t = e.target;
        if (!t || !t.closest) return;
        // .content 覆盖正文留白区；#markdown-body 覆盖块与块之间的空隙
        if (!t.closest('.content') && !t.closest('#markdown-body')) return;
        if (!resolveContextMenuTarget(e)) return;
        e.preventDefault();
        setTimeout(function () { showContentCtxMenu(e.clientX, e.clientY); }, 0);
      });


      if (contentCtxMenu) {
        contentCtxMenu.addEventListener('click', function (e) {
          var copyBtn = e.target.closest('#ctx-content-copy');
          var editBtn = e.target.closest('#ctx-content-edit');
          if (!copyBtn && !editBtn) return;
          var target = contentContextTarget;
          hideContentCtxMenu();
          if (!target) return;

          if (copyBtn) {
              var selectedText = window.getSelection ? window.getSelection().toString() : '';
              if (selectedText) {
                copyTextToClipboard(selectedText);
                return;
              }

            if (target.tagName === 'PRE') {
              var codeEl = target.querySelector('code');
              copyTextToClipboard(codeEl ? codeEl.textContent : target.textContent);
            } else {
              copyTextToClipboard(target.textContent || '');
            }
          } else if (editBtn) {
            // 与动态菜单同一分发点（静态菜单是兜底路径，行为必须一致）
            startEditForTarget(target);
          }
        });
      }

      document.addEventListener('mousedown', function (e) {
        if (contentCtxMenu && contentCtxMenu.style.display !== 'none' && !contentCtxMenu.contains(e.target)) {
          hideContentCtxMenu();
        }
      });

      // 点击菜单里非「插入」区域：收起可能已展开的「插入」二级菜单，
      // 避免主菜单还开着、子菜单却悬在半空（子菜单在 wrap 内，contains 判定仍算「菜单内」）
      document.addEventListener('mousedown', function (e) {
        if (!contentCtxMenu || contentCtxMenu.style.display === 'none') return;
        var wrap = e.target.closest ? e.target.closest('.context-submenu-wrap') : null;
        Array.prototype.forEach.call(contentCtxMenu.querySelectorAll('.context-submenu-wrap.open'), function (w) {
          if (w !== wrap) closeCtxSubmenu(w);
        });
      });

      // 点击编辑器外部时，强制让编辑器失焦，从而触发保存
      document.addEventListener('mousedown', function (e) {
        if (e.target.closest && (e.target.closest('.code-editor') || e.target.closest('.inline-editor'))) return;
        var active = document.activeElement;
        if (active && (active.classList.contains('code-editor') || active.classList.contains('inline-editor'))) {
          active.blur();
        }
      });


      // 撤销改动按钮
      var undoBtn = document.getElementById('btn-undo-edit');
      if (undoBtn) {
        undoBtn.addEventListener('click', undoLastEdit);
      }

      // 整页编辑按钮（v1.1.26）：不管「设置 → 编辑模式」选的是哪一种，
      // 这个按钮都直接打开整页源码编辑弹层（用户的显式意图，不再二次判断模式）。
      var fullPageBtn = document.getElementById('btn-fullpage-edit');
      if (fullPageBtn) {
        fullPageBtn.addEventListener('click', function () {
          openPageEditor();
        });
      }

      // 导出下拉菜单
      var exportMenuBtn = document.getElementById('btn-export-menu');
      var exportDropdownMenu = document.getElementById('export-dropdown-menu');
      var exportDropdown = document.getElementById('export-dropdown');

      if (exportMenuBtn) {
        exportMenuBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          toggleExportMenu();
        });
      }

      if (exportDropdownMenu) {
        exportDropdownMenu.addEventListener('click', function (e) {
          e.stopPropagation();
        });
      }

      // 点击页面其他区域关闭下拉菜单
      document.addEventListener('click', function () {
        closeExportMenu();
      });

      var exportHtmlBtn = document.getElementById('btn-export-html');
      if (exportHtmlBtn) {
        exportHtmlBtn.addEventListener('click', function () {
          closeExportMenu();
          exportCurrentHtml();
        });
      }

      var exportPdfBtn = document.getElementById('btn-export-pdf');
      if (exportPdfBtn) {
        exportPdfBtn.addEventListener('click', function () {
          closeExportMenu();
          if (window.location.protocol === 'file:') {
            toast('PDF 导出需要本地服务器支持，请使用 python serve.py 启动后访问 http://localhost:8000');
            return;
          }
          exportCurrentPdf();
        });
      }

      // 文本上色：按钮内嵌色块只设定当前颜色；点按钮（色块以外的区域）应用当前颜色到选中文字
      let pendingColorRange = null;
      const textColorPicker = document.getElementById('text-color-picker');
      const applyTextColorBtn = document.getElementById('btn-apply-text-color');
      if (textColorPicker) {
        // 恢复上次使用的文字颜色
        try {
          const savedColor = localStorage.getItem('markdown-viewer-text-color');
          if (savedColor && /^#[0-9a-fA-F]{6}$/.test(savedColor)) textColorPicker.value = savedColor;
        } catch (e) {
          // ignore
        }
        textColorPicker.addEventListener('click', function (e) {
          e.stopPropagation(); // 点击色块只打开色盘改颜色，不触发按钮的应用逻辑
        });
        textColorPicker.addEventListener('change', function () {
          try {
            localStorage.setItem('markdown-viewer-text-color', textColorPicker.value);
          } catch (e) {
            // ignore
          }
          pendingColorRange = null; // 改了颜色，清除旧选区捕获
        });
      }
      if (applyTextColorBtn) {
        applyTextColorBtn.addEventListener('mousedown', function () {
          pendingColorRange = captureSelectionRange(); // 点击按钮前捕获正文选区
        });
        applyTextColorBtn.addEventListener('click', function (e) {
          if (e.target === textColorPicker) return; // 保险：色块点击不应用
          const color = textColorPicker ? textColorPicker.value : '#e02a2a';
          const ok = applyColorToSelection(pendingColorRange || captureSelectionRange(), color);
          if (ok) toast('已着色：' + color);
          pendingColorRange = null;
        });
      }
      const clearTextColorBtn = document.getElementById('btn-clear-text-color');
      if (clearTextColorBtn) {
        clearTextColorBtn.addEventListener('mousedown', function () {
          pendingColorRange = captureSelectionRange();
        });
        clearTextColorBtn.addEventListener('click', function () {
          const ok = removeColorFromSelection(pendingColorRange || captureSelectionRange());
          if (ok) toast('已取消文字颜色');
          pendingColorRange = null;
        });
      }



  }

  // ---------- 工作区文档链接在新窗口打开（?open= 入口） ----------
  //
  // 应用是纯前端的单页阅读器，**没有「文件级 URL」** —— 浏览器地址栏里只有 index.html，
  // 所以内部文档链接不能像外部链接那样 window.open(href)（那样开出来的是一张空白欢迎页）。
  // 做法：新标签页打开本应用自己的地址，并用 ?open=<工作区相对路径>#<锚点> 告诉它
  // 启动后要打开哪份文档、跳到哪个标题；新标签页启动时会先恢复默认目录，
  // 再按这个参数打开文件（openRequestedFileFromUrl）。
  //
  // 于是它有一个硬前提：**工作区必须是「默认目录」**（句柄或缓存快照能让新标签页自己恢复）。
  // 临时用「打开文件夹」选的目录在新标签页里并不存在，硬开会得到一个空白的欢迎页，
  // 所以此时直接回落到应用内跳转，并提示一次原因。

  // 在新标签页打开某个工作区文档（anchor 为空则只打开不跳转）。
  // 返回 true 表示已经在新标签页打开；false 表示调用方应回落到应用内跳转。
  function openInternalLinkNewTab(path, anchor) {
    if (!path) return false;
    if (!state.isDefaultSession) {
      if (!state.internalNewTabHintShown) {
        state.internalNewTabHintShown = true;
        toast('当前文件夹不是「默认目录」，新窗口无法恢复工作区，链接仍在应用内打开');
      }
      return false;
    }
    // 基址 = 当前页面地址去掉已有的 ?query 与 #hash（本页自己可能就是 ?open= 打开的，
    // 必须换掉旧的 open 参数，否则会一直打开第一篇）
    const base = location.href.split('#')[0].split('?')[0];
    let url = base + '?open=' + encodeURIComponent(path);
    if (anchor) url += '#' + encodeURIComponent(anchor);
    const opened = window.open(url, '_blank');
    // 弹窗被拦截：回落到应用内跳转，避免「点了没反应」
    if (!opened) return false;
    // 不把本页 window 交给新标签页（安全），也用不着它回写
    try { opened.opener = null; } catch (err) { /* 跨域时忽略 */ }
    return true;
  }

  // 从 ?open=<相对路径>#<锚点> 读出启动时要打开的目标。
  // 路径与锚点都可能被百分号编码（中文标题必然编码），两处都要解码；
  // 解码失败就按原样用，交给后续「找不到就明确提示」的兜底。
  function readStartupOpenRequest() {
    const m = /[?&]open=([^&]*)/.exec(location.search || '');
    if (!m) return null;
    let path = m[1];
    try { path = decodeURIComponent(path); } catch (err) { /* 保留原样 */ }
    if (!path) return null;
    let anchor = location.hash && location.hash.length > 1 ? location.hash.slice(1) : '';
    if (anchor) {
      try { anchor = decodeURIComponent(anchor); } catch (err) { /* 保留原样 */ }
    }
    return { path: path, anchor: anchor };
  }

  // 新标签页里：打开 ?open= 指定的文档并定位锚点。
  // 必须在 restoreDefaultDirectory() 之后调用 —— 那时 state.files 才有内容。
  // 找不到要**明确报出来**，不能静默停在欢迎页（用户只会看到「点了链接什么都没发生」）。
  async function openRequestedFileFromUrl() {
    const req = readStartupOpenRequest();
    if (!req) return;
    const item = state.files.find(function (f) { return f.path === req.path; });
    if (!item) {
      toast('新窗口里找不到该文档：' + req.path + '（新窗口只能恢复「默认目录」的工作区）');
      return;
    }
    await openFile(item);
    if (req.anchor) scrollToAnchor(req.anchor);
  }

  // 工作区跳转 / 图片放大预览
  function bindContentJumpEvents() {
      // 工作区内部 Markdown 跳转
      const markdownBody = document.getElementById('markdown-body');
      if (markdownBody) {
        markdownBody.addEventListener('click', function (e) {
          const a = e.target.closest('a');
          if (!a) return;
          const href = a.getAttribute('href') || '';
          const hashIndex = href.indexOf('#');
          const pathPart = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
          const anchor = hashIndex >= 0 ? href.slice(hashIndex + 1) : '';

          // data: / blob: 是页面内资源，不干预，交给浏览器默认行为
          if (/^(data:|blob:)/i.test(pathPart)) return;

          // 外部链接（http / https / mailto / tel）：
          // 「设置 → 外部链接在新窗口打开」开启时，用 window.open 在新窗口打开。
          //
          // 为什么在**点击时**判定，而不是渲染时给 <a> 写 target="_blank"：
          //   1) 改设置立刻生效，不必为改一个开关重渲染整篇文档（重渲染有滚动/闪屏代价，见 §6.18）；
          //   2) 只影响阅读器，导出的 HTML 不会被带上 target，产物行为保持原样；
          //   3) 按住 Ctrl / ⌘ / Shift / Alt 时交回浏览器，保留原生「新标签页 / 新窗口」语义，
          //      否则会把用户本来想要的新标签页强行变成 window.open 的新窗口。
          if (/^(https?:|mailto:|tel:)/i.test(pathPart)) {
            if (!state.settings.openLinksInNewTab) return;   // 关闭时保持历史行为（当前窗口打开）
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            // ⚠ 绝不能拿 window.open() 的返回值判断「弹窗是否被拦截」：
            //   只要 features 里带 noopener / noreferrer，规范就要求返回 null
            //   （新窗口的 opener 不可用、拿不到窗口引用），即返回值**每次**都是 null。
            //   旧实现把 null 当成「被拦截」并兜底 `location.href = href`，
            //   于是一次点击 = 新窗口打开 + **原窗口也跳到外部链接**（BUG.md 那条）。
            // 本处理器在点击的同步执行栈里执行，属于用户手势，浏览器不会拦截弹窗；
            // 万一被第三方拦截器拦下，也只是「这次没打开」，绝不能顺手改掉当前页面。
            // 也不用给 <a> 写 target="_blank"：Ctrl / ⌘ / Shift 点击的原生语义要保住（见上）。
            window.open(href, '_blank', 'noopener,noreferrer');
            return;
          }

          if (!pathPart) {
            // 纯页内锚点（#xxx）：精确命中时保持浏览器原生行为不变；只在「精确 id 查不到、
            // 但能按标题文本宽容匹配到」时才接管滚动 —— 手写 fragment 与渲染器生成 id
            // 常差在标点上（见 findAnchorElement）。两者都不中则仍交回浏览器。
            if (!anchor) return;
            // 「工作区文档链接在新窗口打开」：当前文档自己的 #锚点也算文档链接 ——
            // 在新标签页打开同一份文档并定位到那个标题，原窗口的阅读位置保持不变。
            // 不满足前提（非默认目录 / 弹窗被拦截）时返回 false，继续走下面的原生行为。
            if (state.settings.openInternalLinksInNewTab && state.currentPath &&
                openInternalLinkNewTab(state.currentPath, anchor)) {
              e.preventDefault();
              return;
            }
            if (document.getElementById(anchor)) return;
            if (!findAnchorElement(anchor)) return;
            e.preventDefault();
            scrollToAnchor(anchor);
            return;
          }

          const targetPath = resolveWorkspacePath(pathPart);
          const target = state.files.find(function (f) {
            return f.path === targetPath;
          });

          if (target) {
            e.preventDefault();
            let decodedAnchor = anchor;
            try {
              decodedAnchor = decodeURIComponent(anchor);
            } catch (err) {
              // 原样使用
            }
            // 工作区文档链接在新窗口打开：新标签页靠 ?open=<路径>#<锚点> 自己恢复工作区
            // 并打开该文档（详见 openInternalLinkNewTab）；前提不满足时它返回 false，
            // 继续走下面的应用内跳转 —— 既不会开出一个空白窗口，也不会「点了没反应」。
            if (state.settings.openInternalLinksInNewTab &&
                openInternalLinkNewTab(target.path, decodedAnchor)) return;
            if (target.path === state.currentPath) {
              scrollToAnchor(decodedAnchor);
            } else {
              openFile(target).then(function () {
                scrollToAnchor(decodedAnchor);
              });
            }
          } else if (/\.(md|markdown|mdown|mkd|txt)(#|$)/i.test(pathPart)) {
            e.preventDefault();
            toast('当前工作区找不到目标文档：' + pathPart);
          } else if (window.location.protocol === 'file:' && !/^(https?:|mailto:|tel:|data:|blob:|#)/i.test(href)) {
            // file:// 下浏览器禁止跳转到本地文件（会报 Unsafe attempt 错误），拦截并提示
            e.preventDefault();
            toast('file:// 模式下无法打开本地链接：' + pathPart);
          }
        });
      }

      // 单击图片：在当前页面弹层里放大查看（链接内的图片仍交给链接处理）
      const mdBodyForImage = document.getElementById('markdown-body');
      if (mdBodyForImage) {
        mdBodyForImage.addEventListener('click', function (e) {
          if (!e.target || !e.target.closest) return;
          const img = e.target.closest('img');
          if (!img) return;
          if (img.closest('a')) return; // 已包裹在链接中的图片遵循链接行为
          const src = img.getAttribute('src');
          if (!src) return;
          e.preventDefault();
          e.stopPropagation();
          // src 已由 renderMarkdown 统一走 resolveImageSrc 解析过（相对路径 / blob: / data: / http(s):）
          openImageLightbox(src);
        });
      }


  }

  // 代码块工具条（v1.1.40）：复制 / 折行。
  // 事件用**委托**挂在 #markdown-body 上，而不是进每个工具条按钮里：
  //   正文每次渲染都会重建 DOM（renderMarkdown 整块 innerHTML 覆盖），
  //   逐个按钮 addEventListener 每次都得重挂，且换文档后旧节点还活着时容易漏清理。
  // 复制入口是纯读操作，快照 / 只读模式同样可用（不涉及写盘）。
  function bindCodeToolbarEvents() {
    const mdBody = document.getElementById('markdown-body');
    if (!mdBody) return;
    mdBody.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest) return;
      const btn = e.target.closest('.code-toolbar-btn');
      if (!btn) return;
      // 工具条在 <pre> 内部：不阻止的话点击可能触发外层链接 / 图片弹层等处理器
      e.preventDefault();
      e.stopPropagation();
      const pre = btn.closest('pre');
      const codeEl = pre ? pre.querySelector('code') : null;
      const action = btn.getAttribute('data-code-action');
      if (action === 'copy') {
        // 读 textContent，不是 innerHTML：高亮把它拆成一堆 span，
        // innerHTML 会把标签一起抄走（与源码也不再逐字节相等）。
        // v1.1.43：再过一道 copyCodeTextFor() —— bash 块去掉列 0 的「$ 」提示符，
        // 其它语言逐字节原样。剥的只是「复制出来的文本」，不碰 DOM。
        if (!codeEl) return;
        copyTextToClipboard(copyCodeTextFor(codeEl));
        return;
      }
      if (action === 'wrap') {
        // 全局开关（同一个 state.settings.codeWrap，设置抽屉里的复选框是它的另一入口）。
        // 只改 CSS 变量 + 按钮状态，不重渲染（§6.18(b)：重建 DOM 会丢滚动）。
        state.settings.codeWrap = state.settings.codeWrap === false;
        applySettings();
        saveSettings();
        refreshCodeToolbarWrapButtons();
        renderSettingsEditor();
        toast(state.settings.codeWrap ? '代码块已开启自动折行' : '代码块已关闭自动折行（改为横向滚动）');
      }
    });
  }

  // 拖拽打开 / 快捷键
  function bindGlobalEvents() {
    // 拖拽打开
    window.addEventListener('dragover', function (e) {
      e.preventDefault();
    });
    window.addEventListener('drop', async function (e) {
      e.preventDefault();
      const items = e.dataTransfer && e.dataTransfer.items;
      if (items && items.length) {
        const entries = [];
        for (let i = 0; i < items.length; i++) {
          const entry = items[i].webkitGetAsEntry && items[i].webkitGetAsEntry();
          if (entry) entries.push(entry);
        }
        if (entries.length) {
          const wrappedLists = await Promise.all(entries.map(readEntry));
          const wrapped = wrappedLists.flat();
          const isFolderDrop = entries.length === 1 && entries[0].isDirectory;

          // 优先尝试获取真实可写目录句柄（Chrome/Edge 122+ 的 getAsFileSystemHandle），
          // 让拖入的文件夹也能直接写回磁盘；不支持或失败时退回只读快照模式
          let realDirHandle = null;
          if (isFolderDrop && items[0] && typeof items[0].getAsFileSystemHandle === 'function') {
            try {
              const h = await items[0].getAsFileSystemHandle();
              if (h && h.kind === 'directory') realDirHandle = h;
            } catch (err) {
              console.warn('[Markdown Viewer] 获取拖入目录句柄失败，使用兼容模式', err);
            }
          }

          if (realDirHandle) {
            state.dirHandle = realDirHandle;
            state.dirReadOnly = false;
            // 拖入的是文件夹：不自动打开第一篇
            indexWrappedFiles(wrapped, false);
            // 拖入的目录：仅打开浏览，不自动设为默认目录（由「设定默认目录」显式保存）
            state.isDefaultSession = false;
            toast('已打开文件夹（可编辑写回磁盘），点击左侧文件打开');
            return;
          }

            state.dirHandle = null;
            state.dirReadOnly = isFolderDrop;
            state.isDefaultSession = false;

            // 文件夹拖入不自动打开；单个/散文件拖入仍自动打开第一篇
            indexWrappedFiles(wrapped, !isFolderDrop);
            if (isFolderDrop) {
              // 只读兼容目录：构建内存快照供编辑写缓存，不写入默认目录槽
              buildSnapshotInMemory(wrapped);
            }
            return;
        }
      }
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length) indexFiles(files, true); // 拖入文件/无目录结构的列表：自动打开第一篇
    });

    // 快捷键
    document.addEventListener('keydown', function (e) {
      // Esc 已统一交给 layerStack（v1.1.43）：这里不再有 Escape 分支，
      // 也不会再出现「一次 Esc 顺手把设置抽屉也关了」。
      if ((e.ctrlKey || e.metaKey) && e.key === 'o') {
        e.preventDefault();
        openSingleFile();
      }
    });
  }
  // === BIND_EVENTS_END ===

  function restoreTheme() {
    try {
      const saved = localStorage.getItem('markdown-viewer-theme');
      if (saved) {
        const parsed = JSON.parse(saved);
        state.theme = completeTheme(parsed);
        applyTheme();
        return;
      }
    } catch (e) {
      // ignore
    }

    // 如果 localStorage 没有，尝试从 IndexedDB 恢复上次导入/保存的主题
    loadThemeFromIndexedDB().then(function (indexedTheme) {
      if (indexedTheme) {
        state.theme = completeTheme(indexedTheme);
        applyTheme();
      } else {
        setTheme('github-light');
      }
    }).catch(function () {
      setTheme('github-light');
    });
  }

  function init() {
    console.log('[Markdown Viewer] 离线渲染器已启用 (v1.1.47)');
    registerCustomLanguages();
    initMarkdown();
    loadSettings();
    applySettings();
    // 把已保存的设置回填到抽屉里的输入框。
    // 原先只在 openDrawer() 里调用 renderSettingsEditor()，导致首次打开页面的
    // 那一刻控件显示的是 HTML 里的默认值而不是用户存过的值（打开抽屉时才纠正）。
    // 这里在绑定事件前先同步一次，保证控件与真实设置一致。
    renderSettingsEditor();
    // 工作区根路径（v1.1.47，BUG.md BUG-01）：必须在 bindEvents / renderTree 之前读进来，
    // 否则第一帧的右键菜单文案还是「未设根路径」，用户会看到一次错误承诺。
    // 先读 ?root=（显式意图，优先级高），没有再用 localStorage 里存过的值；
    // 读进来之后重跑一次回填，否则抽屉里的输入框显示的是 HTML 里的空值。
    const startupRoot = readStartupRootRequest();
    if (startupRoot) saveWorkspaceRoot(startupRoot);
    else loadWorkspaceRoot();
    renderSettingsEditor();
    restoreSettingsSections();   // v1.1.29：恢复设置分组的展开 / 收起态（HTML 里默认全部收起，不写 open）
    loadUserThemes();
    renderThemePresets();
    loadPdfColors();
    loadPdfLayout();
    loadThemeMode();
    restoreTheme();
    loadSidebarState();
    // 侧栏宽度 + 目录展开态 + 阅读现场都要在 renderTree / 恢复目录**之前**读进来，
    // 否则第一帧画出来的是默认宽度与全收起的树，然后才「跳」到正确状态
    loadSidebarWidth();
    loadExpandedFolders();
    loadReadingState();
    loadToolbarState();
    setSidebarTab(state.sidebarTab);
    bindEvents();
    // 滚动位置落盘 + 大纲跟随的监听（都只挂一次）
    bindReadingStateTracking();
    bindOutlineSpy();
    renderTree();
    restoreDefaultDirectory()
      // 恢复完工作区再处理 ?open= 入口（新标签页由内部链接打开时才有这个参数）。
      // 必须排在恢复之后：那时 state.files 才有内容，才找得到目标文档。
      .then(openRequestedFileFromUrl)
      // 没有 ?open= 时，恢复上次读到的文档与滚动位置（A1 会话恢复）
      .then(restoreLastSessionDocument)
      .catch(function (e) {
        console.warn('恢复默认目录失败', e);
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
