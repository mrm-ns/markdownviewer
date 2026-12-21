  // ---------- 主题生成 ----------
  // opts.commentItalic：代码块注释是否斜体。
  // 为什么要显式传参而不是直接读 state.settings：
  //   buildPdfCss() 会带着**PDF 配色**调用本函数，若在这里隐式读全局设置，
  //   「谁决定了输出」就藏在函数体里，调用方无法表达自己的意图。
  // 传 undefined 时回落 state.settings.commentItalic（阅读器路径不传参即可）。
  function themeCss(theme, opts) {
    const colors = theme.colors;
    const commentItalic = (opts && opts.commentItalic !== undefined)
      ? !!opts.commentItalic
      : !!(state.settings && state.settings.commentItalic);
    const vars = COLOR_DEFS.map(function (def) {
      return '--md-' + def[0] + ': ' + colors[def[0]] + ';';
    }).join('\n');

    return [
      ':root {',
      vars,
      '}',
      '',
      '.markdown-body pre, .markdown-body pre code.hljs {',
      '  background-color: var(--md-codeBackground);',
      '  color: var(--md-codeText);',
      '}',
      '',
      '.markdown-body :not(pre) > code {',
      '  background-color: var(--md-inlineCodeBackground);',
      '  color: var(--md-codeText);',
      '}',
      '',
      '.markdown-body .hljs-comment, .markdown-body .hljs-quote { color: var(--md-comment); font-style: ' + (commentItalic ? 'italic' : 'normal') + '; }',
      '.markdown-body .hljs-keyword, .markdown-body .hljs-doctag { color: var(--md-keyword); }',
      '.markdown-body .hljs-selector-tag { color: var(--md-selectorTag); }',
      '.markdown-body .hljs-literal { color: var(--md-literal); }',
      '.markdown-body .hljs-string, .markdown-body .hljs-regexp, .markdown-body .hljs-addition { color: var(--md-string); }',
      '.markdown-body .hljs-number { color: var(--md-number); }',
        '.markdown-body .hljs-symbol { color: var(--md-symbol); }',
        '.markdown-body .hljs-bullet { color: var(--md-bullet); }',
        '.markdown-body .hljs-bashPrompt { color: var(--md-bashPrompt); font-weight: bold; }',
        '.markdown-body .hljs-bashOption { color: var(--md-bashOption); }',
      '.markdown-body .hljs-title { color: var(--md-title); }',
      '.markdown-body .hljs-title.function_, .markdown-body .hljs-title.class_ { color: var(--md-function); }',
      '.markdown-body .hljs-function { color: var(--md-function); }',
      '.markdown-body .hljs-variable, .markdown-body .hljs-template-variable { color: var(--md-variable); }',
      '.markdown-body .hljs-attribute { color: var(--md-attribute); }',
      '.markdown-body .hljs-built_in { color: var(--md-built_in); }',
      '.markdown-body .hljs-type { color: var(--md-type); }',
      '.markdown-body .hljs-meta { color: var(--md-meta); }',
      '.markdown-body .hljs-tag { color: var(--md-tag); }',
      '.markdown-body .hljs-name { color: var(--md-name); }',
      '.markdown-body .hljs-selector-id { color: var(--md-selectorId); }',
      '.markdown-body .hljs-selector-class { color: var(--md-selectorClass); }',
      '.markdown-body .hljs-link { color: var(--md-link); text-decoration: underline; }',
      '.markdown-body .hljs-deletion { color: var(--md-deletion); background-color: rgba(255, 0, 0, 0.08); }',
      '.markdown-body .hljs-emphasis { color: var(--md-emphasis); font-style: italic; }',
      '.markdown-body .hljs-strong { color: var(--md-strong); font-weight: bold; }',
      '.markdown-body .hljs-formula { color: var(--md-formula); }',
      '.markdown-body .hljs-section { color: var(--md-section); font-weight: bold; }',
      '.markdown-body .hljs-params { color: var(--md-params); }',
      '.markdown-body .hljs-operator { color: var(--md-operator); }',
      '.markdown-body .hljs-punctuation { color: var(--md-punctuation); }',
      '.markdown-body .hljs-meta .hljs-string { color: var(--md-metaString); }',
      '.markdown-body .hljs-meta .hljs-keyword { color: var(--md-metaKeyword); }',
      '.markdown-body .hljs-subst { color: var(--md-subst); }',
      '.markdown-body .hljs-comment .hljs-title { color: var(--md-commentTitle); }',
      '',
      '/* ===== 用户自定义高级 CSS ===== */',
      theme.customCSS || ''
    ].join('\n');
  }

  function applyTheme() {
    // 主题槽懒初始化（见下方「浅色 / 深色主题槽」段）：applyTheme 是「主题真正生效」的唯一出口，
    // restoreTheme() 恢复完主题后必然经过这里 —— 在这里读槽只执行一次，且一定早于任何用户交互。
    ensureThemeSlots();
    const theme = state.theme;
    let style = document.getElementById('dynamic-theme-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'dynamic-theme-style';
      document.head.appendChild(style);
    }
    style.textContent = themeCss(theme);

    document.documentElement.setAttribute('data-app-theme', theme.isDark ? 'dark' : 'light');
    // 工具栏「一键深色」按钮的图标跟着实际模式走（从主题抽屉、预设、导入主题改模式时都同步）
    updateDarkModeButton();
    // 主题抽屉顶部的「☀️ 浅色 / 🌙 深色」二选一与槽名提示（v1.1.28）也在这里刷新 ——
    // 任何一条改主题的路径都会经过 applyTheme()，所以它是这两个控件唯一的刷新点。
    renderAppearanceSwitch();
  }

  // ---------- 一键切换浅色 / 深色（v1.1.25 → v1.1.28 改成主题槽） ----------
  // 旧路径要「🎨 主题 → 勾选深色 → 保存」，而且文案写的是「深色文档背景」，
  // 实际却把工具栏 / 侧栏 / 正文背景整体切成深色 —— 说明与行为不符、入口也太深。
  // v1.1.28 起不再「把当前主题的 isDark 取反」：那样切过去还是同一套配色，
  // 浅色读者切到「深色」仍看到白底黑字（配色没变），等于没切。现在维护两套主题槽。
  function updateDarkModeButton() {
    const btn = document.getElementById('btn-toggle-dark');
    if (!btn) return;
    const dark = !!(state.theme && state.theme.isDark);
    btn.textContent = dark ? '☀️' : '🌙';
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    btn.title = dark ? '切换到浅色主题' : '切换到深色主题';
  }

  // === THEME_SLOTS_BEGIN ===
  // 浅色 / 深色主题槽：两套主题各自记住上一次用过的那个（含用户导入的主题），
  // 「一键切换」= 应用另一个槽里的主题。存储只用一个 key（两个槽一起写），
  // 因为槽是成对语义 —— 分两个 key 会出现「一读一写」的半旧半新状态。
  const THEME_SLOTS_KEY = 'markdown-viewer-theme-slots';
  let themeSlotsLoaded = false;
  // 每个槽里的主题是否来自用户存储（true）还是「从未初始化」的预设兜底（false）。
  // 只有 false 的槽才允许被「当前正在用的主题」填充 —— 用户已经选过的槽绝不能被刷新覆盖，
  // 否则每次打开页面都会把槽重置成上次恢复的那一个主题。
  let themeSlotsFromStorage = { light: false, dark: false };

  function cloneTheme(theme) {
    const src = theme || {};
    return {
      name: src.name || 'custom',
      isDark: !!src.isDark,
      colors: Object.assign({}, src.colors),
      customCSS: String(src.customCSS || '')
    };
  }

  function themeKindName(theme) {
    return theme && theme.isDark ? 'dark' : 'light';
  }

  // 读槽：每个槽都用 completeTheme() 归一（老数据/手改数据缺字段也不会渲染成空白配色）。
  // 数据损坏（非法 JSON、null、空对象、缺 colors）一律回落预设 —— 主题是启动必经路径，
  // 这里抛错会让整个应用白屏。
  function loadThemeSlots() {
    let parsed = null;
    try {
      parsed = JSON.parse(localStorage.getItem(THEME_SLOTS_KEY) || 'null');
    } catch (e) {
      parsed = null;   // 非法 JSON 当作没存过
    }
    if (!parsed || typeof parsed !== 'object') parsed = {};

    const presetFor = { light: 'github-light', dark: 'github-dark' };
    const slots = { light: null, dark: null };
    ['light', 'dark'].forEach(function (kind) {
      const raw = parsed[kind];
      const usable = !!raw && typeof raw === 'object'
        && !!raw.colors && typeof raw.colors === 'object';
      themeSlotsFromStorage[kind] = usable;
      const theme = completeTheme(usable ? raw : THEMES[presetFor[kind]]);
      // 槽的 kind 就是它的身份：浅色槽里只能放浅色主题。
      // 万一存进来的数据 isDark 与槽不符（手改 / 旧数据），按槽纠正 ——
      // 否则点「☀️ 浅色」却把界面切深了，且 active 高亮会对不上。
      theme.isDark = kind === 'dark';
      slots[kind] = theme;
    });
    state.themeSlots = slots;
    themeSlotsLoaded = true;
  }

  function saveThemeSlots() {
    const slots = state.themeSlots || {};
    const data = {
      light: cloneTheme(slots.light || completeTheme(THEMES['github-light'])),
      dark: cloneTheme(slots.dark || completeTheme(THEMES['github-dark']))
    };
    try {
      localStorage.setItem(THEME_SLOTS_KEY, JSON.stringify(data));
    } catch (e) {
      // 某些隐私模式下 localStorage 不可用，忽略即可（槽仍在内存里生效）
    }
  }

  // 把某个主题记进它自己那一种明暗的槽里。
  // 只按 isDark 决定槽位 —— 调用方不需要知道「当前是浅色还是深色」。
  function rememberThemeSlot(theme) {
    if (!theme) return;
    if (!state.themeSlots) state.themeSlots = { light: null, dark: null };
    const kind = themeKindName(theme);
    state.themeSlots[kind] = cloneTheme(theme);
    themeSlotsFromStorage[kind] = true;
    saveThemeSlots();
  }

  // 槽里那个主题的显示名：预设用 THEMES 的 label，用户导入的用 userThemes 的 label，
  // 认不出（例如已保存成 'custom'）时回落 name，再兜底「自定义」。
  function themeSlotLabel(kind) {
    const slots = state.themeSlots || {};
    const theme = slots[kind] || THEMES[kind === 'dark' ? 'github-dark' : 'github-light'];
    if (!theme) return '自定义';
    const name = theme.name || '';
    const preset = THEMES[name];
    if (preset && preset.label) return preset.label;
    if (name === 'custom') return '自定义';
    const userTheme = (state.userThemes || []).find(function (t) { return t.name === name; });
    if (userTheme) return userTheme.label || userTheme.name;
    return name || '自定义';
  }

  // 应用某个槽里的主题 —— 「一键切换」与抽屉里的「☀️ 浅色 / 🌙 深色」二选一都走这里。
  function applyThemeSlot(kind) {
    const target = kind === 'dark' ? 'dark' : 'light';
    if (!themeSlotsLoaded) loadThemeSlots();
    const slots = state.themeSlots || (state.themeSlots = { light: null, dark: null });
    let slot = slots[target];
    if (!slot) {
      // 槽为空（理论上 loadThemeSlots 已兜底，这里再兜一次，避免 applyThemeSlot 早于初始化被调用）
      slot = completeTheme(THEMES[target === 'dark' ? 'github-dark' : 'github-light']);
      slot.isDark = target === 'dark';
      slots[target] = slot;
    }
    state.theme = completeTheme(slot);
    // 明暗由槽决定，不信槽里存的值（与 loadThemeSlots 同一个口径）
    state.theme.isDark = target === 'dark';
    applyTheme();
    renderThemeEditor();
    saveThemeToStorage();
    toast(target === 'dark'
      ? '已切换到深色主题：' + themeSlotLabel('dark')
      : '已切换到浅色主题：' + themeSlotLabel('light'));
  }

  function toggleAppearance() {
    if (!themeSlotsLoaded) loadThemeSlots();
    applyThemeSlot(state.theme && state.theme.isDark ? 'light' : 'dark');
  }

  // 兼容别名：工具栏 #btn-toggle-dark 仍绑这个名字（见 60-ui-init.js 的 bindQuickToggleEvents）
  function toggleDarkMode() {
    toggleAppearance();
  }

  // 主题抽屉顶部「☀️ 浅色 / 🌙 深色」二选一 + 槽名提示的唯一刷新点（由 applyTheme 调用）。
  // 控件由 index.html 提供，可能还没渲染出来（或旧版本没有），所以逐个判空。
  function renderAppearanceSwitch() {
    const dark = !!(state.theme && state.theme.isDark);
    const lightBtn = document.getElementById('appearance-light');
    if (lightBtn) {
      lightBtn.classList.toggle('active', !dark);
      lightBtn.setAttribute('aria-pressed', dark ? 'false' : 'true');
    }
    const darkBtn = document.getElementById('appearance-dark');
    if (darkBtn) {
      darkBtn.classList.toggle('active', dark);
      darkBtn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    }
    const hint = document.getElementById('appearance-hint');
    if (hint) {
      hint.textContent = '☀️ 浅色：' + themeSlotLabel('light') + ' · 🌙 深色：' + themeSlotLabel('dark');
    }
  }

  // 懒初始化：读一次槽（只执行一次），并把「当前正在用的主题」补进它自己的槽。
  // 为什么需要补：首次升级到这个版本时两个槽都还没数据，restoreTheme() 恢复出来的
  // 可能是用户导入的深色主题；不补的话第一次点「一键切换」会跳到预设 github-dark，
  // 把用户正在用的主题顶掉。
  function ensureThemeSlots() {
    if (!themeSlotsLoaded) loadThemeSlots();
    seedThemeSlot();
  }

  function seedThemeSlot() {
    const theme = state.theme;
    if (!theme) return;
    const kind = themeKindName(theme);
    // 用户已经明确选过的槽不动（否则刷新会把槽重置成恢复出来的那个主题）
    if (themeSlotsFromStorage[kind]) return;
    const current = (state.themeSlots || {})[kind];
    // 槽内容已经就是当前主题时不必重写（applyTheme 会被频繁调用，避免无意义的 localStorage 写入）
    if (current
      && current.name === theme.name
      && !!current.isDark === !!theme.isDark
      && current.customCSS === String(theme.customCSS || '')
      && JSON.stringify(current.colors) === JSON.stringify(theme.colors || {})) {
      return;
    }
    if (!state.themeSlots) state.themeSlots = { light: null, dark: null };
    state.themeSlots[kind] = cloneTheme(theme);
    saveThemeSlots();
  }
  // === THEME_SLOTS_END ===

  function saveThemeToStorage() {
    const data = themeExportData();
    try {
      localStorage.setItem('markdown-viewer-theme', JSON.stringify(data));
    } catch (e) {
      // 某些隐私模式下 localStorage 不可用，忽略即可
    }
    saveThemeToIndexedDB(data);
  }

  function themeExportData() {
    return {
      name: state.theme.name,
      isDark: state.theme.isDark,
      colors: state.theme.colors,
      customCSS: state.theme.customCSS || '',
      pdfColors: state.pdfColors,
      pdfLayout: state.pdfLayout
    };
  }

  // ---------- 导出 PDF 主题存储（配色 + 版式） ----------
  function loadPdfColors() {
    try {
      const saved = localStorage.getItem('markdown-viewer-pdf-colors');
      if (saved) {
        const parsed = JSON.parse(saved);
        Object.keys(PDF_BASE_COLORS).forEach(function (k) {
          if (parsed[k] && /^#[0-9a-fA-F]{6}$/.test(parsed[k])) state.pdfColors[k] = parsed[k];
        });
      }
    } catch (e) {
      // ignore
    }
  }

  function savePdfColors() {
    try {
      localStorage.setItem('markdown-viewer-pdf-colors', JSON.stringify(state.pdfColors));
    } catch (e) {
      // ignore
    }
  }

  // ---------- 导出 PDF 版式存储 ----------
  // 单独一个 key：颜色那份（markdown-viewer-pdf-colors）已存在用户机器上，
  // 沿用旧 key、不改结构，老数据零迁移。
  function loadPdfLayout() {
    try {
      const saved = localStorage.getItem('markdown-viewer-pdf-layout');
      if (saved) state.pdfLayout = normalizePdfLayout(JSON.parse(saved));
    } catch (e) {
      // ignore
    }
  }

  function savePdfLayout() {
    try {
      localStorage.setItem('markdown-viewer-pdf-layout', JSON.stringify(state.pdfLayout));
    } catch (e) {
      // ignore
    }
  }

  function loadThemeMode() {
    try {
      const m = localStorage.getItem('markdown-viewer-theme-mode');
      if (m === 'pdf' || m === 'code') state.themeMode = m;
    } catch (e) {
      // ignore
    }
  }

  // ---------- 用户导入主题管理 ----------
  function loadUserThemes() {
    try {
      const saved = localStorage.getItem('markdown-viewer-user-themes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          state.userThemes = parsed.map(function (t) {
            const theme = completeTheme(t);
            theme.label = t.label || theme.name;
            return theme;
          });
        }
      }
    } catch (e) {
      // ignore
    }
  }

  function saveUserThemes() {
    try {
      localStorage.setItem('markdown-viewer-user-themes', JSON.stringify(state.userThemes));
    } catch (e) {
      // ignore
    }
  }

  // 预设下拉框按明暗分组（v1.1.28）：用户挑主题时先想到的是「我要浅色还是深色」，
  // 平铺 7 个选项看不出哪些是深色。用 <optgroup> 而不是两个下拉框 ——
  // setTheme(name) / #theme-preset 的 change 绑定都按一个 select 工作，结构不变。
  function renderThemePresets() {
    const select = document.getElementById('theme-preset');
    if (!select) return;
    const lightKeys = ['github-light', 'solarized-light'];
    const darkKeys = ['github-dark', 'atom-one-dark', 'dracula', 'keepalived'];
    function optionHtml(value, label) {
      return '<option value="' + escapeHtml(value) + '">' + escapeHtml(label) + '</option>';
    }
    let lightHtml = '';
    let darkHtml = '';
    lightKeys.forEach(function (key) {
      const t = THEMES[key];
      if (t) lightHtml += optionHtml(key, t.label || key);
    });
    darkKeys.forEach(function (key) {
      const t = THEMES[key];
      if (t) darkHtml += optionHtml(key, t.label || key);
    });
    // 用户导入的主题按它自己的 isDark 归组（没有 isDark 的当浅色，与 completeTheme 口径一致）
    (state.userThemes || []).forEach(function (t) {
      const html = optionHtml(t.name, t.label || t.name);
      if (t.isDark) darkHtml += html;
      else lightHtml += html;
    });
    let html = '';
    if (lightHtml) html += '<optgroup label="☀️ 浅色主题">' + lightHtml + '</optgroup>';
    if (darkHtml) html += '<optgroup label="🌙 深色主题">' + darkHtml + '</optgroup>';
    // 「自定义」不放明暗组里：它既不是一个配色方案，也不参与一键切换
    if (THEMES['custom']) {
      html += '<optgroup label="其它">' + optionHtml('custom', THEMES['custom'].label || '自定义') + '</optgroup>';
    }
    select.innerHTML = html;
  }


  // ---------- 阅读设置（字号等） ----------
  function loadSettings() {
    try {
      const saved = localStorage.getItem('markdown-viewer-settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        state.settings = {
          textSize: Number(parsed.textSize) || 16,
          codeSize: Number(parsed.codeSize) || 13.5,
            inlineCodeSize: Number(parsed.inlineCodeSize) || 12,
          // 代码块注释是否斜体：**只在显式存过 true 时才算开启**。
          // 与下面 imageBackground 的写法相反，因为默认值相反：
          // 老版本设置里没有这个字段，用 Boolean() 会得到 false，
          // 恰好等于新默认值「正体」，所以这里必须用 === true
          //（若写成 parsed.commentItalic !== false，老用户升级后会被判成「斜体」）。
          commentItalic: parsed.commentItalic === true,
          // 图片背景：默认开启白底。
          // 只在显式存过 false 时才关闭（用 !== false 而不是 Boolean()，
          // 这样老版本设置里没有这个字段时，升级后按默认「开启」处理）
          imageBackground: parsed.imageBackground !== false,
          imageBackgroundColor: normalizeCssColor(parsed.imageBackgroundColor) || '#ffffff',
          // 外部链接是否新窗口打开：默认关闭，保持历史行为。
          // 与 commentItalic 同理用 === true —— 老版本设置里没有这个字段，
          // 若写成 !== false，老用户升级后会被判成「开启」，与默认值相反。
          openLinksInNewTab: parsed.openLinksInNewTab === true,
          // 阅读宽度（v1.1.25）：0 = 占满窗口。
          // 老版本设置里没有这个字段 → normalizeReadingWidth(undefined) 返回默认 900，
          // 与历史版式完全一致（不能因为升级就把正文拉宽）。
          readingWidth: normalizeReadingWidth(parsed.readingWidth),
          // 工作区文档链接是否新窗口打开：同样默认关闭（=== true 才开）。
          openInternalLinksInNewTab: parsed.openInternalLinksInNewTab === true,
          // 编辑模式（v1.1.26）：只认 'page'，其余（含老版本没这个字段）一律 'block' = 历史行为。
          editMode: normalizeEditMode(parsed.editMode),
          // 代码块自动折行（v1.1.40）：用 !== false 而不是 Boolean() ——
          // 老版本设置里没有这个字段，升级后必须落到默认「开启」（= 历史外观不变）。
          codeWrap: parsed.codeWrap !== false
        };
      }
    } catch (e) {
      // ignore
    }
  }

  // 校验颜色值，只接受 CSS 颜色字面量（#rgb / #rrggbb / #rrggbbaa / 具名色 / rgb() 等），
  // 避免把任意字符串写进 CSS 变量造成样式注入或无效值
  function normalizeCssColor(value) {
    if (typeof value !== 'string') return '';
    const v = value.trim();
    if (!v || v.length > 32) return '';
    if (/^#[0-9a-f]{3,8}$/i.test(v)) return v;
    if (/^[a-z]+$/i.test(v)) return v;
    if (/^rgba?\(\s*[\d.%,\s/]+\)$/i.test(v)) return v;
    if (/^hsla?\(\s*[\d.%,\s/deg]+\)$/i.test(v)) return v;
    return '';
  }

  function saveSettings() {
    try {
      localStorage.setItem('markdown-viewer-settings', JSON.stringify(state.settings));
    } catch (e) {
      // ignore
    }
  }

  // 阅读宽度校验：0 表示「占满窗口」（CSS 侧写成 max-width: none），
  // 其余夹在 600–1600 之间。注意 Number('') === 0 且 Number(undefined) === NaN ——
  // 因此「没存过」和「清空输入框」都必须显式回落到默认值 900，不能靠 ||。
  function normalizeReadingWidth(value) {
    if (value === 0 || value === '0') return 0;
    if (value === undefined || value === null || value === '') return 900;
    const n = Number(value);
    if (!isFinite(n)) return 900;
    if (n === 0) return 0;
    return Math.round(Math.min(1600, Math.max(600, n)));
  }

  // 编辑模式校验（v1.1.26）：唯一出口，避免 localStorage 里的脏值让「编辑」按钮找不到编辑面。
  // 只允许 'block'（分块编辑，默认）与 'page'（整页编辑），其余一律回落 'block'。
  function normalizeEditMode(value) {
    return value === 'page' ? 'page' : 'block';
  }

  function applySettings() {
    const root = document.documentElement;
    root.style.setProperty('--md-text-size', state.settings.textSize + 'px');
    root.style.setProperty('--md-code-size', state.settings.codeSize + 'px');
    root.style.setProperty('--md-inline-code-size', state.settings.inlineCodeSize + 'px');
    // 图片背景：用 CSS 变量驱动，样式表里统一用它给正文图片铺底
    root.style.setProperty('--md-image-bg', state.settings.imageBackground
      ? state.settings.imageBackgroundColor
      : 'transparent');
    // 背景必须与图片**完全贴合**：留内边距会像「相框把图片包起来」，
    // 所以这里恒为 0（保留变量是为了样式表里有一处可覆盖的入口）。
    root.style.setProperty('--md-image-padding', '0px');
    // 阅读宽度：0 = 占满窗口 → 写 none（不能写 0px，那会把正文压成一条线）
    root.style.setProperty('--md-reading-width',
      state.settings.readingWidth > 0 ? state.settings.readingWidth + 'px' : 'none');
    // 代码块自动折行（v1.1.40）：**只写这一个变量**，样式表里 pre code 的
    // white-space 用 var(--md-code-wrap, pre-wrap) 消费（§10：换行只由 CSS 控制）。
    // 默认 pre-wrap = 历史外观，老用户的设置里没有这个字段也不会变样。
    root.style.setProperty('--md-code-wrap', state.settings.codeWrap === false ? 'pre' : 'pre-wrap');
    // 注释斜体是写在 themeCss 生成的那段 CSS 里的（不是 CSS 变量），
    // 所以改设置后必须重新生成主题样式，否则开关要等切主题才生效。
    applyTheme();
  }

  function renderSettingsEditor() {
    const textInput = document.getElementById('text-size');
    const codeInput = document.getElementById('code-size');
    const inlineCodeInput = document.getElementById('inline-code-size');
    if (textInput) textInput.value = state.settings.textSize;
    if (codeInput) codeInput.value = state.settings.codeSize;
    if (inlineCodeInput) inlineCodeInput.value = state.settings.inlineCodeSize;
    const commentItalicToggle = document.getElementById('comment-italic-toggle');
    if (commentItalicToggle) commentItalicToggle.checked = !!state.settings.commentItalic;
    const imageBgToggle = document.getElementById('image-background-toggle');
    const imageBgColor = document.getElementById('image-background-color');
    if (imageBgToggle) imageBgToggle.checked = !!state.settings.imageBackground;
    if (imageBgColor) imageBgColor.value = state.settings.imageBackgroundColor || '#ffffff';
    // 设置抽屉里的项也在这里回填：renderSettingsEditor() 是「设置 → 控件」的唯一出口，
    // 新增设置项只要往这里加一行，两个抽屉打开时都会同步（见 AGENTS §6.15 第 6 条）
    const openLinksToggle = document.getElementById('open-external-links-new-tab-toggle');
    if (openLinksToggle) openLinksToggle.checked = !!state.settings.openLinksInNewTab;
    // 两个链接开关相互独立：外部链接（http/https/mailto/tel）与工作区文档链接。
    const openInternalLinksToggle = document.getElementById('open-internal-links-new-tab-toggle');
    if (openInternalLinksToggle) openInternalLinksToggle.checked = !!state.settings.openInternalLinksInNewTab;
    // 阅读宽度（设置抽屉）：0 也要能回填（String(0) === '0'，对应 <option value="0">占满窗口</option>）
    const readingWidthSelect = document.getElementById('reading-width');
    if (readingWidthSelect) readingWidthSelect.value = String(state.settings.readingWidth);
    // 编辑模式（设置抽屉，v1.1.26）：分块编辑 / 整页编辑
    const editModeSelect = document.getElementById('edit-mode-select');
    if (editModeSelect) editModeSelect.value = normalizeEditMode(state.settings.editMode);
    // 代码块自动折行（设置抽屉，v1.1.40）：默认开启，只有显式存过 false 才是关
    const codeWrapToggle = document.getElementById('code-wrap-toggle');
    if (codeWrapToggle) codeWrapToggle.checked = state.settings.codeWrap !== false;
    // 工作区根路径（设置抽屉，v1.1.47）：它不在 state.settings 里（见 12-core-state.js 的注释），
    // 但「设置 → 控件」的唯一回填出口仍是这里，所以照样在这里写一处。
    const workspaceRootInput = document.getElementById('workspace-root-input');
    if (workspaceRootInput) workspaceRootInput.value = state.workspaceRoot || '';
  }


  function setTheme(name) {
    const userTheme = state.userThemes.find(function (t) { return t.name === name; });
    if (userTheme) {
      state.theme = completeTheme(userTheme);
      state.theme.name = userTheme.name;
      applyTheme();
      renderThemeEditor();
      saveThemeToStorage();
      // 选过的主题记进它自己那一种明暗的槽（v1.1.28）：下次「一键切换」切回来就是它
      rememberThemeSlot(state.theme);
      return;
    }

    const preset = THEMES[name] || THEMES['github-light'];
    state.theme = completeTheme({ name: name, isDark: preset.isDark, colors: preset.colors });
    applyTheme();
    renderThemeEditor();
    saveThemeToStorage();
    rememberThemeSlot(state.theme);
  }

  function saveCurrentTheme() {
    const theme = state.theme;
    // 配色编辑器不在 DOM 里时不要读它：readColorEditor 对缺失容器返回空对象 {}，
    // 直接赋值会把整份调色板清空（随后这个空配色还会被记进主题槽）。
    if (document.getElementById('color-editor')) theme.colors = readColorEditor('color-editor');
    // v1.1.28：主题抽屉里的「深色界面」复选框已换成「☀️ 浅色 / 🌙 深色」二选一（主题槽），
    // 明暗不再由编辑器决定 —— 这里保持 theme.isDark 原样（勾选框若还在，也不读它）。
    const customCssEl = document.getElementById('custom-css');
    theme.customCSS = customCssEl ? customCssEl.value : '';

    // #theme-preset 可能还没渲染出来（启动早期 / 控件被搬走），所有赋值都判空
    const presetSelect = document.getElementById('theme-preset');
    const userThemeIndex = state.userThemes.findIndex(function (t) { return t.name === theme.name; });
    if (userThemeIndex >= 0) {
      const userTheme = state.userThemes[userThemeIndex];
      userTheme.colors = theme.colors;
      userTheme.isDark = theme.isDark;
      userTheme.customCSS = theme.customCSS;
      saveUserThemes();
      renderThemePresets();
      if (presetSelect) presetSelect.value = theme.name;
    } else {
      theme.name = 'custom';
      if (presetSelect) presetSelect.value = 'custom';
    }
    applyTheme();
    saveThemeToStorage();
    // 编辑过的配色也要留在这个槽里，否则一键切走再切回来会丢掉刚调的颜色
    rememberThemeSlot(theme);
  }

  // ---------- 主题编辑器 ----------
  function renderColorEditor(defs, colors, container) {
    container.innerHTML = defs.map(function (def) {
      if (def[0] === '__sep__') {
        return '<div class="color-section">' + escapeHtml(def[1]) + '</div>';
      }
      const key = def[0];
      const value = colors[key] || '';
      return '' +
        '<div class="color-row">' +
          '<span class="color-name" title="' + escapeHtml(key) + '">' + escapeHtml(def[1]) + '</span>' +
          '<input type="color" name="md-color-' + escapeHtml(key) + '" aria-label="' + escapeHtml(def[1]) + ' 颜色" data-color-key="' + escapeHtml(key) + '" value="' + escapeHtml(toHex(value)) + '">' +
          '<input type="text" name="md-text-' + escapeHtml(key) + '" aria-label="' + escapeHtml(def[1]) + ' 色值" data-text-key="' + escapeHtml(key) + '" value="' + escapeHtml(value) + '" spellcheck="false" autocomplete="off">' +
        '</div>';
    }).join('');
  }

  function renderThemeEditor() {
    const theme = state.theme;
    // 回填 #theme-preset 要容错：当前主题可能是一个还没重新渲染进下拉框的用户主题，
    // 直接 select.value = xxx 不会抛错，但会静默变成「空选」—— 匹配不上时退到「自定义」。
    const presetSelect = document.getElementById('theme-preset');
    if (presetSelect) {
      presetSelect.value = theme.name;
      if (presetSelect.value !== theme.name) {
        const hasCustom = Array.prototype.some.call(presetSelect.options || [], function (opt) {
          return opt.value === 'custom';
        });
        if (hasCustom) presetSelect.value = 'custom';
      }
    }
    const customCssEl = document.getElementById('custom-css');
    if (customCssEl) customCssEl.value = theme.customCSS || '';
    const colorEditor = document.getElementById('color-editor');
    if (colorEditor) renderColorEditor(COLOR_DEFS, theme.colors, colorEditor);
    // v1.1.28：#theme-dark-toggle 已移除（明暗改由主题槽决定），
    // 抽屉顶部「☀️ 浅色 / 🌙 深色」二选一与槽名提示在这里刷新。
    renderAppearanceSwitch();
  }

  function renderPdfThemeEditor() {
    const container = document.getElementById('pdf-color-editor');
    if (container) renderColorEditor(PDF_COLOR_DEFS, state.pdfColors, container);
    renderPdfLayoutEditor();
  }

  // 版式编辑器：按 PDF_LAYOUT_DEFS 生成数字框 / 下拉框 / 复选框（与颜色编辑器同一套声明式风格）
  function renderPdfLayoutEditor() {
    const container = document.getElementById('pdf-layout-editor');
    if (!container) return;
    container.innerHTML = PDF_LAYOUT_DEFS.map(function (def) {
      const key = def[0];
      const label = def[1];
      const kind = def[2];
      const value = state.pdfLayout[key];
      const labelHtml = '<span class="layout-name" title="' + escapeHtml(key) + '">' + escapeHtml(label) + '</span>';
      if (kind === 'bool') {
        // 整行用 <label> 包住：点文字也能勾选，与「阅读设置」里的开关手感一致
        const checked = value ? ' checked' : '';
        return '<label class="layout-row layout-row-check">' + labelHtml +
          '<input type="checkbox" data-layout-key="' + escapeHtml(key) + '" aria-label="' + escapeHtml(label) + '"' +
          checked + '></label>';
      }
      if (kind === 'enum') {
        const options = def[3].map(function (o) {
          return '<option value="' + escapeHtml(o[0]) + '"' + (o[0] === value ? ' selected' : '') + '>' +
            escapeHtml(o[1]) + '</option>';
        }).join('');
        return '<div class="layout-row">' + labelHtml +
          '<select name="md-layout-' + escapeHtml(key) + '" data-layout-key="' + escapeHtml(key) + '" aria-label="' + escapeHtml(label) + '">' +
          options + '</select></div>';
      }
      return '<div class="layout-row">' + labelHtml +
        '<input type="number" name="md-layout-' + escapeHtml(key) + '" data-layout-key="' + escapeHtml(key) + '" aria-label="' + escapeHtml(label) + '"' +
        ' min="' + def[3] + '" max="' + def[4] + '" step="' + def[5] + '" value="' + escapeHtml(String(value)) + '">' +
        '</div>';
    }).join('');
  }

  // 读回版式编辑器 → 校验夹取 → 回显（UI 不能显示一个并未生效的值）→ 保存 → 刷新预览
  function applyPdfLayoutEditor() {
    const container = document.getElementById('pdf-layout-editor');
    if (!container) return;
    const raw = {};
    container.querySelectorAll('[data-layout-key]').forEach(function (input) {
      const key = input.getAttribute('data-layout-key');
      // 复选框要读 checked，不能读 value（复选框的 value 恒为 'on'）
      raw[key] = input.type === 'checkbox' ? input.checked : input.value;
    });
    state.pdfLayout = normalizePdfLayout(Object.assign({}, state.pdfLayout, raw));
    container.querySelectorAll('[data-layout-key]').forEach(function (input) {
      const key = input.getAttribute('data-layout-key');
      if (input.type === 'checkbox') {
        const want = !!state.pdfLayout[key];
        if (input.checked !== want) input.checked = want;
        return;
      }
      const shown = String(state.pdfLayout[key]);
      if (input.value !== shown) input.value = shown;
    });
    savePdfLayout();
    refreshPdfPreview();
  }

  // ---------- 导出 PDF 预览（两套，共用 buildPdfDocumentHtml） ----------
  // 1) 即时样式预览：主题抽屉里随改随见、离线可用。按真实 px 满宽渲染，
  //    不做纸张/分页模拟——抽屉内容区只有约 384px，缩放会让字号失去参考意义，
  //    页边距与真实分页交给 2)。
  // 2) 真实 PDF 预览：调 serve.py + prince 生成真 PDF，用 iframe 内嵌，含真实分页与页边距。
  // 两套都用 buildPdfDocumentHtml()，所以「预览看到的样式」与「导出的样式」同源，不会走偏。
  const PDF_PREVIEW_SAMPLE = [
    '<h1>示例文档</h1>',
    '<p>这一段用来观察正文<strong>字号</strong>、<strong>行高</strong>与<strong>字体</strong>的实际效果：' +
      '包含<a href="#">链接</a>、行内代码 <code>inline_code()</code>，以及中文标点，。、；：（）「」。</p>',
    '<h2>二级标题</h2>',
    '<h3>三级标题</h3>',
    '<blockquote><p>引用块：观察次要文字颜色与左侧边框。</p></blockquote>',
    '<ul><li>无序列表第一项</li><li>第二项，含 <code>code</code></li></ul>',
    '<ol><li>有序列表第一项</li><li>第二项</li></ol>',
    '<h3>表格</h3>',
    '<table><thead><tr><th>列 A</th><th>列 B</th></tr></thead>' +
      '<tbody><tr><td>单元格</td><td>123</td></tr><tr><td>第二行</td><td>456</td></tr></tbody></table>',
    '<h3>代码块</h3>',
    '<pre><code class="hljs language-bash"><span class="hljs-comment"># 注释颜色</span>\n' +
      '<span class="hljs-built_in">echo</span> <span class="hljs-string">"字符串"</span>\n' +
      '<span class="hljs-keyword">if</span> [ -f <span class="hljs-string">"/etc/hosts"</span> ]; <span class="hljs-keyword">then</span>\n' +
      '  <span class="hljs-built_in">echo</span> ok\n' +
      '<span class="hljs-keyword">fi</span></code></pre>',
    '<hr>',
    '<p>—— 示例结束（打开一篇文档后，这里显示的是该文档的正文）</p>'
  ].join('\n');

  // 预览用的正文 HTML：有打开文档就用文档（图片先内联，与导出一致），否则用内置示例。
  // 结果缓存在 state.pdfPreviewBody：改字号/配色只需要重建 CSS 包装，不必重跑图片内联。
  function buildPdfPreviewBody(callback) {
    if (state.pdfPreviewBody != null) {
      callback(state.pdfPreviewBody);
      return;
    }
    const container = document.getElementById('markdown-body');
    if (!container || !container.innerHTML.trim()) {
      state.pdfPreviewBody = PDF_PREVIEW_SAMPLE;
      callback(state.pdfPreviewBody);
      return;
    }
    inlineImagesForExport(container, function (bodyHtml) {
      state.pdfPreviewBody = bodyHtml;
      callback(bodyHtml);
    });
  }

  function refreshPdfPreview() {
    const frame = document.getElementById('pdf-preview-frame');
    if (!frame) return;
    // 面板没显示时不渲染（saved 工时省开销）
    const panel = document.getElementById('pdf-theme-panel');
    if (panel && panel.hidden) return;
    buildPdfPreviewBody(function (bodyHtml) {
      // 抽屉内的即时预览同样带上水印 logo，保证「预览 = 导出」外观一致
      loadPdfLogo(function (logoDataUrl) {
        frame.srcdoc = buildPdfDocumentHtml(bodyHtml, 'PDF 预览', state.pdfLayout, state.pdfColors, logoDataUrl);
      });
    });
  }
  const refreshPdfPreviewDebounced = debounce(refreshPdfPreview, 200);

  // ---------- 真实 PDF 预览（弹层 + iframe 内嵌 prince 结果） ----------
  let pdfPreviewObjectUrl = null;

  // 打开弹层并立刻生成一次（按钮点不动的那次事故就是漏了这个函数：
  // bindEvents 里把未定义的标识符当回调传给 addEventListener 会抛 ReferenceError，
  // 后续所有按钮的绑定都会中断——node --check 查不出这种错）
  function openPdfPreviewModal() {
    const modal = document.getElementById('pdf-preview-modal');
    if (modal) modal.hidden = false;
    generatePdfPreview();
    // v1.1.43 层栈：Esc 只交给栈顶，所以这里必须入栈（不然它下面那层会被 Esc 关掉）
    pushLayer('pdf-preview', closePdfPreviewModal);
  }

  function closePdfPreviewModal() {
    const modal = document.getElementById('pdf-preview-modal');
    if (modal) modal.hidden = true;
    const frame = document.getElementById('pdf-preview-frame-lg');
    if (frame) frame.removeAttribute('src');
    // blob URL 必须显式回收，否则反复预览会一直占着内存
    if (pdfPreviewObjectUrl) {
      URL.revokeObjectURL(pdfPreviewObjectUrl);
      pdfPreviewObjectUrl = null;
    }
    popLayer('pdf-preview');
  }

  // === IMAGE_LIGHTBOX_BEGIN ===
  // 图片放大预览：在当前页面弹层里查看，不再 window.open 新标签页。
  // 为什么必须改成页面内：浏览器只禁止「顶层导航」到 file:// 本地文件，不禁止页面内 <img> 加载本地图片，
  // 所以 file:// 模式下新标签页打不开图片，页面内反而能正常预览。
  // 缩放状态（v1.1.27）：zoom 是相对「适应窗口」的倍率 —— 1 = CSS 的 max-width/max-height
  // 算出的那一版尺寸。标签上显示的是**相对原图**的比例（fitScale × zoom），
  // 所以「100%」才等于「一个图片像素占一个屏幕像素」（典型的图片查看器口径）。
  let imageLightboxZoom = 1;
  let imageLightboxPanX = 0;
  let imageLightboxPanY = 0;
  let imageLightboxDrag = null;
  const IMAGE_LIGHTBOX_ZOOM_MIN = 0.1;
  const IMAGE_LIGHTBOX_ZOOM_MAX = 20;

  function openImageLightbox(src) {
    if (!src) return;
    const box = document.getElementById('image-lightbox');
    const img = document.getElementById('image-lightbox-img');
    if (!box || !img) return;
    resetImageLightboxZoom(); // 每张图都从「适应窗口」看起，避免沿用上一张的倍率与位移
    img.setAttribute('src', src);
    box.hidden = false;
    document.body.classList.add('lightbox-open');
    // naturalWidth 要等图加载完才有值；缓存命中时 complete 已为真，直接刷新即可
    if (img.complete && img.naturalWidth) refreshImageLightboxZoomLabel();
    else img.addEventListener('load', refreshImageLightboxZoomLabel, { once: true });
    // v1.1.43 层栈：入栈后 Esc 只会关这一层（关闭仍走 closeImageLightbox，三条路径同一出口）
    pushLayer('image-lightbox', closeImageLightbox);
  }

  // 幂等：Esc、点遮罩、点 ✕ 三条路径都可能调用它，重复调用必须无副作用
  function closeImageLightbox() {
    const box = document.getElementById('image-lightbox');
    if (!box || box.hidden) return;
    box.hidden = true;
    const img = document.getElementById('image-lightbox-img');
    // 断开引用，避免关层后仍把大图挂在 DOM 上
    if (img) img.removeAttribute('src');
    // 缩放的 transform / 光标形态是「每张图独立」的临时状态，关层必须复位
    if (img) {
      img.style.transform = '';
      img.classList.remove('is-zoomed', 'is-dragging');
    }
    imageLightboxDrag = null;
    resetImageLightboxZoom();
    document.body.classList.remove('lightbox-open');
    popLayer('image-lightbox');
  }

  // 「适应态显示宽度 / 原图宽度」。rect 已含 transform 的缩放，先除掉 zoom 还原到适应态
  function imageLightboxFitScale(img) {
    if (!img || !img.naturalWidth) return 0;
    const w = img.getBoundingClientRect().width;
    if (!w) return 0;
    return (w / imageLightboxZoom) / img.naturalWidth;
  }

  // 位移/缩放与百分比标签的唯一刷新点
  function refreshImageLightboxZoomLabel() {
    const img = document.getElementById('image-lightbox-img');
    if (img) {
      img.style.transform = (imageLightboxZoom === 1 && !imageLightboxPanX && !imageLightboxPanY)
        ? ''
        : 'translate(' + imageLightboxPanX + 'px, ' + imageLightboxPanY + 'px) scale(' + imageLightboxZoom + ')';
      img.classList.toggle('is-zoomed', imageLightboxZoom > 1.0001);
    }
    const label = document.getElementById('image-lightbox-zoom-label');
    if (label) {
      const fit = imageLightboxFitScale(img);
      label.textContent = (fit > 0 ? Math.round(fit * imageLightboxZoom * 100) : 100) + '%';
    }
  }

  // cx / cy = 缩放锚点（相对遮罩中心的屏幕像素偏移）。滚轮传光标位置，按钮传 0（居中缩放）
  function setImageLightboxZoom(next, cx, cy) {
    const clamped = Math.min(IMAGE_LIGHTBOX_ZOOM_MAX, Math.max(IMAGE_LIGHTBOX_ZOOM_MIN, next));
    if (Math.abs(clamped - imageLightboxZoom) < 0.0001) return;
    if (clamped <= 1.0001) {
      // 回到适应或更小：强制居中，否则缩到 10% 时图片会停在奇怪的位置
      imageLightboxPanX = 0;
      imageLightboxPanY = 0;
    } else if (typeof cx === 'number' && typeof cy === 'number') {
      // 让光标下的那个点在缩放前后停在同一处：屏幕位置 c = pan + zoom × d
      const ratio = clamped / imageLightboxZoom;
      imageLightboxPanX = cx - (cx - imageLightboxPanX) * ratio;
      imageLightboxPanY = cy - (cy - imageLightboxPanY) * ratio;
    }
    imageLightboxZoom = clamped;
    refreshImageLightboxZoomLabel();
  }

  function zoomImageLightboxBy(factor, cx, cy) {
    setImageLightboxZoom(imageLightboxZoom * factor, cx, cy);
  }

  function resetImageLightboxZoom() {
    imageLightboxZoom = 1;
    imageLightboxPanX = 0;
    imageLightboxPanY = 0;
    refreshImageLightboxZoomLabel();
  }

  // 1:1 —— 一个图片像素占一个屏幕像素（小图在适应态本就可能 ≥100%，大图则会远小于 100%）
  function showImageLightboxActualSize() {
    const img = document.getElementById('image-lightbox-img');
    const fit = imageLightboxFitScale(img);
    if (!fit) return;
    imageLightboxPanX = 0;
    imageLightboxPanY = 0;
    setImageLightboxZoom(1 / fit, 0, 0);
  }

  function beginImageLightboxDrag(event) {
    const box = document.getElementById('image-lightbox');
    if (!box || box.hidden || imageLightboxZoom <= 1.0001) return; // 适应态没有可拖的余量
    event.preventDefault();
    const img = document.getElementById('image-lightbox-img');
    if (img) img.classList.add('is-dragging');
    imageLightboxDrag = { x: event.clientX, y: event.clientY, panX: imageLightboxPanX, panY: imageLightboxPanY };
  }

  function moveImageLightboxDrag(event) {
    if (!imageLightboxDrag) return;
    imageLightboxPanX = imageLightboxDrag.panX + (event.clientX - imageLightboxDrag.x);
    imageLightboxPanY = imageLightboxDrag.panY + (event.clientY - imageLightboxDrag.y);
    refreshImageLightboxZoomLabel();
  }

  function endImageLightboxDrag() {
    if (!imageLightboxDrag) return;
    imageLightboxDrag = null;
    const img = document.getElementById('image-lightbox-img');
    if (img) img.classList.remove('is-dragging');
  }
  // === IMAGE_LIGHTBOX_END ===

  function generatePdfPreview() {
    if (window.location.protocol === 'file:') {
      toast('PDF 预览需要本地服务器支持，请使用 python serve.py 启动后访问 http://localhost:8000');
      return;
    }
    const container = document.getElementById('markdown-body');
    if (!container || !container.innerHTML.trim()) {
      toast('当前没有可预览的内容');
      return;
    }
    const status = document.getElementById('pdf-preview-status');
    const frame = document.getElementById('pdf-preview-frame-lg');
    buildPdfPreviewBody(function (bodyHtml) {
      loadPdfLogo(function (logoDataUrl) {
      const html = buildPdfDocumentHtml(bodyHtml, 'PDF 预览', state.pdfLayout, state.pdfColors, logoDataUrl);
      if (status) status.textContent = '正在生成…（浏览器渲染通常需要 1–3 秒）';
      fetch('/api/export-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
        body: html
      }).then(function (resp) {
        if (!resp.ok) {
          return resp.json().then(function (data) {
            throw new Error(data.error || 'PDF 生成失败');
          }).catch(function (e) {
            if (e.message) throw e;
            throw new Error('PDF 生成失败 (HTTP ' + resp.status + ')');
          });
        }
        return resp.blob();
      }).then(function (blob) {
        if (pdfPreviewObjectUrl) URL.revokeObjectURL(pdfPreviewObjectUrl);
        pdfPreviewObjectUrl = URL.createObjectURL(blob);
        if (frame) frame.src = pdfPreviewObjectUrl;
        if (status) status.textContent = '预览已生成（下方即为真实 PDF，含真实分页与页边距）';
      }).catch(function (err) {
        console.error('[Markdown Viewer] PDF 预览失败', err);
        if (status) status.textContent = '生成失败：' + err.message;
        toast('PDF 预览失败：' + err.message);
      });
      });
    });
  }

  function readColorEditor(containerId) {
    const colors = {};
    const container = document.getElementById(containerId);
    if (!container) return colors;
    container.querySelectorAll('[data-color-key]').forEach(function (input) {
      const key = input.getAttribute('data-color-key');
      const textInput = container.querySelector('[data-text-key="' + key + '"]');
      colors[key] = textInput ? textInput.value.trim() : input.value;
    });
    return colors;
  }

  function setThemeMode(mode) {
    state.themeMode = mode === 'pdf' ? 'pdf' : 'code';
    try {
      localStorage.setItem('markdown-viewer-theme-mode', state.themeMode);
    } catch (e) {
      // ignore
    }
    // v1.1.29 起不再有「代码块配色 / 导出PDF配色」两个 tab：两块各是一个折叠区、同时存在于
    // DOM 里，`hidden` 切换会把展开的折叠区变成空白。所以这里只在 tab 按钮确实存在时才切
    // `hidden`（现在没有），否则只记住模式 —— 避免将来有人调用一次把面板永久藏起来。
    const codeBtn = document.getElementById('theme-mode-code');
    const pdfBtn = document.getElementById('theme-mode-pdf');
    const tabsExist = !!(codeBtn || pdfBtn);
    if (tabsExist) {
      const codePanel = document.getElementById('code-theme-panel');
      const pdfPanel = document.getElementById('pdf-theme-panel');
      if (codePanel) codePanel.hidden = state.themeMode !== 'code';
      if (pdfPanel) pdfPanel.hidden = state.themeMode !== 'pdf';
      if (codeBtn) codeBtn.classList.toggle('active', state.themeMode === 'code');
      if (pdfBtn) pdfBtn.classList.toggle('active', state.themeMode === 'pdf');
    }
    // 切到 PDF 面板时渲染一次样式预览（面板隐藏时 refreshPdfPreview 会直接跳过）
    if (state.themeMode === 'pdf') refreshPdfPreview();
  }

  function toHex(value) {
    if (/^#[0-9a-fA-F]{6}$/.test(value)) return value;
    // 简单转换为灰色，避免 color input 报错
    return '#cccccc';
  }

  // v1.1.29：「🎨 主题」抽屉已并入「⚙ 设置」抽屉（主题配色是设置里的第一个折叠区）。
  // openDrawer / closeDrawer 保留为别名 —— 顶栏按钮、快捷键、旧调用点都还在用这两个名字，
  // 只保留一个抽屉后它们全部指向同一处，行为天然一致；不要直接删掉这两个名字，
  // 否则任何一处漏改的调用都会抛 TypeError（在 addEventListener 回调里抛错会中断后续绑定）。
  function openDrawer() {
    openSettingsDrawer();
  }

  function closeDrawer() {
    closeSettingsDrawer();
  }

  // ---------- 设置抽屉（标题栏齿轮按钮打开） ----------
  // 与主题抽屉并列的第二个右侧抽屉，共用 .theme-drawer 那套 class 与控制方式。
  // 用两个独立抽屉而不是往主题抽屉里塞：主题抽屉是「配色/版式」编辑器，
  // 设置是「行为开关」，混在一起会让那个已经很高的抽屉更长。
  function openSettingsDrawer() {
    const drawer = document.getElementById('settings-drawer');
    if (!drawer) return;
    renderSettingsEditor();   // 打开前先回填，保证控件与 state 一致（不要只靠初始化时调一次）
    // 设置抽屉里也放了「阅读类」控件与明暗入口（v1.1.28 的重整）：
    // 明暗二选一不管最终落在哪个抽屉，打开时都刷一次（逐个判空，控件不存在时无副作用）
    renderAppearanceSwitch();
    // v1.1.29：主题配色 / PDF 主题也在这个抽屉的折叠区里，所以主题与 PDF 编辑器同样要回填，
    // 否则折叠区展开后是上一次渲染留下的旧值（甚至是空壳）。
    renderThemeEditor();
    renderPdfThemeEditor();
    // PDF 面板不再有 tab 常显切换，只在它那一格展开时刷样式预览（收起时渲染纯属浪费）
    const pdfSection = document.querySelector('#settings-drawer .settings-group[data-settings-section="pdf"]');
    if (pdfSection && pdfSection.open) refreshPdfPreview();
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    // v1.1.43 层栈：抽屉也算一层。改动前它是「Esc 兜底」里最后一个被无条件关掉的东西
    // （连整页编辑开着都会被一起关）—— 现在只由栈序决定。
    pushLayer('settings-drawer', closeSettingsDrawer);
  }

  function closeSettingsDrawer() {
    const drawer = document.getElementById('settings-drawer');
    if (!drawer) return;
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    popLayer('settings-drawer');
  }

  // ---------- 设置抽屉的分组折叠状态（v1.1.29） ----------
  // 每个设置分组是一个 <details data-settings-section="…">：默认展开与否写在 HTML 的 open 属性里，
  // 用户手动展开 / 收起后把这 5 个布尔值整份写进 localStorage（只有 5 个键，整体覆盖比逐键 diff 简单可靠）。
  // 只存「当前展开态」而不是「收起的集合」：新加的设置组不在存档里 → 保持 HTML 的默认态，不会莫名折叠。
  var SETTINGS_SECTIONS_KEY = 'markdown-viewer-settings-sections';

  function settingsSectionNodes() {
    return Array.prototype.slice.call(
      document.querySelectorAll('#settings-drawer .settings-group[data-settings-section]')
    );
  }

  function saveSettingsSections() {
    var map = {};
    settingsSectionNodes().forEach(function (node) {
      var key = node.getAttribute('data-settings-section');
      if (key) map[key] = node.open === true;
    });
    try {
      localStorage.setItem(SETTINGS_SECTIONS_KEY, JSON.stringify(map));
    } catch (e) {
      // ignore（隐私模式 / 配额满：折叠状态丢一次不影响功能）
    }
  }

  function restoreSettingsSections() {
    var map = null;
    try {
      map = JSON.parse(localStorage.getItem(SETTINGS_SECTIONS_KEY) || 'null');
    } catch (e) {
      map = null;
    }
    if (!map || typeof map !== 'object') return;
    settingsSectionNodes().forEach(function (node) {
      var key = node.getAttribute('data-settings-section');
      if (key && Object.prototype.hasOwnProperty.call(map, key)) node.open = map[key] === true;
    });
  }

  // 两个抽屉同时打开会叠在一起（都向右滑入、遮罩重叠，视觉上分不清在关哪个），
  // 所以任一打开时先关掉另一个。
  function openSettingsDrawerExclusive() {
    closeDrawer();
    openSettingsDrawer();
  }
