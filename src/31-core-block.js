  // ---------- 围栏行解析（支持缩进与引用前缀） ----------
  // 源码里的围栏行不一定是顶格的 "```bash"：引用块内的围栏写作 "> ```bash"，
  // 列表 / 嵌套列表里还会再带缩进（例如 "     > ```bash"）。
  // 渲染器是把引用标记剥掉之后再解析围栏的，所以只认 "^\s*```" 会漏掉这些代码块，
  // 导致右键「更改类型 / 编辑」定位失败。这里统一做一次围栏行解析。
  //
  // 返回 { prefix, ticks, lang }：prefix 是反引号之前必须原样保留的内容（缩进 + 引用标记），
  // 改写语言时必须带上它，否则会把引用块内的围栏写出引用块、破坏文档结构；
  // 不是围栏行时返回 null。
  function matchFenceLine(line) {
    const text = String(line == null ? '' : line).replace(/\r$/, '');
    const m = text.match(/^([ \t]*(?:>[ \t]*)*)(`{3,})(.*)$/);
    if (!m) return null;
    return { prefix: m[1], ticks: m[2], lang: m[3] };
  }

  // === QUOTE_PREFIX_BEGIN ===
  // 引用行前缀解析：与代码块编辑框隐藏 ``` 同理，编辑引用块时要在编辑框里隐藏 "> "，
  // 保存时再原样加回，否则用户面对的一堆 "> " 会干扰改写，且容易把引用结构写坏。
  //
  // 关键点：只吃一个可选空格（[ \t]?），把 "> " 之后的缩进留给内容。
  // 若写成 ">[ \t]*"，">   缩进文本" 的缩进会被吞掉，加回前缀后内容就少了缩进。
  function matchQuotePrefix(line) {
    const text = String(line == null ? '' : line).replace(/\r$/, '');
    const m = text.match(/^([ \t]*>[ \t]?)/);
    return m ? m[1] : null;
  }

  // 去掉引用前缀；lines 不是引用行时原样返回（嵌套 "> > inner" 只剥一层，
  // 内层 ">" 作为内容保留 —— 与渲染器 replace(/^\s*>\s?/, '') 后递归解析的行为一致）
  function stripQuotePrefix(line, prefix) {
    const text = String(line == null ? '' : line);
    if (!prefix || text.indexOf(prefix) !== 0) return text;
    return text.slice(prefix.length);
  }
  // === QUOTE_PREFIX_END ===

  // 结束围栏：只有反引号、没有语言标记（与渲染器的 /^\s*```\s*$/ 判定一致）
  function isFenceClose(line) {
    const info = matchFenceLine(line);
    return !!info && info.lang.trim() === '';
  }

  // 去掉内容行与围栏行共有的前缀（缩进 / 引用标记），还原出代码块正文
  function stripFencePrefix(line, prefix) {
    const text = String(line == null ? '' : line).replace(/\r$/, '');
    if (!prefix) return text; // 顶格围栏：正文原样保留（与渲染器一致）
    if (text.slice(0, prefix.length) === prefix) return text.slice(prefix.length);
    // 内容行没写全前缀（如引用块里的懒续行）时，退化为剥掉行首缩进与引用标记
    return text.replace(/^[ \t]*(?:>[ \t]*)*/, '');
  }

  function normalizeBlockCode(text) {
    return String(text == null ? '' : text).replace(/\r/g, '').replace(/\n$/, '').trim();
  }

  // 围栏是否位于引用块内（前缀里含 '>'）
  function isQuoteFencePrefix(prefix) {
    return String(prefix || '').indexOf('>') !== -1;
  }

  // 从 start 之后找本块的结束围栏；找不到返回 -1。
  // 引用块内的围栏不能跨出引用块去找结束标记：渲染器解析引用块时只看到引用块内部的行，
  // 引用块外的 "```" 并不属于这个代码块（否则会把块边界算错，进而改错位置）。
  function findFenceClose(allLines, start, prefix) {
    const inQuote = isQuoteFencePrefix(prefix);
    for (let j = start + 1; j < allLines.length; j++) {
      if (inQuote && !/^[ \t]*>[ \t]*/.test(allLines[j])) return -1;
      if (isFenceClose(allLines[j])) return j;
    }
    return -1;
  }

  // 读取 allLines[start] 处的围栏块正文；没有结束围栏时返回 null（不是完整代码块）
  function readFenceBlock(allLines, start) {
    const open = matchFenceLine(allLines[start]);
    if (!open) return null;
    const close = findFenceClose(allLines, start, open.prefix);
    if (close < 0) return null;
    const buf = [];
    for (let j = start + 1; j < close; j++) {
      buf.push(stripFencePrefix(allLines[j], open.prefix));
    }
    return { start: start, end: close, prefix: open.prefix, code: normalizeBlockCode(buf.join('\n')) };
  }

  // 兜底定位的校验：该行必须是围栏块，且正文与点击的代码块相符。
  // 空块必须显式判等——否则 code.includes('') 恒为真，任意围栏行（含结束围栏）都会通过，
  // 这正是「有时提示无法定位、有时又悄悄改到别处」的根因。
  function fenceBlockMatches(allLines, start, oldCode) {
    const block = readFenceBlock(allLines, start);
    if (!block) return false;
    const target = normalizeBlockCode(oldCode);
    if (!block.code || !target) return block.code === target;
    return block.code === target || block.code.includes(target) || target.includes(block.code);
  }

  function findCodeBlockForOldCode(oldCode) {
    const lines = state.currentText ? state.currentText.split('\n') : [];
    const normalizedOld = normalizeBlockCode(oldCode);
    for (let i = 0; i < lines.length; i++) {
      const block = readFenceBlock(lines, i);
      if (!block) continue;
      if (block.code === normalizedOld) {
        return { start: block.start, end: block.end };
      }
    }
    return null;
  }

  // 定位代码块围栏起始行号；找不到返回 -1
  function resolveCodeFenceLine(pre) {
    const fallbackLine = parseInt(pre.getAttribute('data-source-line'), 10);
    const allLines = state.currentText ? state.currentText.split('\n') : [];
    const code = pre.querySelector('code');
    const oldCode = code ? code.textContent.replace(/\n$/, '') : '';

    // 1) 渲染时写入的行号直接来自源码行号，最可信：只要该行是围栏行就采用。
    //    （data-source-line 对引用块内的围栏也是准确的，例如 "  > ```bash"）
    if (fallbackLine >= 0 && fallbackLine < allLines.length && matchFenceLine(allLines[fallbackLine])) {
      return fallbackLine;
    }

    // 2) 行号缺失或漂移时，用渲染出的代码内容反查围栏块
    const foundBlock = findCodeBlockForOldCode(oldCode);
    if (foundBlock) return foundBlock.start;

    // 3) 最后才用模糊定位，且必须通过「完整闭合 + 正文相符」校验；
    //    宁可报错，也不要把改动写到别的代码块、甚至结束围栏上
    const guessed = resolveSourceLine(pre, isNaN(fallbackLine) ? -1 : fallbackLine);
    if (guessed >= 0 && guessed < allLines.length && fenceBlockMatches(allLines, guessed, oldCode)) {
      return guessed;
    }
    return -1;
  }

  // 代码块类型清单（右键 -> 更改类型）：分组 + 一处定义，面板与自检共用。
  // 分组只是面板的排版依据；渲染器认的是语言标识本身（见 highlightCode / normalizeFenceLang）。
  //
  // 只列「规范名」，不列别名：normalizeFenceLang 已把别名全归一（py→python、js/node→javascript、
  // sh/shell/zsh/ksh→bash、yml→yaml、docker→dockerfile…），表里再摆一份 sh、yml、js
  // 只会让人多犹豫一次。想用别名的走底部「自定义」输入框。
  const CODE_LANG_GROUPS = [
    { title: '通用', items: ['text'] },
    { title: 'Shell / 脚本', items: ['bash'] },
    { title: '编程语言', items: ['python', 'javascript'] },
    { title: '数据 / 标记', items: ['json', 'yaml', 'xml'] },
    { title: '配置', items: ['ini', 'conf', 'nginx', 'apache', 'keepalived', 'dockerfile'] },
    { title: '查询', items: ['sql', 'promql'] }
  ];

  // 面板里按行排列的全部候选（去重、保持分组顺序）
  const CODE_LANG_SUGGESTIONS = (function () {
    const seen = {};
    const out = [];
    CODE_LANG_GROUPS.forEach(function (g) {
      g.items.forEach(function (l) {
        if (!seen[l]) { seen[l] = 1; out.push(l); }
      });
    });
    return out;
  })();

  // 代码块类型选择面板：打开即列出全部类型，单击一项立即生效。
  // 回调 onDone(lang)；取消回调 onDone(null)。lang 为空串表示「去掉语言标记」。
  //
  // 为什么不再用 datalist（v1.1.34 改）：datalist 的候选是**按输入框当前内容筛选**的，
  // 打开时输入框里填着当前语言标记 —— 一旦这个标记不在候选表里（手写的 ```mermaid、
  // ```golang、```Plain Text 之类），候选就被筛成空列表，用户必须先清空输入框才能
  // 重新看到选项。现在改成固定面板：候选恒定全量可见，输入框只用于「自定义类型」，
  // 且不参与任何筛选。
  function showCodeLangPicker(current, onDone) {
    const cur = String(current || '').trim();

    const mask = document.createElement('div');
    mask.className = 'code-lang-mask';

    const panel = document.createElement('div');
    panel.className = 'code-lang-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', '代码块类型');

    const header = document.createElement('div');
    header.className = 'code-lang-header';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'code-lang-title-wrap';
    const title = document.createElement('h2');
    title.className = 'code-lang-title';
    title.textContent = '代码块类型';
    const curLine = document.createElement('div');
    curLine.className = 'code-lang-current';
    // 空串要写成「无语言标记」，否则这一行看起来像没渲染出来
    curLine.textContent = '当前：' + (cur ? cur : '无语言标记');
    titleWrap.appendChild(title);
    titleWrap.appendChild(curLine);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'code-lang-close';
    closeBtn.setAttribute('aria-label', '关闭');
    closeBtn.textContent = '✕';
    header.appendChild(titleWrap);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'code-lang-body';

    const chips = [];   // 供方向键导航：按 DOM 顺序
    function makeChip(lang, label) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'code-lang-chip';
      b.setAttribute('data-lang', lang);
      b.textContent = label;
      b.addEventListener('click', function () { close(lang); });
      chips.push(b);
      return b;
    }

    // 「无语言标记」放在最前：它就是空串，等于删掉围栏行上的语言标识
    const noneRow = document.createElement('div');
    noneRow.className = 'code-lang-group';
    const noneTitle = document.createElement('div');
    noneTitle.className = 'code-lang-group-title';
    noneTitle.textContent = '移除';
    const noneGrid = document.createElement('div');
    noneGrid.className = 'code-lang-grid';
    noneGrid.appendChild(makeChip('', '无语言标记'));
    noneRow.appendChild(noneTitle);
    noneRow.appendChild(noneGrid);
    body.appendChild(noneRow);

    CODE_LANG_GROUPS.forEach(function (g) {
      const row = document.createElement('div');
      row.className = 'code-lang-group';
      const gt = document.createElement('div');
      gt.className = 'code-lang-group-title';
      gt.textContent = g.title;
      const grid = document.createElement('div');
      grid.className = 'code-lang-grid';
      g.items.forEach(function (l) { grid.appendChild(makeChip(l, l)); });
      row.appendChild(gt);
      row.appendChild(grid);
      body.appendChild(row);
    });

    const footer = document.createElement('div');
    footer.className = 'code-lang-footer';
    const customLabel = document.createElement('span');
    customLabel.className = 'code-lang-footer-label';
    customLabel.textContent = '自定义';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'code-lang-input';
    input.placeholder = '如 mermaid / golang（不筛选上面的列表）';
    input.setAttribute('aria-label', '自定义代码块类型');
    // 输入框**不预填当前类型**：预填会让「自定义」看起来像在筛选，也是老问题的起点。
    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'btn btn-primary code-lang-apply';
    applyBtn.textContent = '应用';
    footer.appendChild(customLabel);
    footer.appendChild(input);
    footer.appendChild(applyBtn);

    let done = false;
    function close(value) {
      if (done) return;
      done = true;
      popLayer('code-lang-picker');
      mask.remove();
      onDone(value);
    }

    function chipIndex(el) { return chips.indexOf(el); }
    function focusChip(i) {
      if (!chips.length) return;
      const n = chips.length;
      const idx = ((i % n) + n) % n;
      try {
        chips[idx].focus({ preventScroll: true });
      } catch (err) {
        chips[idx].focus();
      }
    }

    // 方向键在候选之间移动（行列都是 flex-wrap 后的视觉顺序，按 DOM 顺序走即可），
    // Home/End 到首尾，Enter/空格选中当前聚焦项 —— 键盘用户不必去点鼠标。
    function onPanelKey(e) {
      const active = document.activeElement;
      const idx = chipIndex(active);
      // Esc 不在这里处理：v1.1.43 起统一由 layerStack（唯一的 document 级监听）分发，
      // 面板内自己的处理器若也关一次，就会「一次 Esc 关两层 / 关两次」。
      if (idx < 0) return;  // 焦点不在候选上：交给输入框自己的按键处理
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); focusChip(idx + 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); focusChip(idx - 1); }
      else if (e.key === 'Home') { e.preventDefault(); focusChip(0); }
      else if (e.key === 'End') { e.preventDefault(); focusChip(chips.length - 1); }
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        close(chips[idx].getAttribute('data-lang') || '');
      }
    }

    function applyCustom() {
      close((input.value || '').trim());
    }

    closeBtn.addEventListener('click', function () { close(null); });
    mask.addEventListener('click', function (e) { if (e.target === mask) close(null); });
    panel.addEventListener('keydown', onPanelKey);
    applyBtn.addEventListener('click', applyCustom);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); applyCustom(); }
    });

    panel.appendChild(header);
    panel.appendChild(body);
    panel.appendChild(footer);
    mask.appendChild(panel);
    document.body.appendChild(mask);
    // v1.1.43 层栈：Esc 由栈顶分发（捕获阶段的临时监听已删除 —— 一次 Esc 只关这一层）
    pushLayer('code-lang-picker', function () { close(null); });

    // 标出「当前类型」+ 定初始焦点。
    // 先按字面找（围栏写 bash 就命中 bash 那枚），找不到再按归一化名字找 ——
    // 手写的 "Plain Text" / "js" 这类写法也要能落到对应项，否则面板看起来「没有一个是对的」。
    let startIdx = -1;
    for (let i = 0; i < chips.length; i++) {
      if (chips[i].getAttribute('data-lang') === cur) { startIdx = i; break; }
    }
    if (startIdx < 0 && cur) {
      const curNorm = normalizeFenceLang(cur);
      for (let i = 0; i < chips.length; i++) {
        const l = chips[i].getAttribute('data-lang');
        if (l && normalizeFenceLang(l) === curNorm) { startIdx = i; break; }
      }
      // 归一化也命中不了（mermaid / golang 这类不在表里的自定义类型）：不高亮任何一项，
      // 但把「自定义」输入框预填成当前值，用户想改的时候接着改即可。
      if (startIdx < 0) input.value = cur;
    }
    if (startIdx >= 0 && chips[startIdx]) {
      chips[startIdx].classList.add('is-current');
      chips[startIdx].setAttribute('aria-current', 'true');
    }
    const firstFocus = chips[startIdx >= 0 ? startIdx : 0];
    if (firstFocus) {
      try {
        firstFocus.focus({ preventScroll: true }); // 固定浮层，聚焦时不滚动页面
      } catch (e) {
        firstFocus.focus();
      }
    }
  }

  // 更改代码块类型（右键 -> 更改类型）：改写围栏行的语言标记
  function changeCodeBlockType(pre) {
    const lineIdx = resolveCodeFenceLine(pre);
    if (lineIdx < 0) {
      toast('无法定位到代码块');
      return;
    }
    const allLines = state.currentText ? state.currentText.split('\n') : [];
    const fence = allLines[lineIdx];
    const info = matchFenceLine(fence);
    if (!info) {
      toast('无法定位到代码块');
      return;
    }
    // prefix 含缩进与引用标记（如 "  > "），改写时必须原样保留
    const prefix = info.prefix;
    // 语言名可能含空格（如 ```Plain Text），读取完整语言串
    const current = (info.lang || '').trim();
    const eol = /\r$/.test(fence) ? '\r' : ''; // Windows 文件保留 CRLF 行尾

    showCodeLangPicker(current, function (newLang) {
      if (newLang == null) return; // 取消
      if (newLang === current) {
        toast('类型未变化');
        return;
      }
      const lines = state.currentText.split('\n');
      lines[lineIdx] = prefix + info.ticks + newLang + eol;
      applySourceChange(lines.join('\n'));
      toast(newLang ? '代码块类型已改为 ' + newLang : '已移除代码块语言标记');
    });
  }


  function startEditCodeBlock(pre) {
    // 与「更改类型」共用同一套定位逻辑（支持引用块内 / 列表内的围栏）
    const sourceLine = resolveCodeFenceLine(pre);
    if (sourceLine < 0) {
      toast('无法定位到代码块');
      return;
    }
    const code = pre.querySelector('code');
    const oldCode = code ? code.textContent.replace(/\n$/, '') : '';
    // 记录被编辑块的原始高度与实际字号，让编辑框与被编辑块大小一致
    const preHeight = pre.offsetHeight;
    const savedScroll = captureContentScroll();
    const codeElForFont = pre.querySelector('code');
    const codeFontSize = window.getComputedStyle(codeElForFont || pre).fontSize;

    const textarea = document.createElement('textarea');
    textarea.className = 'code-editor';
    textarea.name = 'code-editor';
    textarea.autocomplete = 'off';
    textarea.value = oldCode;
    textarea.style.width = '100%';
    textarea.style.fontFamily = 'monospace';
    // 字号跟随被编辑代码块的实际字号（用户可调代码块字号，这里同步）
    textarea.style.fontSize = codeFontSize;

    // 动态调整编辑框高度：与被编辑块同高，编辑内容增减时自动伸缩
    function autoResizeCodeEditor() {
      textarea.style.height = 'auto';
      textarea.style.height = Math.max(preHeight, textarea.scrollHeight) + 'px';
    }

    pre.replaceWith(textarea);
    textarea.addEventListener('input', autoResizeCodeEditor);
    autoResizeCodeEditor();
    focusEditorAtStart(textarea);
    restoreContentScroll(savedScroll);

    let finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      const newCode = textarea.value.replace(/\n$/, '');
        if (newCode === oldCode) {
            // 跨渲染保存/恢复滚动，避免「未修改也闪一下」
            const saved = captureContentScroll();
            renderMarkdown(state.currentText);
            restoreContentScroll(saved);
            return;
          }
      const lines = state.currentText.split('\n');
      const fenceInfo = matchFenceLine(lines[sourceLine]);
      if (!fenceInfo) {
        toast('未找到代码块开始标记');
        return;
      }
      const prefix = fenceInfo.prefix;
      // 结束围栏必须与该围栏同属一个引用块（引用块内的围栏写作 "  > ```"）
      const closeIndex = findFenceClose(lines, sourceLine, prefix);

      if (closeIndex > sourceLine) {
        // 新内容沿用原前缀（缩进 + 引用标记）写回；空行只保留去掉行尾空白的前缀，
        // 否则空行会把引用块截断，其后的代码行会掉出引用块
        const blankPrefix = prefix.replace(/[ \t]+$/, '');
        const newLines = newCode.split('\n').map(function (line) {
          if (line.trim() === '') return blankPrefix;
          return prefix + line;
        });
        lines.splice(sourceLine + 1, closeIndex - sourceLine - 1, ...newLines);
        applySourceChange(lines.join('\n'));
      } else {
        toast('未找到代码块结束标记');
      }
    }
    textarea.addEventListener('blur', finish);
    textarea.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        textarea.blur();
      }
    });
  }

  // 编辑代码/配置文件：编辑框内容就是整份文件（无围栏），保存时整文件替换
  function startEditCodeFile() {
    if (state.currentText == null) {
      toast('当前没有打开文件');
      return;
    }
    const pre = document.querySelector('#markdown-body pre[data-code-file]');
    const oldText = state.currentText.replace(/\r\n/g, '\n');
    const preHeight = pre ? pre.offsetHeight : 0;
    const savedScroll = captureContentScroll();
    const codeEl = pre ? pre.querySelector('code') : null;
    const codeFontSize = codeEl ? window.getComputedStyle(codeEl).fontSize : '';

    const textarea = document.createElement('textarea');
    textarea.className = 'code-editor';
    textarea.name = 'code-editor';
    textarea.autocomplete = 'off';
    textarea.spellcheck = false;
    textarea.value = oldText;
    textarea.style.width = '100%';
    textarea.style.fontFamily = 'monospace';
    if (codeFontSize) textarea.style.fontSize = codeFontSize;

    function autoResize() {
      textarea.style.height = 'auto';
      textarea.style.height = Math.max(preHeight, textarea.scrollHeight) + 'px';
    }

    if (pre) pre.replaceWith(textarea);
    textarea.addEventListener('input', autoResize);
    autoResize();
    focusEditorAtStart(textarea);
    restoreContentScroll(savedScroll);

    let finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      const newText = textarea.value.replace(/\r\n/g, '\n');
      if (newText === oldText) {
        // 跨渲染保存/恢复滚动，避免「未修改也闪一下」
        const saved = captureContentScroll();
        renderMarkdown(state.currentText);
        restoreContentScroll(saved);
        return;
      }
      applySourceChange(newText); // 整个文件内容替换
    }
    textarea.addEventListener('blur', finish);
    textarea.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        textarea.blur();
      }
    });
  }

  // ---------- 表格单元格就地编辑（v1.1.31） ----------
  // 右键表格 -> 编辑：**表格仍是表格**，每个单元格直接改内容，不再把整张表降级成源码 textarea。
  //
  // 定位口径直接复用渲染器写进 DOM 的属性（js/22-core-inline-html.js 的 th/td 都带
  // data-source-line + data-col）：某一格 = (sourceLine, col)，不需要重建映射。
  // 源码切成「段」时必须与渲染器的 cutRowSegments 逐字同口径，否则写回会改坏表格结构：
  //   · 开头的 `|` 与结尾的 `|` **都不占段**（`| a | b |` -> [' a ', ' b ']）；
  //   · `\|`（转义竖线）与行内代码里的 `|`（含定界反引号在内）都不是分隔符。
  // 本轮连续行 = 表头行 + 分隔行 + 表体行；**分隔行（第 2 行）原样保留，只改数据行**。

  // 把一行表格源码切成单元格段，返回 [{ start, end, text }]（start/end 为段在行内的下标区间）。
  // 渲染器与写回共用这一份实现 —— 两处各写一份迟早走偏。
  function cutRowSegments(line) {
    const n = line.length;
    let i = 0;
    while (i < n && (line[i] === ' ' || line[i] === '\t')) i++;
    let after = -1;                                   // 结尾 `|` 的下标（无则 -1）
    for (let k = n - 1; k >= i; k--) {
      const ch = line[k];
      if (ch === ' ' || ch === '\t') continue;
      if (ch === '|' && line[k - 1] !== '\\') after = k;
      break;
    }
    // 行内代码：成对反引号串的范围内一律不切分（GFM 里行内代码优先于竖线）
    const codeRanges = [];
    let j = i;
    while (j < n) {
      if (line[j] !== '`' || line[j - 1] === '\\') { j++; continue; }
      let run = 0;
      while (j + run < n && line[j + run] === '`') run++;
      let m = j + run;
      let close = -1;
      while (m < n) {
        if (line[m] === '`' && line[m - 1] !== '\\') {
          let run2 = 0;
          while (m + run2 < n && line[m + run2] === '`') run2++;
          if (run2 === run) { close = m; break; }
          m += run2;
          continue;
        }
        m++;
      }
      if (close < 0) { j += run; continue; }          // 未闭合：这些反引号按普通字符处理
      codeRanges.push({ s: j, e: close + run - 1 });
      j = close + run;
    }
    function inCodeAt(pos) {
      for (let c = 0; c < codeRanges.length; c++) {
        if (pos >= codeRanges[c].s && pos <= codeRanges[c].e) return true;
      }
      return false;
    }
    const segs = [];
    let segStart = i;
    const stop = after >= 0 ? after : n;
    // 行首那个 `|` 不占段：从它之后开始切，否则第一段会是空串
    if (i < n && line[i] === '|') { segStart = i + 1; i++; }
    for (let p = i; p <= stop; p++) {
      const isSplit = p === stop || (line[p] === '|' && line[p - 1] !== '\\' && !inCodeAt(p));
      if (!isSplit) continue;
      segs.push({ start: segStart, end: p, text: line.slice(segStart, p) });
      segStart = p + 1;
      if (p === stop) break;
    }
    // 结尾 `|` 之后 / 行尾多出的那一段是空段，丢弃（`| a | b |` 只应有 2 段）
    while (segs.length > 1 && segs[segs.length - 1].text === '') segs.pop();
    return segs;
  }

  // 与前一个切分函数同口径的「按段取值」：表格单元格渲染与写回都走它
  function cutRowCells(line) {
    return cutRowSegments(line).map(function (s) { return s.text; });
  }

  // 该行是否属于表格（与渲染器一致：非空且含 `|`）
  function isTableSourceLine(line) {
    return typeof line === 'string' && line.trim() !== '' && line.indexOf('|') >= 0;
  }

  // 表格在源码中的行范围 { start（表头）, sep（分隔行）, end（末行数据行）}。
  // 判据与渲染器完全相同（表头行的下一行是「含 - 的分隔行」），因此只会命中渲染器真正当成表格的那几行。
  function findTableLineRange(lines, headerLine) {
    if (!lines || !lines.length) return null;
    if (headerLine < 0 || headerLine >= lines.length) return null;
    const sepLine = lines[headerLine + 1];
    if (!isTableSourceLine(lines[headerLine]) || !isTableSourceLine(sepLine)) return null;
    if (!/^\s*\|?[\s:\-|]+\|?\s*$/.test(sepLine) || sepLine.indexOf('-') < 0) return null;
    let end = headerLine + 2;
    while (end < lines.length && isTableSourceLine(lines[end])) end++;
    return { start: headerLine, sep: headerLine + 1, end: end - 1 };
  }

  // 单元格段两侧的空格：写回时原样保留，只替换中间的内容
  function splitCellPad(text) {
    const m = /^([ \t]*)([\s\S]*?)([ \t]*)$/.exec(String(text));
    if (!m) return { lead: '', value: String(text), tail: '' };
    return { lead: m[1], value: m[2], tail: m[3] };
  }

  // ---------- 表格结构增删（v1.1.36） ----------
  // 加行 / 删行 / 加列 / 删列。一行源码的「结构」就是 cutRowSegments 切出的段序列，
  // 所以这里一律按段重建，不新写第二套切分口径：
  //   · 加列要同时改表头行、分隔行（对齐标记 `:---` / `---:` / `:---:`）与**所有**数据行 ——
  //     渲染器的判据是「表头行与分隔行列数必须相等」，只改一边表格就散了；
  //   · 删列同理；行首缩进、行尾空白、段两侧空格、`\|` 转义与行内代码逐字节保留；
  //   · 加列时行尾补一个 `|`：`a | b` 这种省略行尾竖线的写法里，空的新列没有位置可放。
  // 返回 { lines, headerLine, focus:{line,col} } 或 { error }（拒绝时的原因直接给用户看）。
  function applyTableStructOp(lines, range, kind, idx) {
    if (!lines || !range) return { error: '无法定位表格源码' };
    const out = lines.slice();
    const headerLine = range.start;
    const sepLine = range.sep;
    const lastLine = range.end;
    const bodyCount = lastLine - sepLine;            // 数据行数（不含表头/分隔行）
    const headSegs = cutRowSegments(out[headerLine]);
    const cols = headSegs.length;

    // 行首 `|` / 行尾 `|` 的有无（行首缩进与行尾空白原样保留）
    function rowPipes(line) {
      const n = line.length;
      let i = 0;
      while (i < n && (line[i] === ' ' || line[i] === '\t')) i++;
      let j = n - 1;
      while (j >= i && (line[j] === ' ' || line[j] === '\t')) j--;
      return {
        head: line.slice(0, i),
        tailWS: j + 1 < n ? line.slice(j + 1) : '',
        leadPipe: i < n && line[i] === '|',
        tailPipe: j >= i && line[j] === '|' && line[j - 1] !== '\\'
      };
    }

    // 用段文本数组重建一行；forceTail 为真时强制行尾带 `|`
    function rebuild(line, texts, forceTail) {
      const p = rowPipes(line);
      const tailPipe = forceTail || p.tailPipe;
      return p.head + (p.leadPipe ? '|' : '') + texts.join('|') + (tailPipe ? '|' : '') + p.tailWS;
    }

    // 逐行的段文本（补齐短行，脏行按 cols 对齐）
    function textsOf(line) {
      const texts = cutRowSegments(line).map(function (s) { return s.text; });
      // 空格子的段文本 = 三个空格（'| a |   | b |'）：与 formatTableRow 生成的空格完全同形，
      // 视觉上不会比相邻的格窄一截。
      while (texts.length < cols) texts.push('   ');
      return texts;
    }

    // 分隔行新增列的对齐标记：沿用相邻格的标记与两侧空格
    function sepTextFor(line, at) {
      const segs = cutRowSegments(line);
      const ref = segs[Math.max(0, Math.min(at - 1, segs.length - 1))];
      const pad = splitCellPad(ref ? ref.text : ' --- ');
      const mark = /^:?-{3,}:?$/.test(pad.value) ? pad.value : '---';
      return pad.lead + mark + (pad.tail || ' ');
    }

    if (kind === 'add-col') {
      let at = (typeof idx === 'number' && idx >= 0) ? idx : cols;
      if (at > cols) at = cols;
      for (let ln = headerLine; ln <= lastLine; ln++) {
        const texts = textsOf(out[ln]);
        texts.splice(at, 0, ln === sepLine ? sepTextFor(out[ln], at) : '   ');
        out[ln] = rebuild(out[ln], texts, true);
      }
      return { lines: out, headerLine: headerLine, focus: { line: headerLine, col: at } };
    }

    if (kind === 'del-col') {
      // 只剩一列时没有「列」可删：删完这一列，表格连分隔行的语义都没了
      if (cols <= 1) return { error: '表格至少要保留一列' };
      if (typeof idx !== 'number' || idx < 0 || idx >= cols) return { error: '要删除的列不存在' };
      for (let ln = headerLine; ln <= lastLine; ln++) {
        const texts = textsOf(out[ln]);
        texts.splice(idx, 1);
        out[ln] = rebuild(out[ln], texts, false);
      }
      return {
        lines: out,
        headerLine: headerLine,
        focus: { line: headerLine, col: Math.min(idx, cols - 2) }
      };
    }

    if (kind === 'add-row') {
      if (bodyCount <= 0) return { error: '无法定位表格的数据行' };
      let at = (typeof idx === 'number' && idx >= 0) ? idx : bodyCount - 1;
      if (at > bodyCount - 1) at = bodyCount - 1;
      const refLine = out[sepLine + 1 + at];
      const texts = [];
      for (let c = 0; c < cols; c++) texts.push('   ');
      const line = sepLine + 2 + at;                 // 插在该数据行之后
      out.splice(line, 0, rebuild(refLine, texts, true));
      return { lines: out, headerLine: headerLine, focus: { line: line, col: 0 } };
    }

    if (kind === 'del-row') {
      // 只剩一行数据行时不给删：Markdown 表格必须有数据行，删完就不是表格了
      if (bodyCount <= 1) return { error: '表格至少要保留一行数据行' };
      if (typeof idx !== 'number' || idx < 0 || idx >= bodyCount) return { error: '要删除的行不存在' };
      const line = sepLine + 1 + idx;
      out.splice(line, 1);
      return {
        lines: out,
        headerLine: headerLine,
        focus: { line: Math.min(line, sepLine + bodyCount - 1), col: 0 }
      };
    }

    return { error: '未知的表格操作：' + kind };
  }

  // 建立一次「单元格就地编辑」会话。
  // 保存口径：只替换改过的格的**内容**，行内其余字符（首尾 `|` 的有无、每段两侧空格、
  // `\|` 转义、行内代码）逐字节不变 —— 只改数据行，分隔行永不参与。
  // focusSpec（可选，{ line, col }）：结构增删后重新进入编辑态时把焦点落到指定格。
  function startEditTableCells(table, focusSpec) {
    if (!table || state.currentText == null) {
      toast('请先打开一个文档');
      return;
    }
    const lines = state.currentText.replace(/\r\n/g, '\n').split('\n');
    const headerCell = table.querySelector('th[data-source-line], td[data-source-line]');
    if (!headerCell) {
      startEditTableSource(table);   // 没有定位属性：退回整段源码编辑
      return;
    }
    const headerLine = parseInt(headerCell.getAttribute('data-source-line'), 10);
    const range = findTableLineRange(lines, headerLine);
    if (!range) {
      startEditTableSource(table);
      return;
    }

    const allCells = Array.prototype.slice.call(table.querySelectorAll('th[data-col], td[data-col]'));
    const list = [];           // [{ el, line, col, source, lead, tail, host }]
    let bail = !allCells.length;
    allCells.forEach(function (el) {
      if (bail) return;
      const line = parseInt(el.getAttribute('data-source-line'), 10);
      const col = parseInt(el.getAttribute('data-col'), 10);
      if (isNaN(line) || isNaN(col) || line < range.start || line > range.end || line === range.sep) {
        bail = true;           // DOM 与源码对不上：整体放弃，不做半套编辑
        return;
      }
      const isHead = !!el.parentNode && el.parentNode.parentNode === table;
      const segs = cutRowSegments(lines[line]);
      const seg = segs[col];
      if (col < 0 || !seg || (isHead && line !== range.start)) {
        bail = true;
        return;
      }
      const pad = splitCellPad(seg.text);
      // v1.1.36：空格子不再退回源码编辑 —— 加行/加列造出来的就是空格子，
      // 必须先能进去接着填；它没有文本节点时下面会补一个空 host。
      list.push({ el: el, line: line, col: col, source: pad.value, lead: pad.lead, tail: pad.tail });
    });
    if (bail || !list.length) {
      startEditTableSource(table);
      return;
    }
    const cols = Math.max(
      cutRowSegments(lines[range.start]).length,
      Math.max.apply(null, list.map(function (c) { return c.col; })) + 1
    );

    // ---- 进入编辑态：只换文本节点，**不** innerHTML = '' ----
    // 与 §6.20(b) 的 <li> 教训同型：格内 <strong>/<a>/<code> 的结构必须留着。
    // 做法：把格内既有元素全部临时隐藏、只留一个文本节点承载「源码形态」，
    // 保存时读可见文字，退出时整体重渲染还原（结构不丢，因为源码没被改坏）。
    const originals = new Map();   // el -> 源码形态原文
    // 只收**直属层级**的文本节点。曾经递归收集，会把 <strong>/<a>/<code> 内部的
    // 文本节点当 host —— 而那些元素紧接着就被 display:none 隐藏，于是 host 不可见、
    // cellValue 又跳过隐藏元素读出空串，判定成「改过了」，保存即把该格写成空值
    // （表现为「点编辑什么都不改，带行内标记的那一列被清空」）。
    function directTextNodes(el) {
      const out = [];
      for (let k = 0; k < el.childNodes.length; k++) {
        const ch = el.childNodes[k];
        if (ch.nodeType === 3) out.push(ch);   // v1.1.37 REVERSE_MARK
      }
      return out;
    }

    list.forEach(function (c) {
      const textNodes = directTextNodes(c.el);
      Array.prototype.slice.call(c.el.querySelectorAll('*')).forEach(function (inner) {
        if (String(inner.tagName).toUpperCase() !== 'BR') inner.style.display = 'none';
      });
      let host = textNodes[0];
      if (!host) {
        host = document.createTextNode('');
        c.el.insertBefore(host, c.el.firstChild);
      }
      textNodes.slice(1).forEach(function (node) { node.parentNode.removeChild(node); });
      host.nodeValue = c.source;
      c.host = host;
      originals.set(c.el, c.source);
      if (c.el.classList) c.el.classList.add('is-cell-editing');
      c.el.setAttribute('contenteditable', 'plaintext-only');
      c.el.setAttribute('spellcheck', 'false');
    });
    const editingCells = list.map(function (c) { return c.el; });
    const focusCell = (function () {
      if (!focusSpec) return list[0];
      for (let k = 0; k < list.length; k++) {
        if (list[k].line === focusSpec.line && list[k].col === focusSpec.col) return list[k];
      }
      return list[0];
    })();

    // ---- v1.1.36：结构增删控件（加行 / 删行、加列 / 删列）----
    // 符号与交互沿用 v1.1.33 的「插入表格」面板（buildInsertTableEditor）：＋ / －，
    // 危险动作用 is-danger、只剩一行/一列时置灰；行首列头各一个 ＋/－，底部再给整表加行/加列。
    // 每次结构变化只走**一次** applySourceChange（撤销栈只有 20 步，DOM 单改也会在重渲染后消失），
    // 随后重新进入本函数并把焦点落到新格子上。
    const rowCount = range.end - range.sep;          // 数据行数（不含表头 / 分隔行）
    const theadEl = table.tHead || table.querySelector('thead') || table;
    const tbodyEl = (table.tBodies && table.tBodies[0]) || table.querySelector('tbody');

    // 结构操作前先把「改了但还没保存」的格子同步进源码，否则这次改动会把它们一起冲掉
    function syncedLines() {
      const out = lines.slice();
      const byLine = new Map();
      list.forEach(function (c) {
        const now = cellValue(c);
        if (now === originals.get(c.el)) return;
        if (!byLine.has(c.line)) byLine.set(c.line, []);
        byLine.get(c.line).push({ c: c, value: now });
      });
      byLine.forEach(function (items, lineNo) {
        items.sort(function (a, b) { return b.c.col - a.c.col; });   // 从右往左写，左边位移不影响下标
        items.forEach(function (item) { writeCell(out, lineNo, item.c.col, item.value); });
      });
      return out;
    }

    function doStructOp(kind, index) {
      if (!session) return;
      const res = applyTableStructOp(syncedLines(), range, kind, index);
      if (res.error) { toast(res.error); return; }   // 拒绝：留在编辑态，原因直接告诉用户
      session = null;
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      applySourceChange(res.lines.join('\n'));
      const nextTable = document.querySelector('table[data-source-line="' + res.headerLine + '"]');
      if (nextTable) startEditTableCells(nextTable, res.focus);
      else toast('已更新表格结构');
    }

    function structBtn(label, tip, kind, index, isDanger, isDisabled) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'table-edit-tool' + (isDanger ? ' is-danger' : '');
      b.textContent = label;
      b.title = tip;
      if (isDisabled) b.disabled = true;
      // document 上的 pointerdown 是捕获阶段：不拦就等于「点了表格外面」，会立刻保存并退出编辑
      b.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
      });
      b.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        doStructOp(kind, index);
      });
      return b;
    }

    // 控件容器**必须是内层 span**：th/td 一旦 display:flex 就不再是 table-cell，
    // 会整体退出表格布局（表现为控件格里竖着堆成一列、整行散开）。
    function structOps(buttons) {
      const box = document.createElement('span');
      box.className = 'table-edit-ops';
      buttons.forEach(function (b) { box.appendChild(b); });
      return box;
    }

    (function injectStructControls() {
      const colbar = document.createElement('tr');
      colbar.className = 'table-edit-colbar';
      for (let c = 0; c < cols; c++) {
        const ops = document.createElement('th');
        ops.className = 'table-edit-colops';
        ops.appendChild(structOps([
          structBtn('＋', '在右侧插入一列', 'add-col', c + 1, false, false),
          structBtn('－', '删除这一列', 'del-col', c, true, cols <= 1)
        ]));
        colbar.appendChild(ops);
      }
      // 行尾 ＋/－ 落在表格**最右**一列，所以列头的角格也必须放最右，两边才对得上列
      const corner = document.createElement('th');
      corner.className = 'table-edit-corner';
      corner.textContent = '#';
      colbar.appendChild(corner);
      theadEl.insertBefore(colbar, theadEl.firstChild);

      const rows = Array.prototype.slice.call(tbodyEl ? tbodyEl.rows : []);
      rows.forEach(function (tr, idx) {
        const ops = document.createElement('td');
        ops.className = 'table-edit-rowops';
        ops.appendChild(structOps([
          structBtn('＋', '在下方插入一行', 'add-row', idx, false, false),
          structBtn('－', '删除这一行', 'del-row', idx, true, rowCount <= 1)
        ]));
        tr.appendChild(ops);
      });

      const addRow = document.createElement('tr');
      addRow.className = 'table-edit-addrow';
      const cell = document.createElement('td');
      cell.colSpan = cols + 1;
      cell.appendChild(structBtn('＋ 加行', '在表格末尾追加一行', 'add-row', rowCount - 1, false, false));
      cell.appendChild(structBtn('＋ 加列', '在表格末尾追加一列', 'add-col', cols, false, false));
      addRow.appendChild(cell);
      (tbodyEl || theadEl).appendChild(addRow);
    })();

    const prevScroll = captureContentScroll();
    try {
      const r = document.createRange();
      r.selectNodeContents(focusCell.el);
      r.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    } catch (e) { /* 选区不可用不影响编辑 */ }
    try { focusCell.el.focus({ preventScroll: true }); } catch (e2) { try { focusCell.el.focus(); } catch (e3) { /* 忽略 */ } }
    restoreContentScroll(prevScroll);
    if (!focusSpec) toast('表格进入单元格编辑：Ctrl+Enter 或点表格外保存，Esc 取消');

    // 单元格当前值：取 DOM 可见文字（用户可能删掉了 / 合并了文本节点）
    function cellValue(c) {
      let s = '';
      (function walk(node) {
        for (let k = 0; k < node.childNodes.length; k++) {
          const ch = node.childNodes[k];
          if (ch.nodeType === 3) s += ch.nodeValue || '';
          else if (ch.nodeType === 1) {
            const tag = String(ch.tagName || '').toUpperCase();
            if (tag === 'BR') { s += ' '; continue; }
            if (ch.style && ch.style.display === 'none') continue;
            walk(ch);
            if (tag === 'DIV' || tag === 'P') s += ' ';
          }
        }
      })(c.el);
      return s.replace(/\r/g, '').replace(/\n/g, ' ').replace(/[\t]+/g, ' ').trim();
    }

    function restoreRendered() {
      const saved = captureContentScroll();
      renderMarkdown(state.currentText);   // 源码未变 -> 重渲染即恢复原样
      restoreContentScroll(saved);
    }

    // 会话是否还在：finish 会把它置空，从而让后续的 pointerdown / keydown 全部变成空操作
    let session = true;

    function finish(save) {
      if (!session) return;
      session = null;
      // 表格面板的 Esc 已并入 layerStack（v1.1.43）：document 级只留 pointerdown，
      // keydown 仍保留（Ctrl+Enter 保存 / Tab 在格间移动），但它不再处理 Escape。
      popLayer('table-cells');
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);

      const changed = [];
      if (save) {
        list.forEach(function (c) {
          const now = cellValue(c);
          if (now !== originals.get(c.el)) changed.push({ c: c, value: now });
        });
      }
      if (!changed.length) {
        restoreRendered();     // 未改动 / Esc：源码零变化，撤销栈不增长
        return;
      }
      const out = lines.slice();
      const byLine = new Map();
      changed.forEach(function (item) {
        if (!byLine.has(item.c.line)) byLine.set(item.c.line, []);
        byLine.get(item.c.line).push(item);
      });
      byLine.forEach(function (items, lineNo) {
        // 同一行改多格：从后往前替换，前面各段的下标不受影响
        items.sort(function (a, b) { return b.c.col - a.c.col; });
        items.forEach(function (item) { writeCell(out, lineNo, item.c.col, item.value); });
        if (cutRowSegments(out[lineNo]).length !== cols) {
          console.warn('[Markdown Viewer] 表格行段数与表头不一致', lineNo, out[lineNo]);
        }
      });
      applySourceChange(out.join('\n'));   // 撤销栈 + 重渲染就地保滚动 + 写盘提示
    }

    // 写回一格：只替换该段的内容，段两侧空格原样保留
    function writeCell(out, lineNo, col, value) {
      const segs = cutRowSegments(out[lineNo]);
      const seg = segs[col];
      if (!seg) return;
      let val = String(value).replace(/\r/g, '').replace(/\n/g, ' ').trim();
      const pad = splitCellPad(seg.text);
      // 两侧原样沿用；原本两侧都没空格时补一个，避免 `|a|b|` 风格的表格被打成 `|ab|c|`
      const lead = pad.lead;
      const tail = pad.tail || (pad.lead ? '' : ' ');
      const newText = lead + val + tail;
      out[lineNo] = out[lineNo].slice(0, seg.start) + newText + out[lineNo].slice(seg.end);
    }

    function onDocPointerDown(e) {
      const t = e.target;
      // v1.1.36：表格内部（含 ＋ / － 结构按钮）一律不算「点了表格外」。
      // 本监听挂在 document 的捕获阶段，控件自己的 pointerdown 也拦了一道，这里再兜底。
      if (t && table.contains && table.contains(t)) return;
      for (let k = 0; k < editingCells.length; k++) {
        if (editingCells[k] === t || editingCells[k].contains(t)) return;
      }
      finish(true);            // 点表格外：保存
    }

    function onKeyDown(e) {
      if (!session) return;
      // Esc 不在这一层处理：v1.1.43 起由 layerStack 的唯一监听分发到栈顶。
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        finish(true);
        return;
      }
      if (e.key === 'Tab') {
        // Tab / Shift+Tab 在格间移动，避免焦点逃到菜单或抽屉
        e.preventDefault();
        const idx = editingCells.indexOf(document.activeElement);
        if (idx < 0) return;
        const next = editingCells[idx + (e.shiftKey ? -1 : 1)];
        if (!next) return;
        const r = document.createRange();
        r.selectNodeContents(next);
        r.collapse(false);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
        try { next.focus({ preventScroll: true }); } catch (err) { try { next.focus(); } catch (err2) { /* 忽略 */ } }
      }
    }

    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    pushLayer('table-cells', function () { finish(false); });
  }

  // 旧行为（编辑整张表的 Markdown 源码）。**仅作为降级路径**：空单元格、DOM 与源码结构对不上
  // （例如表格来自嵌套内容）时，宁可退回「整张表当源码编辑」，也不能让「编辑」点了没反应。
  function startEditTableSource(table) {
    // 表格源码从表头行（data-source-line）开始，到连续表格行结束
    const firstCell = table.querySelector('th, td');
    if (!firstCell) {
      toast('无法定位到表格源码');
      return;
    }
    const sourceLine = parseInt(firstCell.getAttribute('data-source-line'), 10);
    const allLines = state.currentText ? state.currentText.split('\n') : [];
    if (isNaN(sourceLine) || sourceLine < 0 || sourceLine >= allLines.length) {
      toast('无法定位到表格源码');
      return;
    }
    let endLine = sourceLine;
    // 与渲染逻辑一致：表头、分隔行、表体行都是"非空且含 |"的连续行
    while (endLine + 1 < allLines.length &&
           allLines[endLine + 1].trim() !== '' &&
           allLines[endLine + 1].includes('|')) {
      endLine++;
    }
    const oldRaw = allLines.slice(sourceLine, endLine + 1).join('\n').replace(/\r/g, '').replace(/\n$/, '');

    const savedScroll = captureContentScroll();
    const textarea = document.createElement('textarea');
    textarea.className = 'code-editor'; // 复用等宽编辑样式，并纳入失焦保存机制
    textarea.name = 'code-editor';
    textarea.autocomplete = 'off';
    textarea.value = oldRaw;
    textarea.style.width = '100%';
    textarea.style.fontFamily = 'monospace';
    textarea.style.fontSize = '13px';

    function autoResize() {
      textarea.style.height = 'auto';
      textarea.style.height = Math.max(80, textarea.scrollHeight) + 'px';
    }
    table.replaceWith(textarea);
    textarea.addEventListener('input', autoResize);
    autoResize();
    focusEditorAtStart(textarea);
    restoreContentScroll(savedScroll);

    let finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      const newValue = textarea.value.replace(/\n$/, '');
      if (newValue === oldRaw) {
        // 内容没变：只需把编辑框还原成渲染结果。
        // 这里同样要跨渲染保存/恢复滚动，否则「点开又原样收起」也会闪一下（见 applySourceChange 注释）。
        const saved = captureContentScroll();
        renderMarkdown(state.currentText);
        restoreContentScroll(saved);
        return;
      }
      const lines = state.currentText.split('\n');
      const newLines = newValue.split('\n');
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

  // ---------- 插入文本块 / 代码块 ----------
  // 方案一：右键正文空白处 → 在「当前处」插入；右键正文块 → 在该块上方 / 下方插入。
  // 插入位置用渲染时写入的 data-source-line（块首行）/ data-source-end（块末行）
  // 精确换算成源码行号，再走 applySourceChange 写回，因此磁盘写入与撤销行为与现有编辑完全一致。
  //
  // 编辑框从「一行」起步：textarea 高度由内容 scrollHeight 决定，
  // 输入到第二行时自动增高，删回一行时自动缩回（与「右键编辑」不同，这里没有既有内容可参照）。
  let activeInsertEditor = null; // { wrap, commit, cancel }：同一时刻只允许一个插入编辑框

  // 点击元素所在的顶层块（#markdown-body 的直接子元素）；不在正文块内时返回 null
  function getTopLevelBlock(el) {
    const body = document.getElementById('markdown-body');
    if (!body || !el || el === body || !body.contains(el)) return null;
    let cur = el;
    while (cur.parentNode && cur.parentNode !== body) cur = cur.parentNode;
    return cur.parentNode === body ? cur : null;
  }

  // 块末行兜底推算（正常情况下 data-source-end 已写入，这里只作为属性缺失时的保险）
  function computeBlockEndLine(lines, start, tagName) {
    let end = start;
    if (tagName === 'PRE') {
      const open = matchFenceLine(lines[start]);
      if (open) {
        const close = findFenceClose(lines, start, open.prefix);
        if (close > start) end = close;
      }
    } else if (tagName === 'BLOCKQUOTE') {
      while (end + 1 < lines.length && /^\s*>/.test(lines[end + 1])) end++;
    } else if (tagName === 'TABLE') {
      while (end + 1 < lines.length && lines[end + 1].trim() !== '' && lines[end + 1].includes('|')) end++;
    } else if (tagName === 'HR' || /^H[1-6]$/.test(tagName)) {
      end = start;
    } else {
      while (end + 1 < lines.length &&
             lines[end + 1].trim() !== '' &&
             !/^(#{1,6})\s/.test(lines[end + 1]) &&
             !/^\s*```/.test(lines[end + 1]) &&
             !/^\s*>\s?/.test(lines[end + 1]) &&
             !/^\s*([-*+]|\d+\.)\s+/.test(lines[end + 1])) {
        end++;
      }
    }
    return end;
  }

  // 顶层块在源码中的行范围 { start, end }（含首尾）；定位失败返回 null
  function getBlockRange(el) {
    if (!el) return null;
    const lines = state.currentText ? state.currentText.replace(/\r\n/g, '\n').split('\n') : [];
    if (!lines.length) return null;
    const start = parseInt(el.getAttribute('data-source-line'), 10);
    if (isNaN(start) || start < 0 || start >= lines.length) return null;
    let end = parseInt(el.getAttribute('data-source-end'), 10);
    if (isNaN(end) || end < start || end >= lines.length) {
      end = computeBlockEndLine(lines, start, el.tagName);
    }
    return { start: start, end: end };
  }

  // === FENCE_AT_LINE_BEGIN ===
  // 该行若落在某个围栏代码块的范围内（含起止围栏行本身），返回它的行范围 { start, end }，否则 null。
  // 为什么单列一个函数：围栏内部插入任何内容都会变成「代码的一部分」，
  // 插入的又是一个围栏代码块时，新围栏会被当成外层代码块的结束围栏，
  // 把原代码块从中间截断 → 必须靠它把插入点吸附到代码块的上下边界。
  // 配对方式与渲染器一致（从文件头顺序扫描：开围栏后遇到的第一个「裸围栏」即结束围栏），
  // 因此代码内容里字面出现的 ``` 不会被误判成新围栏；未闭合的围栏视为延续到文末。
  function fenceBlockAtLine(lines, line) {
    if (!lines || !lines.length) return null;
    if (line == null || !isFinite(line) || line < 0 || line >= lines.length) return null;
    for (let i = 0; i < lines.length; i++) {
      const open = matchFenceLine(lines[i]);
      if (!open) continue;
      const close = findFenceClose(lines, i, open.prefix);
      const end = close > i ? close : lines.length - 1;
      if (line >= i && line <= end) return { start: i, end: end };
      i = end; // 跳过整块，避免把代码内容里的 ``` 当成新围栏
    }
    return null;
  }
  // === FENCE_AT_LINE_END ===

  // 组装一个插入上下文：line = 新内容要写入的源码行下标；anchorEl/side 仅用于预览线定位
  function makeInsertContext(blockEl, side) {
    const lines = state.currentText ? state.currentText.replace(/\r\n/g, '\n').split('\n') : [];
    if (blockEl) {
      const range = getBlockRange(blockEl);
      if (!range) return null;
      return {
        line: side === 'above' ? range.start : range.end + 1,
        anchorEl: blockEl,
        side: side === 'above' ? 'above' : 'below',
        insideBlock: false   // 按块边界定位：插入点在块外，仍按旧规则补空行
      };
    }
    // 无锚点：追加到全文末尾（跳过结尾空行，避免插入后与文末空行之间多出空段）
    let at = lines.length;
    while (at > 0 && lines[at - 1].trim() === '') at--;
    const body = document.getElementById('markdown-body');
    return { line: at, anchorEl: body ? body.lastElementChild : null, side: 'below', insideBlock: false };
  }

  // === INSERT_ANCHOR_BEGIN ===
  // 插入锚点：把「右键落点」换算成真正要插入的源码行号 + 该不该按行画预览线。
  //
  // 用户需求（v1.1.21）：
  //   - **行级**：普通段落、列表项按「落点所在的那一行 / 那一项」插入，而不是整块上下；
  //   - **代码块与引用块（注释块）仍按整块**：插到内部会把内容变成代码 / 引用的一部分，
  //     插入围栏代码块更会把原代码块从中间截断，所以只在块外上下插入。
  //
  // 为什么列表项的「下方」取「子树末行 + 1」而不是 itemLine + 1：
  //   渲染器把嵌套内容放在 <li> 内部（22-core-inline-html.js 的 builtinParseList 写的是
  //   '<li …>' + inner + nestedHtml + '</li>'），且 li 的 data-source-end 覆盖整棵子树。
  //   若插到 itemLine + 1，新内容会夹在列表项与它的子项之间 —— 子项缩进还在，
  //   但中间多了一段非列表内容，结构就散了。取子树末行 + 1 = 插到该项整体之后、下一项之前。
  //   无子项时 range.end === range.start，于是行为与「行级」完全一致。
  //
  // 返回值：
  //   line        要插入的源码行号（插在该行之前）
  //   insideBlock 插入点是否落在块内部（决定要不要补空行，见 computeInsertPadding）
  //   useLineRect 预览线是否用「落点那一行」的矩形；false 时改用 anchorEl 的块边界
  //
  // 纯函数：只依赖入参，不碰 DOM，可在 Node 里直接断言。
  function resolveInsertAnchor(opts) {
    const o = opts || {};
    const lines = o.lines || [];
    const hostTag = o.hostTag || '';
    const hostRange = o.hostRange;
    const topRange = o.topRange;
    const clickLine = o.clickLine;
    const above = o.side === 'above';
    if (!lines.length || clickLine == null || !isFinite(clickLine)) return null;

    // 1) 围栏代码块优先：只要该行落在代码块内（含围栏行），一律吸附到代码块上下边界。
    //    放在最前面且独立于 DOM 判定，是因为它靠「从文件头顺序配对围栏」判断，
    //    对未闭合围栏也成立；DOM 那条路在代码块特别大时可能取不到精确行。
    const fence = fenceBlockAtLine(lines, clickLine);
    if (fence) {
      return { line: above ? fence.start : fence.end + 1, insideBlock: false, useLineRect: false };
    }

    const range = hostRange || topRange;
    if (!range) return null;

    // 2) 整块对待的宿主：引用块 / 标题 / 表格 / 分隔线。
    //    列表项单独列出（它也用 range 边界，但预览线仍用落点那一项的矩形）。
    const WHOLE_BLOCK_TAGS = {
      BLOCKQUOTE: 1, TABLE: 1, HR: 1,
      H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1
    };
    if (hostTag === 'LI') {
      // 列表项：上下都按该项（含子树）的边界，预览线用 li 自己的矩形
      //（li 的 bounding box 天然包含子项，所以「下方」正好画在子树底部）
      return { line: above ? range.start : range.end + 1, insideBlock: false, useLineRect: true };
    }
    if (WHOLE_BLOCK_TAGS[hostTag] || hostTag === 'PRE') {
      return { line: above ? range.start : range.end + 1, insideBlock: false, useLineRect: false };
    }

    // 3) 普通段落（以及其他未列出的行级宿主）：严格按落点那一行插入
    let at = above ? clickLine : clickLine + 1;
    // 夹到该块自身范围，避免偏移算偏时插进相邻块
    at = Math.max(range.start, Math.min(at, range.end + 1));
    return {
      line: at,
      // 插入点在块「内部」（不是块首行之上、也不是块末行之下）时不补空行，
      // 否则会把该段拆成三段（见 computeInsertPadding）
      insideBlock: at > range.start && at <= range.end,
      useLineRect: true
    };
  }
  // === INSERT_ANCHOR_END ===

  // === CLAMP_LINE_OFFSET_BEGIN ===
  // 把「块内行偏移」夹到该块自身的行范围内。
  // 为什么必须夹：段落里的 <br> 既可能是源码换行，也可能来自允许的内联标签 <br>；
  // 数 <br> 得到的光标偏移因此可能偏大。越界时退化成贴块边界（即旧的按块插入行为），
  // 绝不能让它落到相邻块上——那会把内容插进别的段落里。
  function clampLineOffset(offset, range) {
    if (!range || !isFinite(offset)) return 0;
    const max = Math.max(0, range.end - range.start);
    return Math.max(0, Math.min(Math.floor(offset), max));
  }
  // === CLAMP_LINE_OFFSET_END ===

  // === LINE_AT_POINT_BEGIN ===
  // 落点 → 该点所在「源码行」的宿主元素。返回 { host, node, offset } 或 null。
  // 向上找最近的带 data-source-line 的祖先，取到的是最精确的一层：
  // 引用块内的段落会命中内层 <p>（内置渲染器递归写的是绝对行号），
  // 而不是整个 <blockquote>，否则引用块里只有「整块上下」可选。
  function findLineHost(node, body) {
    let cur = node;
    while (cur && cur !== body) {
      if (cur.nodeType === 1 && cur.hasAttribute && cur.hasAttribute('data-source-line')) {
        return cur;
      }
      cur = cur.parentNode;
    }
    return null;
  }

  // 段落内部的行偏移：渲染器用 join('<br>') 拼多行段落，故「光标之前有几个 <br>」＝在第几行。
  // 只数宿主下的「顶层」<br>：嵌套结构（如列表里的段落）内的 <br> 不属于这一行序列。
  function countLineBreaksBefore(host, node, offset) {
    let count = 0;
    for (let i = 0; i < host.childNodes.length; i++) {
      const child = host.childNodes[i];
      if (child === node) {
        // 光标落在文本节点内：则该节点自身的 <br> 都在其后，无需额外计数
        break;
      }
      if (child.nodeType === 1 && child.tagName === 'BR') {
        count++;
        continue;
      }
      // 光标落在某个元素内部（如 <strong> 里）：该元素里的 <br> 仍算在它之前
      if (child.nodeType === 1 && child.contains && child.contains(node)) {
        const brs = child.querySelectorAll('br');
        count += brs.length;
        break;
      }
    }
    return count;
  }

  // 解析落点所在的源码行，并给出该行整行的可视矩形（供预览线使用）。
  // 返回 { line, rect } ；无法解析时返回 null，调用方退回旧的按块边界逻辑。
  function resolveLineAtPoint(clientX, clientY) {
    const body = document.getElementById('markdown-body');
    if (!body) return null;

    // 标准 API：Chrome/Edge 用 caretRangeFromPoint，Firefox 用 caretPositionFromPoint
    let node = null;
    let offset = 0;
    if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(clientX, clientY);
      if (r && r.startContainer) {
        node = r.startContainer;
        offset = r.startOffset;
      }
    } else if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(clientX, clientY);
      if (p && p.offsetNode) {
        node = p.offsetNode;
        offset = p.offset;
      }
    }
    if (!node || !body.contains(node)) return null;

    const host = findLineHost(node, body);
    if (!host) return null;
    // 顶层块（用于取块范围做夹取；引用块 / 列表内取的是最外层块）
    const block = getTopLevelBlock(host) || host;
    const range = getBlockRange(block);
    if (!range) return null;

    const start = parseInt(host.getAttribute('data-source-line'), 10);
    if (isNaN(start)) return null;

    let lineOffset = 0;
    let rect = null;

    if (host.tagName === 'P') {
      lineOffset = clampLineOffset(countLineBreaksBefore(host, node, offset), range);
      // 该源码行可能因折行占多个可视行：用 Range 覆盖整行后取上下沿，
      // 预览线才不会画在折行中间。Range 越界（node 已不在 host 内）时忽略。
      try {
        const r = document.createRange();
        r.setStart(host, 0);
        r.setEnd(node, offset);
        const rects = r.getClientRects ? r.getClientRects() : null;
        if (rects && rects.length) {
          const last = rects[rects.length - 1];
          rect = { top: last.top, bottom: last.bottom };
          // 行内换行时 cursor 在行首，此时最后一段就是目标行本身
          if (rect.bottom - rect.top <= 0 && host.getBoundingClientRect) {
            const hr = host.getBoundingClientRect();
            rect = { top: hr.top, bottom: hr.bottom };
          }
        }
      } catch (e) {
        rect = null;
      }
    } else if (host.tagName === 'PRE') {
      // Markdown 围栏代码块：代码正文从围栏行的下一行开始。
      // 按文本节点顺序累加「光标之前的换行数」，即得代码内部的行偏移。
      const codeEl = host.querySelector('code') || host;
      let count = 0;
      let found = false;
      (function scan(n) {
        if (found) return;
        if (n === node) {
          if (n.nodeType === 3) {
            const end = Math.min(offset, n.nodeValue.length);
            for (let k = 0; k < end; k++) {
              if (n.nodeValue.charAt(k) === '\n') count++;
            }
          }
          found = true;
          return;
        }
        if (n.nodeType === 3) {
          for (let k = 0; k < n.nodeValue.length; k++) {
            if (n.nodeValue.charAt(k) === '\n') count++;
          }
          return;
        }
        for (let k = 0; k < n.childNodes.length; k++) scan(n.childNodes[k]);
      })(codeEl);
      lineOffset = clampLineOffset(1 + count, range);
      try {
        const r = document.createRange();
        r.setStart(node, offset);
        r.collapse(true);
        const cr = r.getClientRects ? r.getClientRects() : null;
        if (cr && cr.length) rect = { top: cr[0].top, bottom: cr[0].bottom };
      } catch (e) {
        rect = null;
      }
    } else {
      // 标题 / hr / li / td / th / table / blockquote 自身即单行宿主
      lineOffset = 0;
      if (host.getBoundingClientRect) {
        const hr = host.getBoundingClientRect();
        rect = { top: hr.top, bottom: hr.bottom };
      }
    }

    // 一并返回宿主信息，供插入锚点判断「这一行属于哪种结构」（见 resolveInsertAnchor）。
    // wholeBlockEl：若该行落在代码块 / 引用块内部，返回那个整体块 —— 插入必须按整块处理。
    const wholeBlockEl = nearestWholeBlockAncestor(host, body);
    return {
      line: start + lineOffset,
      rect: rect,
      hostTag: wholeBlockEl ? wholeBlockEl.tagName : host.tagName,
      hostRange: getBlockRange(wholeBlockEl || host)
    };
  }

  // 从 host 向上找「必须整体对待」的祖先块：围栏代码块 / 引用块。
  // 为什么要向上找而不是只看 host 自己：引用块里的段落由内置渲染器递归生成，
  // 内层 <p> 自己带 data-source-line（绝对行号），于是 findLineHost 会命中那个 <p>。
  // 若不向上检查，右键引用块里的文字就会被当成普通段落做「行级」插入 ——
  // 插进去的内容会变成引用的一部分，把引用块从中间截断。
  // 代码块同理（<pre> 内的 <code> 没有 data-source-line，但保险起见一并检查）。
  function nearestWholeBlockAncestor(host, body) {
    let cur = host;
    while (cur && cur !== body) {
      if (cur.nodeType === 1 && (cur.tagName === 'PRE' || cur.tagName === 'BLOCKQUOTE')) {
        return cur;
      }
      cur = cur.parentNode;
    }
    return null;
  }
  // === LINE_AT_POINT_END ===

  // === INSERT_PAD_BEGIN ===
  // 插入时是否需要在前后补空行。
  // 为什么：Markdown 靠空行分隔块，两个「普通正文行」相邻时会被并进同一个 <p>（中间只有 <br>）。
  // 但插在段落「内部」时补空行会把该段拆成三段，所以块内部不补——
  // 想让它独立成块时，用户在编辑框里自己留一个空行即可。
  //
  // 关键：补空行只解决「粘成同一段」这一种情形。标题 / 围栏 / 引用 / 列表项 / 分隔线都自成一块，
  // 紧贴它们插入本来就不会粘连；反之，如果这里无脑补空行，插入列表项会把一个列表拆成
  // 三个独立的 <ul>（"- 旧项\n\n- 新项\n\n- 旧项2"），插入的项既接不上原列表，也无法再缩进成子级。
  function isParagraphLine(line) {
    if (line == null) return false;
    const t = String(line).trim();
    if (t === '') return false;
    if (/^#{1,6}\s/.test(t)) return false;                 // 标题
    if (/^```/.test(t)) return false;                      // 围栏
    if (/^>/.test(t)) return false;                        // 引用块
    if (/^([-*+]|\d+\.)\s/.test(t)) return false;          // 列表项
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) return false;    // 分隔线
    return true;
  }

  // 插入内容的首 / 末个非空行：只有它们会与相邻行直接接触
  function firstNonEmptyLine(list) {
    if (!list || !list.length) return null;
    for (let i = 0; i < list.length; i++) {
      if (String(list[i]).trim() !== '') return list[i];
    }
    return null;
  }

  function lastNonEmptyLine(list) {
    if (!list || !list.length) return null;
    for (let i = list.length - 1; i >= 0; i--) {
      if (String(list[i]).trim() !== '') return list[i];
    }
    return null;
  }

  // 「会吞掉相邻行」的插入内容（v1.1.32）：空行规则与普通正文不同。
  //   · table 表格：渲染器按「含 | 的行 + 下一行是分隔行」识别表头，随后**连续含 | 的行全部**并入表体
  //     （循环条件只有「非空且含 |」，不再看分隔行）→ 紧贴表格的正文行会被吃成表体。
  //     表格两侧因此都必须隔离，且判据要看「相邻行是不是表格行」，不能只看是不是普通段落。
  //   · quote 引用块：连续的 `>` 行合并成一个 blockquote → 紧贴段落时该段落被并进引用里。
  //   · fence 围栏代码块（v1.1.32 起）：``` 本身能断开段落、不会吃邻行，但「正文下一行就是 ```」
  //     源码可读性差、用户改那一行时极易漏掉围栏，所以同样补空行。
  // 与普通正文 / 列表项相反：隔离的理由是「插入内容会吃邻行」，判据必须看**插入内容**，
  // 只看邻行（isParagraphLine）对这三种不够。
  const ISOLATE_INSERT_KINDS = { table: 1, quote: 1, fence: 1 };

  // 相邻行会不会被「表格」吞进表体：含 `|` 的非空行都算（与渲染器 while 循环同口径），
  // 另外标题 / 围栏 / 引用 / 列表项 / 分隔线自带块边界，不会被吃。
  // 不直接复用 isTableSourceLine：那个函数定义在文件靠前的「表格就地编辑」段（与渲染器共口径），
  // 这里只是借用同一判据，避免两处口径各写一份正则而慢慢走偏。
  function isTableRowLine(line) {
    if (line == null) return false;
    const t = String(line).trim();
    if (t === '' || t.indexOf('|') < 0) return false;
    return !/^#{1,6}\s/.test(t) && !/^```/.test(t) && !/^>/.test(t) &&
      !/^([-*+]|\d+\.)\s/.test(t) && !/^(-{3,}|\*{3,}|_{3,})$/.test(t);
  }

  // opts.kind：'text'（默认）/ 'code' / 'table' / 'quote'，只影响补空行，不影响插入行号
  function computeInsertPadding(insideBlock, at, lines, newLines, opts) {
    if (!lines || !lines.length) return { lead: false, trail: false };
    if (insideBlock) return { lead: false, trail: false };
    const kind = (opts && opts.kind) || 'text';
    const prevLine = at > 0 ? lines[at - 1] : null;
    const nextLine = at < lines.length ? lines[at] : null;
    const firstNew = firstNonEmptyLine(newLines);
    const lastNew = lastNonEmptyLine(newLines);

    if (ISOLATE_INSERT_KINDS[kind] === 1) {
      // 表格：上一行本身就是表格行时也必须隔离 —— 否则新表头会被并进上一张表的表体
      if (kind === 'table') {
        return {
          lead: isTableRowLine(prevLine),
          trail: isTableRowLine(nextLine) || isParagraphLine(nextLine)
        };
      }
      // 引用块 / 围栏：紧贴普通段落会被并进同一块，紧贴其它块天然断开
      return { lead: isParagraphLine(prevLine), trail: isParagraphLine(nextLine) };
    }
    return {
      lead: isParagraphLine(prevLine) && isParagraphLine(firstNew),
      trail: isParagraphLine(nextLine) && isParagraphLine(lastNew)
    };
  }
  // === INSERT_PAD_END ===

  // === BLOCK_INDENT_BEGIN ===
  // 正文右键「缩进」：一次移动一个层级 = 2 个空格。
  // 下面每条规则都来自对真实 builtinMarkdown 的实测，不是猜的：
  //   · 任何比上一项更靠右的缩进都会被列表项的「嵌套收集」吸收成子级，所以一层固定 2 空格即可；
  //   · 只缩进列表项那一行，它下面的子项会掉出来变成同级 → 必须按整棵子树一起平移；
  //   · 标题 (^(#{1,6})) 与分隔线 (^(-{3,})) 的正则锚定行首，加缩进会把它们变成普通段落，故不提供；
  //   · 引用块里的列表要把空格加在 "> " 之后，而引用块自己要把空格加在 ">" 之前，否则都静默无效
  //     （引用块只吃一个可选空格，剩下的缩进会留在内容里）。
  const INDENT_UNIT = 2;

  // 取「前一个块级兄弟」，跳过插入编辑框。
  // .insert-wrapper 会被临时插进 #markdown-body 顶在锚点块旁边，
  // 直接看 previousElementSibling 会把「前面是列表」误判成「前面不是列表」，导致右移被错误置灰。
  function previousBlockSibling(el) {
    let p = el ? el.previousElementSibling : null;
    while (p && p.classList && p.classList.contains('insert-wrapper')) p = p.previousElementSibling;
    return p;
  }

  // 该右键目标实际要缩进哪个块。定位失败返回 null。
  // 列表项优先：li 里点到的可能是嵌套的段落 / 引用，但「移动一个层级」指的是整个列表项。
  function resolveIndentElement(target) {
    if (!target || !target.tagName) return null;
    const li = target.closest ? target.closest('li') : null;
    if (li) return li;
    if (/^H[1-6]$/.test(target.tagName)) return null;      // 标题缩进会被摧毁
    if (/^(TD|TH)$/.test(target.tagName)) return target.closest('table');
    return target;                                          // P / PRE / BLOCKQUOTE / TABLE
  }

  // 祖先引用块层数（不含 el 自己）。每层祖先对应源码行首的一个 ">"。
  function countQuoteAncestors(el) {
    let n = 0;
    let p = el ? el.parentElement : null;
    while (p) {
      if (p.tagName === 'BLOCKQUOTE') n++;
      p = p.parentElement;
    }
    return n;
  }

  // 必须原样保留的「祖先引用块前缀」。
  // 按层数精确剥离，而不是一路剥到没有 ">"：列表项内部自带的 "  > " 属于内容本身，
  // 它要跟着一起缩进；一路剥掉会把缩进加到引用块内部去（实测为静默无效）。
  function ancestorQuotePrefix(line, depth) {
    const text = String(line == null ? '' : line);
    let rest = text;
    let cut = 0;
    for (let k = 0; k < depth; k++) {
      const p = matchQuotePrefix(rest);
      if (!p || rest.indexOf(p) !== 0) break;
      rest = stripQuotePrefix(rest, p);
      cut += p.length;
    }
    return text.slice(0, cut);
  }

  // 对 [start, end] 行区间整体加减缩进，返回新的行数组（不改动 state，便于直接测试）。
  // 空行跳过：给空行补空格只会产生行尾空白，渲染上没有任何作用。
  function buildIndentedLines(lines, start, end, delta, quoteDepth) {
    const out = lines.slice();
    const from = Math.max(0, start);
    const to = Math.min(end, lines.length - 1);
    if (from > to) return out;
    const prefix = ancestorQuotePrefix(lines[from], quoteDepth || 0);
    for (let i = from; i <= to; i++) {
      const line = out[i];
      if (String(line).replace(/[\s\r]/g, '') === '') continue;
      let head = '';
      let body = String(line);
      if (prefix && body.indexOf(prefix) === 0) {
        head = prefix;
        body = body.slice(prefix.length);
      }
      if (delta > 0) {
        out[i] = head + ' '.repeat(delta) + body;
      } else {
        // 只减最多 2 个空格：文档若用 4 空格缩进，需要再点一次才能真的升一级
        out[i] = head + body.replace(/^ {1,2}/, '');
      }
    }
    return out;
  }

  // 「左移 / 右移」是否真的会产生效果。菜单据此置灰，点击时再校验一次。
  // 右移必须看「上一级能不能接住它」：置顶列表的首项、前面不是列表的段落，
  // 缩进后源码变了而渲染毫无变化（实测），点下去只会让人以为功能坏了。
  function computeIndentAvailability(el, lines) {
    const none = { canIndent: false, canOutdent: false };
    if (!el) return none;
    const range = getBlockRange(el);
    if (!range) return none;
    const src = (lines && lines.length) ? lines : (state.currentText || '').split('\n');
    if (range.start >= src.length) return none;

    // 左移：首行去掉祖先引用前缀后至少有一个前导空格 —— 已在最左就没得减
    const head = ancestorQuotePrefix(src[range.start], countQuoteAncestors(el));
    const canOutdent = /^ /.test(String(src[range.start]).slice(head.length));

    // 右移：列表项要有同级上一项；其它块要紧跟在列表后面
    const prev = previousBlockSibling(el);
    const canIndent = el.tagName === 'LI'
      ? !!(prev && prev.tagName === 'LI')
      : !!(prev && /^(UL|OL)$/.test(prev.tagName));

    return { canIndent: canIndent, canOutdent: canOutdent };
  }

  // 某个源码行是否落在列表项里（li 的行范围含整棵子树）—— 返回该 li 或 null。
  // 用途：插入内容时判断「缩进一级」能不能真的产生子级。
  // 缩进的本质是被列表项的嵌套收集逻辑吸收，所以上方的行必须是列表项：
  //   · 上方是普通段落 → 缩进是惰性的，渲染完全没变化；
  //   · 上方是围栏代码块 → 2 个空格会落进代码内容里，等于改坏源码。
  function listItemContainingLine(lineIdx) {
    if (lineIdx == null || lineIdx < 0) return null;
    const body = document.getElementById('markdown-body');
    if (!body || !body.querySelectorAll) return null;
    const items = body.querySelectorAll('li');
    for (let i = 0; i < items.length; i++) {
      const r = getBlockRange(items[i]);
      if (r && lineIdx >= r.start && lineIdx <= r.end) return items[i];
    }
    return null;
  }

  // 执行一次缩进。delta > 0 右移、< 0 左移。
  function applyIndentBlock(el, delta) {
    if (!el || !delta) return false;
    const lines = (state.currentText || '').split('\n');
    const range = getBlockRange(el);
    if (!range) {
      toast('无法定位到源码行');
      return false;
    }
    const avail = computeIndentAvailability(el, lines);
    if (delta > 0 && !avail.canIndent) {
      toast('上方没有可挂靠的列表项，右移不会产生子级');
      return false;
    }
    if (delta < 0 && !avail.canOutdent) {
      toast('已经在最左，没有缩进可减');
      return false;
    }
    const next = buildIndentedLines(lines, range.start, range.end, delta, countQuoteAncestors(el));
    if (next.join('\n') === lines.join('\n')) {
      toast('缩进没有变化');
      return false;
    }
    const startLine = range.start;
    applySourceChange(next.join('\n'));
    toast(delta > 0 ? '已右移一级（+2 空格）' : '已左移一级（-2 空格）');
    // 重渲染后 el 已被替换，只能用行号回定位，保持刚才那一项在视野内
    // keepInView：本来就在视野内就不滚动，避免把该项硬拉到视口顶端
    setTimeout(function () { scrollToSourceLine(startLine, { keepInView: true }); }, 0);
    return true;
  }
  // === BLOCK_INDENT_END ===

  // === BLOCK_DELETE_BEGIN ===
  // 列表项行判定：与渲染器 builtinParseList 的标记正则一致（无序 / 有序都算）。
  // 只用来判断「空行另一侧是否仍是列表项」，不参与渲染。
  function isListItemLine(line) {
    return /^\s*(?:[-*+]|\d+\.)\s+/.test(String(line == null ? '' : line));
  }

  // 删除一段行范围，并按安全规则连带删除「夹在同一列表两项之间的空行」。
  //
  // 为什么必须连带删：渲染器里**同级列表项之间的空行会终止列表**
  // （实测 `- a` / 空行 / `- c` 渲染成 2 个 <ul>），只删内容行会把一个列表切成两段；
  // 而「编辑框里把一行清空」写回的正是一个空行——这就是「列表不再连续」的根因。
  //
  // 为什么不能无脑吃相邻空行：段落之间的空行被删掉会让两段粘成同一段
  // （实测 `AAA` / 空行 / `BBB` 删掉空行 → 一个 <p>）。所以只在「空行另一侧仍是列表项」时才吃。
  function deleteSourceLines(lines, from, to) {
    let start = from;
    let end = to;
    const prevBlank = start - 1 >= 0 && lines[start - 1].trim() === '';
    const nextBlank = end + 1 < lines.length && lines[end + 1].trim() === '';
    if (prevBlank) {
      const before = start - 2 >= 0 ? lines[start - 2] : null;
      if (before !== null && isListItemLine(before) && isListItemLine(lines[start])) start = start - 1;
    }
    if (nextBlank) {
      const after = end + 2 < lines.length ? lines[end + 2] : null;
      if (after !== null && isListItemLine(lines[end]) && isListItemLine(after)) end = end + 1;
    }
    const removed = lines.slice(start, end + 1);
    lines.splice(start, end - start + 1);
    return { from: start, to: end, removed: removed };
  }

  // 右键「删除」：按块在源码里的完整行范围整行删除（嵌套列表项连整棵子树一起删，
  // 因为 builtinParseList 写入的 data-source-end 已覆盖子项范围）。
  function deleteBlock(el) {
    if (!el || state.currentText == null) {
      toast('无法定位到源码行');
      return false;
    }
    const lines = state.currentText.replace(/\r\n/g, '\n').split('\n');
    const range = getBlockRange(el);
    if (!range) {
      toast('无法定位到源码行');
      return false;
    }
    const result = deleteSourceLines(lines, range.start, range.end);
    // 删到文档为空时 join 得到 ''，仍是字符串：下游处处按 split('\n') 处理，类型不能变
    const nextText = lines.join('\n');
    const total = nextText.split('\n').length;
    const startLine = Math.max(0, Math.min(result.from, total - 1));
    const absorbed = result.from < range.start || result.to > range.end;
    applySourceChange(nextText);
    toast('已删除该块' + (absorbed ? '（连同列表项之间的空行）' : ''));
    // 重渲染后 el 已被替换，只能用行号回定位，保持删除位置在视野内
    // keepInView：删除后紧跟的那一块本来就在视野内时不滚动
    // （旧行为会用 block:'start' 把它硬拉到视口顶端 —— 这正是用户报告的滚动跳动）
    setTimeout(function () { scrollToSourceLine(startLine, { keepInView: true }); }, 0);
    return true;
  }
  // === BLOCK_DELETE_END ===

  // 正文空白处右键：按点击的 Y 坐标决定插入点（落在某块上方→插到它前面；低于所有块→插到文末）
  function resolveBlankInsertContext(clientY) {
    const body = document.getElementById('markdown-body');
    if (!body) return null;
    const blocks = Array.prototype.filter.call(body.children, function (el) {
      return el.nodeType === 1 && !(el.classList && el.classList.contains('insert-wrapper'));
    });
    if (!blocks.length) return makeInsertContext(null, 'below');
    for (let i = 0; i < blocks.length; i++) {
      const r = blocks[i].getBoundingClientRect();
      const side = clientY < r.top + r.height / 2 ? 'above' : 'below';
      if (clientY < r.top) return makeInsertContext(blocks[i], 'above');
      if (clientY <= r.bottom) return makeInsertContext(blocks[i], side);
    }
    return makeInsertContext(null, 'below');
  }

  // 插入位置预览线：hover 菜单项时显示，直观标出内容将落在哪一行
  function showInsertPreview(ctx) {
    if (!ctx) return;
    let marker = document.getElementById('insert-preview-line');
    if (!marker) {
      marker = document.createElement('div');
      marker.id = 'insert-preview-line';
      marker.className = 'insert-preview-line';
      // 带文字标签：只画一条蓝线时，块间距小的情况下看不出它会插到哪一段
      const label = document.createElement('span');
      label.className = 'insert-preview-label';
      label.textContent = '将在此处插入';
      marker.appendChild(label);
      document.body.appendChild(marker);
    }
    const body = document.getElementById('markdown-body');
    const contentEl = document.querySelector('.content');
    const br = body ? body.getBoundingClientRect() : null;
    const cr = contentEl ? contentEl.getBoundingClientRect() : null;
    const box = br || cr;
    if (!box) return;

    let y;
    if (ctx.rect) {
      // 按行插入：右键落在段落内部的某一行时，预览线画在「那一行」的上下沿。
      // 长行折行时 rect 覆盖整行、不落在折行中间，所以优先于按块的锚点定位。
      y = ctx.side === 'above' ? ctx.rect.top : ctx.rect.bottom;
    } else if (ctx.anchorEl && ctx.anchorEl.isConnected) {
      const r = ctx.anchorEl.getBoundingClientRect();
      y = ctx.side === 'above' ? r.top : r.bottom;
    } else if (body) {
      const lastEl = body.lastElementChild;
      y = lastEl ? lastEl.getBoundingClientRect().bottom : body.getBoundingClientRect().top;
    } else {
      y = box.top;
    }

    marker.style.left = Math.round(box.left) + 'px';
    marker.style.width = Math.round(box.width) + 'px';
    marker.style.top = Math.round(y) + 'px';
    marker.style.display = 'block';
  }

  function hideInsertPreview() {
    const marker = document.getElementById('insert-preview-line');
    if (marker) marker.style.display = 'none';
  }

  function getInsertLangDatalist() {
    let dl = document.getElementById('insert-lang-datalist');
    if (!dl) {
      dl = document.createElement('datalist');
      dl.id = 'insert-lang-datalist';
      CODE_LANG_SUGGESTIONS.forEach(function (l) {
        const o = document.createElement('option');
        o.value = l;
        dl.appendChild(o);
      });
      document.body.appendChild(dl);
    }
    return dl;
  }

  // 把用户在编辑框里的输入转成要落盘的源码行（不含前后隔离空行，那由 computeInsertPadding 决定）。
  // 抽成纯函数是为了能脱离浏览器直接断言「表格/注释块插入后渲染出来的确实是 <table> / <blockquote>」。
  function buildInsertContent(kind, raw) {
    const text = String(raw == null ? '' : raw).replace(/\r\n/g, '\n').replace(/\n+$/, '');
    if (kind === 'quote') return quoteTemplate(text);
    if (kind === 'table') {
      // 表格缺分隔行时渲染器只会当普通段落 → 这里补一行，保证落下去的是真表格
      const rows = text.split('\n');
      const hasSep = rows.length > 1 && /^\s*\|?[\s:\-|]+\|?\s*$/.test(rows[1]) && rows[1].indexOf('-') >= 0;
      if (!hasSep) {
        const cols = Math.max(1, cutRowCells(rows[0] || '').length);
        return [rows[0] || '| 列 1 |'].concat(['|' + new Array(cols + 1).join(' --- |')], rows.slice(1));
      }
      return rows;
    }
    return text.split('\n');
  }

  // 插入对象的模板（v1.1.32）。表格 / 注释块的模板既用于编辑框预填，也用于「空内容时兜底」：
  //   · 表格必须有分隔行 `| --- |`，否则渲染器识别不到表头（见 22-core-inline-html.js 的表格分支）；
  //   · 注释块逐行加 `> `，连续行才会合并成同一个 blockquote。
  const INSERT_TABLE_TEMPLATE = ['| 列 1 | 列 2 | 列 3 |', '| --- | --- | --- |', '| 内容 | 内容 | 内容 |'];

  function insertKindLabel(kind) {
    if (kind === 'code') return '插入代码块';
    if (kind === 'table') return '插入表格（首行表头 + 分隔行，3 列起步）';
    if (kind === 'quote') return '插入注释块（> 引用块）';
    return '插入文本块（按 Markdown 渲染）';
  }

  function insertDoneLabel(kind) {
    if (kind === 'code') return '已插入代码块';
    if (kind === 'table') return '已插入表格';
    if (kind === 'quote') return '已插入注释块';
    return '已插入文本块';
  }

  // 表格可视化编辑面板（v1.1.33）：
  //   用户看到的是**渲染样式的表格**（表头灰底 + 边框），点格子就地改文字，点 ＋/－ 加删行列，
  //   全程不出现 Markdown 源码。源码只在 commit() 里由 tableGridToLines(grid) 生成。
  //
  // 三个容易出错的地方：
  //   1. 单元格用 <input> 而不是 contenteditable：值不会混进 HTML、不产生富文本残留。
  //   2. 每次结构性操作（加/删行列）都**整块重建**表格：行号列号全部变化，就地打补丁极容易错位。
  //      重建前先 flush() 把所有 input 的值写回 grid，否则用户刚敲的字会丢。
  //   3. 「✓ 插入」不依赖失焦：commit() 里先 flush() 再取 grid（见 startInsertEditor）。
  function buildInsertTableEditor(ctx, wrap) {
    // 若插入点落在一张已有表格上，直接载入它（相当于「编辑这张表」），否则从空白表格起步
    let grid = blankTableGrid();
    const srcLines = state.currentText == null ? [] : state.currentText.split('\n');
    const found = readTableGridFromLines(srcLines, ctx && ctx.line ? ctx.line : 0);
    if (found) {
      grid = { header: found.header.slice(), rows: found.rows.map(function (r) { return r.slice(); }), align: found.align.slice() };
      if (!grid.rows.length) grid.rows = [new Array(Math.max(1, grid.header.length)).fill('')];
    }

    const panel = document.createElement('div');
    panel.className = 'insert-table-panel';
    wrap.appendChild(panel);

    // 提示条：告诉用户这里是可视化编辑、以及源码会被自动生成（不暴露源码内容本身）
    const hint = document.createElement('div');
    hint.className = 'insert-table-hint';
    hint.textContent = '点格子改文字；用 ＋ / － 增删行列。插入后会自动转成标准 Markdown 表格。';
    panel.appendChild(hint);

    const scroll = document.createElement('div');
    scroll.className = 'insert-table-scroll';
    panel.appendChild(scroll);

    const status = document.createElement('div');
    status.className = 'insert-table-status';
    panel.appendChild(status);

    // 底部工具条（加行 / 加列）只建一次，重建表格时不必重复创建
    const addBar = document.createElement('div');
    addBar.className = 'insert-table-addbar';
    const addRowBtn = document.createElement('button');
    addRowBtn.type = 'button';
    addRowBtn.className = 'btn insert-table-addrow';
    addRowBtn.textContent = '＋ 行';
    addRowBtn.title = '在表格末尾追加一行';
    addRowBtn.addEventListener('click', function (e) { e.preventDefault(); op('add-row', grid.rows.length); });
    const addColBtn = document.createElement('button');
    addColBtn.type = 'button';
    addColBtn.className = 'btn insert-table-addcol';
    addColBtn.textContent = '＋ 列';
    addColBtn.title = '在表格末尾追加一列';
    addColBtn.addEventListener('click', function (e) { e.preventDefault(); op('add-col', grid.header.length); });
    const sizeInfo = document.createElement('span');
    sizeInfo.className = 'insert-table-size';
    addBar.appendChild(addRowBtn);
    addBar.appendChild(addColBtn);
    addBar.appendChild(sizeInfo);
    panel.appendChild(addBar);

    // 「最后敲进去但还没失焦」的那个格子的值：flush() 用它把 grid 对齐到界面
    let pending = null;

    function flush() {
      if (!pending) return;
      const p = pending;
      pending = null;
      const res = applyInsertTableOp(grid, { type: 'set-cell', row: p.row, col: p.col, text: p.input.value });
      if (res.changed) grid = res.grid;
    }

    function setStatus(msg, isError) {
      status.textContent = msg || '';
      status.className = 'insert-table-status' + (isError ? ' is-error' : '');
    }

    function focusCell(row, col) {
      const el = panel.querySelector('[data-cell-row="' + row + '"][data-cell-col="' + col + '"]');
      if (!el) return;
      try { el.focus(); } catch (e) { /* 桩环境没有 focus */ }
      try { el.select(); } catch (e) { /* 同上 */ }
    }

    // 按「表头行 → 数据行、从左到右」的顺序聚焦下一个格子；越界时回到第一个
    function focusNextCell(row, col) {
      const cols = Math.max(1, grid.header.length);
      const total = (grid.rows.length + 1) * cols;
      let flat = (row + 1) * cols + col + 1;
      if (flat >= total) flat = 0;
      const targetRow = Math.floor(flat / cols) - 1;   // 表头是 -1 行
      const targetCol = flat % cols;
      focusCell(targetRow, targetCol);
    }

    function cellInput(row, col, value, isHeader) {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'insert-table-cell' + (isHeader ? ' is-header' : '');
      input.value = value == null ? '' : value;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = isHeader ? '列名' : '内容';
      input.setAttribute('data-cell-row', String(row));
      input.setAttribute('data-cell-col', String(col));
      // 只记「待写回」，不立刻改 grid —— 敲一个字就重建表格会丢焦点、光标也会跳
      input.addEventListener('input', function () {
        pending = { row: row, col: col, input: input };
        setStatus('');
      });
      // 回车 / Tab：提交这一格并跳到下一个格子；Shift+Tab 交给浏览器默认行为
      input.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== 'Tab') return;
        if (e.key === 'Tab' && e.shiftKey) return;
        e.preventDefault();
        flush();
        focusNextCell(row, col);
      });
      input.addEventListener('focus', function () {
        try { input.select(); } catch (err) { /* 桩环境 */ }
      });
      return input;
    }

    function op(type, index) {
      flush();
      const res = applyInsertTableOp(grid, { type: type, index: index });
      if (!res.changed) {
        if (res.error) setStatus(res.error, true);
        return;
      }
      grid = res.grid;
      setStatus('');
      render(res.focus);
    }

    function toolButton(kind, index, isAdd, tip) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'insert-table-tool' + (isAdd ? '' : ' is-danger');
      b.textContent = isAdd ? '＋' : '－';
      b.title = tip;
      if (!isAdd && kind === 'col') b.disabled = grid.header.length <= 1;
      if (!isAdd && kind === 'row') b.disabled = grid.rows.length <= 1;
      b.addEventListener('click', function (e) {
        e.preventDefault();
        if (isAdd) op(kind === 'col' ? 'add-col' : 'add-row', index + 1);
        else op(kind === 'col' ? 'del-col' : 'del-row', index);
      });
      return b;
    }

    function render(focus) {
      scroll.innerHTML = '';
      const table = document.createElement('table');
      table.className = 'insert-table';

      // 第一行是「列工具条」：每列一个 ＋/－，避免把它们塞进窄格子
      const thead = document.createElement('thead');
      const colBar = document.createElement('tr');
      colBar.className = 'insert-table-colbar';
      const corner = document.createElement('th');
      corner.className = 'insert-table-corner';
      corner.textContent = '#';
      colBar.appendChild(corner);
      grid.header.forEach(function (name, c) {
        const th = document.createElement('th');
        th.className = 'insert-table-coltools';
        th.appendChild(toolButton('col', c, true, '在右侧插入一列'));
        th.appendChild(toolButton('col', c, false, '删除这一列'));
        colBar.appendChild(th);
      });
      thead.appendChild(colBar);

      // 表头行：每格前是行工具（表头行没有加行按钮，加行放在数据行上）
      const headRow = document.createElement('tr');
      headRow.className = 'insert-table-headrow';
      const headCorner = document.createElement('th');
      headCorner.className = 'insert-table-rowtools';
      headCorner.textContent = '表头';
      headRow.appendChild(headCorner);
      grid.header.forEach(function (name, c) {
        const th = document.createElement('th');
        th.appendChild(cellInput(-1, c, name, true));
        headRow.appendChild(th);
      });
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      grid.rows.forEach(function (row, r) {
        const tr = document.createElement('tr');
        const tools = document.createElement('th');
        tools.className = 'insert-table-rowtools';
        tools.appendChild(toolButton('row', r, true, '在下方插入一行'));
        tools.appendChild(toolButton('row', r, false, '删除这一行'));
        tr.appendChild(tools);
        row.forEach(function (text, c) {
          const td = document.createElement('td');
          td.appendChild(cellInput(r, c, text, false));
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      scroll.appendChild(table);

      sizeInfo.textContent = grid.header.length + ' 列 × ' + (grid.rows.length + 1) + ' 行（含表头）';
      if (focus) focusCell(focus.row, focus.col);
    }

    render(null);

    return {
      el: panel,
      getGrid: function () { return cloneTableGrid(grid); },
      flush: flush,
      firstInput: function () { return panel.querySelector('.insert-table-cell'); }
    };
  }

  // 把用户在编辑框里写的「注释内容」变成引用块源码：逐行加 `> `，空行写成 `>`
  //（空行也要前缀，否则引用块被空行截成两个）。
  // === 表格可视化编辑（v1.1.33）===
  // 表格插入改成「所见即所得」：用户看到的是渲染后的 <table>，点格子就地改文字、点行列按钮加/删，
  // **全程不出现 Markdown 源码**（用户明确要求「添加表格处改为对用户隐藏源码」）。
  //
  // 两条不能破的约束：
  //   1. 单元格文字里**不能出现裸 `|`**：它是列分隔符，会让 3 列表格的某一行变成 4 列，
  //      后面整行数据错位（渲染器与导出都按 `|` 切）。所以写入时一律转义成 `\|`。
  //   2. 表头行与分隔行的**列数必须相等**：因此「加列 / 删列」必须同时改这两行（见 applyInsertTableOp）。
  //
  // grid 结构：{ header: [...], rows: [[...], ...], align: [...] }
  //   align 只保留用户原有分隔行的对齐标记（:--- / :---: / ---:），新加的列一律左对齐。

  // 解析一行 Markdown 表格 → 单元格文字数组（已去转义）。与渲染器的切分口径一致：
  // 去掉首尾的 `|`，再按「未被转义的 `|`」切分。
  function splitTableCells(line) {
    const src = String(line == null ? '' : line);
    const body = src.replace(/^\s*\|/, '').replace(/\|\s*$/, '');
    const cells = [];
    let buf = '';
    for (let k = 0; k < body.length; k++) {
      const ch = body.charAt(k);
      if (ch === '\\' && body.charAt(k + 1) === '|') {
        buf += '|';
        k++;
        continue;
      }
      if (ch === '|') {
        cells.push(buf);
        buf = '';
        continue;
      }
      buf += ch;
    }
    cells.push(buf);
    if (cells.length === 1 && cells[0].trim() === '') return [];
    // 面板里只显示文字：整体被反引号包住的单元格（sanitizeTableCell 的「原样显示」写法）脱掉围栏
    return cells.map(function (c) { return stripTableCellCode(c.trim()); });
  }

  // 单元格文字 → 可以安全写进一个格子里的文本（`|` 转义、换行折成空格）
  // 为什么不能只用「行内代码包起来」：内置渲染器的行内代码规则是 /`([^`]+)`/（单个反引号、
  // 不支持 ``...`` 围栏，也不做首尾空格剥离），`a|b` 包成 `` `a\|b` `` 会渲染成 <code> </code>a\|b<code> </code>。
  // 所以这里只把「会被内联渲染改写」的记号用 HTML 实体写成字面量：`\` -> &#92;、`*` -> &#42;、
  // `` ` `` -> &#96;、`_` -> &#95;、`~` -> &#126;。
  // 反斜杠与竖线必须最后处理：`|` 要变成一个**真正的**反斜杠加竖线（渲染器只认 `\|`）。
  function tableCellEscapeInline(text) {
    return String(text == null ? '' : text)
      .replace(/`/g, '&#96;')
      .replace(/[*]/g, '&#42;')
      .replace(/[_]/g, '&#95;')
      .replace(/[~]/g, '&#126;')
      .replace(/[\\\\]/g, '&#92;')
      .replace(/[|]/g, '\\|');
  }

  // 覆盖转义用的 HTML 实体 → 面板里显示的字面字符（tableCellEscapeInline 的逆操作）
  const TABLE_CELL_ENTITY_MAP = { '&#92;': '\\', '&#96;': '`', '&#42;': '*', '&#95;': '_', '&#126;': '~' };

  function tableCellUnescapeEntities(text) {
    return String(text == null ? '' : text)
      .replace(/&#(?:92|96|42|95|126);/g, function (m) { return TABLE_CELL_ENTITY_MAP[m]; })
      .replace(/[\\][|]/g, '|');
  }

  function tableCellNeedsCodeWrap(text) {
    return /\\|\*\*|__|~~|`|\[[^\]]*\]\(|\*|_/.test(String(text == null ? '' : text));
  }

  // sanitizeTableCell 的逆操作：把源码里的实体/围栏还原成面板里显示的文字
  function stripTableCellCode(text) {
    const s = tableCellUnescapeEntities(text);
    const m = /^(`+)([\s\S]*?)\1$/.exec(s);
    if (!m) return s;
    let inner = m[2];
    if (inner.length > 1 && inner.charAt(0) === ' ' && inner.charAt(inner.length - 1) === ' ') {
      inner = inner.slice(1, -1);
    }
    return inner;
  }

  // 单元格文字 → 可以安全写进一个格子里的文本。
  // 渲染器的单元格解析（cutRowSegments）只把 `\|` 当转义，其余反斜杠原样保留；
  // 内联渲染 /`([^`]+)`/、/\*\*…\*\*/、/(^|[^*])\*…\*/ 会把裸记号当格式符号吃掉。
  // 所以：文字里**没有**会被改写的记号时，原样输出（纯文本与 v1.1.32 逐字节一致）；
  // 有记号时才整体走 tableCellEscapeInline（记号写成 HTML 实体、`|` 最后转义成 `\|`，
  // 这样用户自己打的 `\|` 也不会被二次转义）。渲染后「输入什么就显示什么」。
  function sanitizeTableCell(text) {
    const flat = String(text == null ? '' : text)
      .replace(/\r?\n/g, ' ')
      .trim();
    if (!tableCellNeedsCodeWrap(flat)) return flat.replace(/(^|[^\\])\|/g, '$1\\|');
    return tableCellEscapeInline(flat);
  }

  function tableSeparatorCells(count, align) {
    const out = [];
    for (let k = 0; k < count; k++) {
      const a = align && align[k] ? align[k] : '';
      if (a === 'center') out.push(':---:');
      else if (a === 'right') out.push('---:');
      else if (a === 'left') out.push(':---');
      else out.push('---');
    }
    return out;
  }

  // 行数组 → 一行 Markdown（首尾都补 `|`，与模板同口径：`| 列 1 | 列 2 |`）
  function formatTableRow(cells) {
    const list = cells && cells.length ? cells : [''];
    return '| ' + list.map(function (c) { return sanitizeTableCell(c) || ' '; }).join(' | ') + ' |';
  }

  // 从源码行里找出表格的「行范围」：表头行 + 分隔行 + 连续的含 `|` 行（与渲染器吞行条件一致）。
  // 返回 { start, end, header, rows, align, cols } 或 null。
  function readTableGridFromLines(lines, startLine) {
    const arr = lines || [];
    if (!arr.length) return null;
    const at = Math.max(0, Math.min(startLine || 0, arr.length - 1));
    let head = at;
    // 锚点可能落在表格中段，先向上找到表头（遇到空行就停）
    while (head > 0 && String(arr[head - 1] || '').trim() !== '' && String(arr[head - 1] || '').indexOf('|') >= 0) head--;
    if (head + 1 >= arr.length) return null;
    const isSep = function (s) {
      return /^\s*\|?[\s:\-|]+\|?\s*$/.test(s) && s.indexOf('-') >= 0;
    };
    if (!isSep(String(arr[head + 1] || ''))) return null;
    const header = splitTableCells(arr[head]);
    const cols = header.length;
    if (!cols) return null;
    const sepCells = splitTableCells(arr[head + 1]);
    const align = sepCells.map(function (c) {
      const l = c.charAt(0) === ':';
      const r = c.charAt(c.length - 1) === ':';
      if (l && r) return 'center';
      if (r) return 'right';
      if (l) return 'left';
      return '';
    });
    const rows = [];
    let k = head + 2;
    while (k < arr.length && String(arr[k] || '').trim() !== '' && String(arr[k] || '').indexOf('|') >= 0) {
      const cells = splitTableCells(arr[k]);
      while (cells.length < cols) cells.push('');
      rows.push(cells.slice(0, cols));
      k++;
    }
    return { start: head, end: k - 1, header: header, rows: rows, align: align, cols: cols };
  }

  // grid → 源码行（表头 / 分隔行 / 数据行）。列数以表头为准，每行都补齐到同一列数。
  function tableGridToLines(grid) {
    const g = grid || {};
    const cols = Math.max(1, (g.header || []).length);
    const norm = function (cells) {
      const c = (cells || []).slice(0, cols);
      while (c.length < cols) c.push('');
      return c;
    };
    const out = [formatTableRow(norm(g.header))];
    out.push('| ' + tableSeparatorCells(cols, g.align).join(' | ') + ' |');
    (g.rows || []).forEach(function (r) { out.push(formatTableRow(norm(r))); });
    return out;
  }

  function cloneTableGrid(grid) {
    const g = grid || {};
    return {
      header: (g.header || []).slice(),
      rows: (g.rows || []).map(function (r) { return (r || []).slice(); }),
      align: (g.align || []).slice()
    };
  }

  // 对「编辑中」的 grid 应用一个操作，返回新 grid 与要聚焦的目标（新格子）。
  // 纯函数（只依赖入参），便于脱离浏览器断言「加行列后列数一致、删到最后一列/行会拒绝」。
  //   {type:'add-row', index} 在 index 之前插入一行（index = rows.length 即追加）
  //   {type:'del-row', index}
  //   {type:'add-col', index} 在 index 之前插入一列（index = cols 即追加到最右）
  //   {type:'del-col', index}
  //   {type:'set-cell', row: -1(表头) | 数据行下标, col, text}
  // 返回 { grid, focus: {row, col} | null, changed: bool, error: '' }
  function applyInsertTableOp(grid, op) {
    const g = cloneTableGrid(grid);
    const cols = Math.max(1, g.header.length);
    const o = op || {};
    const focus = function (row, col) {
      const maxCol = Math.max(1, g.header.length) - 1;
      return { row: row, col: Math.max(0, Math.min(col, maxCol)) };
    };
    if (o.type === 'set-cell') {
      const text = String(o.text == null ? '' : o.text).replace(/\r?\n/g, ' ');  // grid 里存的是「面板文字」，转义只在写源码时做
      if (o.row < 0) {
        if (o.col < 0 || o.col >= g.header.length) return { grid: g, focus: null, changed: false, error: '' };
        if (g.header[o.col] === text) return { grid: g, focus: null, changed: false, error: '' };
        g.header[o.col] = text;
      } else {
        if (!g.rows[o.row] || o.col < 0 || o.col >= cols) return { grid: g, focus: null, changed: false, error: '' };
        if (g.rows[o.row][o.col] === text) return { grid: g, focus: null, changed: false, error: '' };
        g.rows[o.row][o.col] = text;
      }
      return { grid: g, focus: null, changed: true, error: '' };
    }
    if (o.type === 'add-row') {
      const idx = Math.max(0, Math.min(o.index == null ? g.rows.length : o.index, g.rows.length));
      g.rows.splice(idx, 0, new Array(cols).fill(''));
      return { grid: g, focus: focus(idx, 0), changed: true, error: '' };
    }
    if (o.type === 'del-row') {
      if (g.rows.length <= 1) return { grid: g, focus: null, changed: false, error: '表格至少要保留一行数据行' };
      const idx = Math.max(0, Math.min(o.index == null ? g.rows.length - 1 : o.index, g.rows.length - 1));
      g.rows.splice(idx, 1);
      return { grid: g, focus: focus(Math.min(idx, g.rows.length - 1), 0), changed: true, error: '' };
    }
    if (o.type === 'add-col') {
      const idx = Math.max(0, Math.min(o.index == null ? cols : o.index, cols));
      g.header.splice(idx, 0, '');
      g.align.splice(idx, 0, '');
      g.rows.forEach(function (r) { r.splice(idx, 0, ''); });
      return { grid: g, focus: focus(0, idx), changed: true, error: '' };
    }
    if (o.type === 'del-col') {
      if (cols <= 1) return { grid: g, focus: null, changed: false, error: '表格至少要保留一列' };
      const idx = Math.max(0, Math.min(o.index == null ? cols - 1 : o.index, cols - 1));
      g.header.splice(idx, 1);
      g.align.splice(idx, 1);
      g.rows.forEach(function (r) { r.splice(idx, 1); });
      return { grid: g, focus: focus(0, Math.min(idx, g.header.length - 1)), changed: true, error: '' };
    }
    return { grid: g, focus: null, changed: false, error: '' };
  }

  // 新建表格的初始 grid（3 列 2 行，与 v1.1.32 的模板一致，只是不再让用户看源码）
  function blankTableGrid() {
    return {
      header: ['列 1', '列 2', '列 3'],
      rows: [['内容', '内容', '内容']],
      align: ['', '', '']
    };
  }

  function quoteTemplate(text) {
    return String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n').map(function (l) {
      const t = l.replace(/^\s*>\s?/, '');     // 用户自己写了 "> " 就不再重复加
      return t.trim() === '' ? '>' : '> ' + t;
    });
  }

  // 在当前处插入文本块 / 代码块 / 表格 / 注释块；ctx 由 makeInsertContext / resolveBlankInsertContext 提供
  function startInsertEditor(ctx, kind) {
    if (kind !== 'code' && kind !== 'table' && kind !== 'quote') kind = 'text';
    if (!ctx) {
      toast('无法确定插入位置');
      return;
    }
    if (state.currentText == null) {
      toast('请先打开文档');
      return;
    }
    if (isCodeFile(state.currentPath)) {
      toast('代码 / 配置文件不支持插入文本块');
      return;
    }
    // 已有插入框时先确认它再让用户重新选位置：直接覆盖会丢掉已输入的内容（静默数据丢失），
    // 而先落盘再继续则会重渲染 DOM，使本次的锚点元素失效、插入点算错
    if (activeInsertEditor) {
      activeInsertEditor.commit();
      toast('已确认上一处插入，请重新右键选择插入位置');
      return;
    }
    const body = document.getElementById('markdown-body');
    if (!body) return;

    hideInsertPreview();

    const wrap = document.createElement('div');
    wrap.className = 'insert-wrapper';

    const label = document.createElement('div');
    label.className = 'insert-label';
    label.textContent = insertKindLabel(kind);
    wrap.appendChild(label);

    let langInput = null;
    let indentCheck = null;
    if (kind === 'code') {
      const langRow = document.createElement('div');
      langRow.className = 'insert-lang-row';
      const langLabel = document.createElement('span');
      langLabel.className = 'insert-lang-label';
      langLabel.textContent = '语言';
      langInput = document.createElement('input');
      langInput.type = 'text';
      langInput.className = 'insert-lang-input';
      langInput.placeholder = '留空 = 不带语言标记';
      langInput.value = state.lastInsertLang || '';
      langInput.setAttribute('list', getInsertLangDatalist().id);
      langRow.appendChild(langLabel);
      langRow.appendChild(langInput);
      wrap.appendChild(langRow);
    }

    // 表格走「可视化编辑面板」：渲染后的表格外观 + 加行列按钮，**不出现任何 Markdown 源码**
    // （用户明确要求对用户隐藏源码）。其它三种仍用 textarea。
    let tableEditor = null;
    let textarea = null;
    if (kind === 'table') {
      tableEditor = buildInsertTableEditor(ctx, wrap);
    } else {
      textarea = document.createElement('textarea');
      textarea.className = 'insert-editor' + (kind === 'code' ? ' insert-code' : '');
      textarea.name = 'insert-editor';
      textarea.rows = 1;
      textarea.autocomplete = 'off';
      textarea.spellcheck = false;
      textarea.placeholder = kind === 'code'
        ? '输入代码…（Ctrl + Enter 确认，Esc 取消）'
        : kind === 'quote'
          ? '输入注释内容…（每行都会自动加上 "> "）'
          : '输入文本…（Ctrl + Enter 确认，Esc 取消）';
      wrap.appendChild(textarea);
    }

    // 「缩进一级」选项：插入时就决定这份内容是与上文平级、还是成为上一项的子内容。
    // 只有「插入点上方那一行是列表项」时才可用 —— 缩进的本质是被列表项的嵌套收集逻辑吸收：
    //   · 上方是普通段落 → 缩进是惰性的，渲染完全没变化；
    //   · 上方是围栏代码块 → 2 个空格会落进代码内容里，等于把源码改坏。
    // 不可用时置灰并写明原因，而不是让用户勾了却看不到任何效果。
    const indentRow = document.createElement('label');
    indentRow.className = 'insert-indent-row';
    indentCheck = document.createElement('input');
    indentCheck.type = 'checkbox';
    indentCheck.className = 'insert-indent-check';
    const indentText = document.createElement('span');
    indentText.className = 'insert-indent-label';
    if (listItemContainingLine(ctx.line - 1)) {
      indentCheck.title = '在这份内容前加 2 个空格，使它成为上一项的子内容';
      indentText.textContent = '⇧ 缩进一级（成为上一项的子内容）';
    } else {
      indentCheck.disabled = true;
      indentRow.classList.add('is-disabled');
      indentCheck.title = '插入点上方不是列表项，缩进不会产生子级；请改用列表项下方的「下方插入」';
      indentText.textContent = '⇧ 缩进一级（上方不是列表项，不可用）';
    }
    indentRow.appendChild(indentCheck);
    indentRow.appendChild(indentText);
    wrap.appendChild(indentRow);

    const footer = document.createElement('div');
    footer.className = 'insert-footer';
    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'btn btn-primary insert-ok';
    okBtn.textContent = '✓ 插入';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn insert-cancel';
    cancelBtn.textContent = '✕ 取消';
    footer.appendChild(cancelBtn);
    footer.appendChild(okBtn);
    wrap.appendChild(footer);

    // 一行起步：高度只由内容决定，输入换行即增高，删除即缩回
    function autoGrow() {
      if (!textarea) return;
      textarea.style.height = 'auto';
      textarea.style.height = textarea.scrollHeight + 'px';
    }
    if (textarea) textarea.addEventListener('input', autoGrow);

    // 挂到 DOM 的插入位置（插到锚点前 / 后），使编辑框视觉上就落在插入点
    if (ctx.anchorEl && ctx.anchorEl.isConnected && ctx.anchorEl.parentNode) {
      if (ctx.side === 'above') ctx.anchorEl.parentNode.insertBefore(wrap, ctx.anchorEl);
      else ctx.anchorEl.parentNode.insertBefore(wrap, ctx.anchorEl.nextSibling);
    } else {
      body.appendChild(wrap);
    }

    // 提前滚动，避免聚焦时视图跳动（与现有编辑器一致）
    wrap.scrollIntoView({ block: 'nearest' });
    const savedScroll = captureContentScroll();
    const focusEl = tableEditor ? tableEditor.firstInput() : textarea;
    try {
      if (focusEl) focusEl.focus({ preventScroll: true });
    } catch (e) {
      if (focusEl) focusEl.focus();
    }
    if (textarea) textarea.setSelectionRange(0, 0);
    restoreContentScroll(savedScroll);
    autoGrow();

    let finished = false;
    function cancel() {
      if (finished) return;
      finished = true;
      activeInsertEditor = null;
      popLayer('insert-editor');
      // 源码尚未改动，只需摘掉编辑框；不要重渲染，否则会丢掉当前滚动位置
      if (wrap.parentNode) wrap.remove();
    }

    function commit() {
      if (finished) return;
      finished = true;
      activeInsertEditor = null;
      popLayer('insert-editor');

      // 表格走可视化面板：源码在这一刻才由 grid 生成（用户全程没见过 Markdown）
      let raw;
      const newLines = [];
      if (kind === 'table') {
        if (tableEditor) tableEditor.flush();
        const grid = tableEditor ? tableEditor.getGrid() : blankTableGrid();
        tableGridToLines(grid).forEach(function (l) { newLines.push(l); });
        raw = newLines.join('\n');
      } else {
        raw = textarea.value.replace(/\r\n/g, '\n').replace(/\n+$/, '');
      }
      if (!raw.trim()) {
        if (wrap.parentNode) wrap.remove();
        toast('已取消：没有输入内容');
        return;
      }

      if (kind === 'code') {
        const rawLang = (langInput ? langInput.value : '').trim();
        state.lastInsertLang = rawLang;
        newLines.push('```' + normalizeFenceLang(rawLang));
        raw.split('\n').forEach(function (l) { newLines.push(l); });
        newLines.push('```');
      } else if (kind === 'quote') {
        // 注释块：逐行加 "> "（空行写成 ">"），连续行才会合并成一个 <blockquote>
        buildInsertContent(kind, raw).forEach(function (l) { newLines.push(l); });
      } else if (kind !== 'table') {
        raw.split('\n').forEach(function (l) { newLines.push(l); });
      }

      // 与原文件行尾保持一致（CRLF 文件里插入的行同样带 \r）
      const eol = /\r\n/.test(state.currentText) ? '\r' : '';
      const lines = state.currentText.split('\n');
      const at = Math.max(0, Math.min(ctx.line, lines.length));

      // 前后补空行：只在「插入内容会与相邻行粘成同一个块」时才补（见 computeInsertPadding）。
      // 插入列表项时两侧都不补，这样新项能接进原列表并继续缩进成子级；
      // 表格 / 注释块 / 围栏则相反，必须隔离（表格会把紧贴的正文行吃成表体行）。
      // 注意：补空行按「未缩进」的内容判断，空行本身不参与缩进。
      const pad = computeInsertPadding(!!ctx.insideBlock, at, lines, newLines, { kind: kind });
      const leadBlank = pad.lead;
      const trailBlank = pad.trail;

      const indentOne = !!(indentCheck && indentCheck.checked && !indentCheck.disabled);
      const insertLines = [];
      if (leadBlank) insertLines.push(eol);
      newLines.forEach(function (l) {
        // 一个层级 = 2 个空格；空行不加，避免留下行尾空白
        const body = indentOne && String(l).trim() !== '' ? '  ' + l : l;
        insertLines.push(body + eol);
      });
      if (trailBlank) insertLines.push(eol);

      lines.splice(at, 0, ...insertLines);
      // 补了前导空行时，真正的内容落在 at + 1，闪烁定位要用它
      const firstContentLine = at + (leadBlank ? 1 : 0);

      if (wrap.parentNode) wrap.remove();
      applySourceChange(lines.join('\n'));
      // 渲染完成后定位并闪烁提示新插入的块。
      // keepInView：插入点通常是用户当前正在看的位置，新块已可见时不要再滚动，
      // 否则会把整个页面推一下（旧行为用 block:'start' 把它顶到最上沿）。
      setTimeout(function () { scrollToSourceLine(firstContentLine, { keepInView: true }); }, 0);
      toast(insertDoneLabel(kind) + (indentOne ? '（已缩进一级）' : ''));
    }

    okBtn.addEventListener('click', function (e) {
      e.preventDefault();
      commit();
    });
    cancelBtn.addEventListener('click', function (e) {
      e.preventDefault();
      cancel();
    });
    if (textarea) {
      textarea.addEventListener('keydown', function (e) {
        // Esc 已并入 layerStack（v1.1.43）；这里只留 Ctrl/⌘+Enter 提交
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          commit();
        }
      });
    }
    if (tableEditor) {
      // 表格面板里 Ctrl+Enter 提交（单元格 input 自己的回车是「结束编辑」，见 buildInsertTableEditor）
      wrap.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          commit();
        }
      });
    }

    activeInsertEditor = { wrap: wrap, commit: commit, cancel: cancel };
    // v1.1.43 层栈：Esc 只关插入框这一层（提交 / 取消仍走上面的显式出口）
    pushLayer('insert-editor', cancel);
  }

  // 点击插入编辑框外部即确认（框内点击：语言输入框 / 按钮 / 文本区都不提交）
  // 只认左键：右键是「打开插入菜单」，若在此提交会把刚输入的内容意外落盘
  document.addEventListener('mousedown', function (e) {
    if (!activeInsertEditor || e.button !== 0) return;
    if (e.target.closest && e.target.closest('.insert-wrapper')) return;
    activeInsertEditor.commit();
  });

  function undoLastEdit() {
    if (!state.undoStack.length) {
      toast('没有可撤销的改动');
      return;
    }
    const previous = state.undoStack.pop();
    state.currentText = previous;
    writeCurrentTextToDisk(previous).then(function (result) {
      renderMarkdown(previous);
      if (result === 'disk') toast('已撤销上一条改动（已写回磁盘）');
      else if (result === 'cache') toast('已撤销上一条改动（已更新浏览器缓存）');
      else toast('已撤销（仅内存）');
    });
  }

  function copyTextToClipboard(text, okMessage) {
    const doneMessage = okMessage || '已复制';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast(doneMessage);
      }).catch(function () {
        toast('复制失败');
      });
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        toast(doneMessage);
      } catch (e) {
        toast('复制失败');
      }
      document.body.removeChild(ta);
    }
  }

  // ============================================================
  // 文档列表右键菜单 / 重命名（v1.1.38）
  // 这一组都在 IIFE 顶层：菜单摆放被正文菜单与文档列表菜单**共用**，
  // HTML 生成 / 重命名校验 / 弹层则被 bindSidebarMenuEvents 与 renameFile 两处调用 ——
  // 留在某个 bindXxxEvents() 内部就是 §6.13 那类「有声明但对调用方不可见」的隐患。
  // ============================================================

  // 把菜单完整约束在视口内。
  //
  // 为什么必须按「实测高度」而不是写死常数：
  //   菜单高度随内容变化（是否代码块→多一项「更改类型」、是否可缩进、是否有删除项），
  //   最多约 200px。以前写死 `window.innerHeight - 120` 是按早期 3 项菜单估的，
  //   后来加了「缩进」二级菜单和「删除」项，菜单变高，
  //   **在文档靠下的位置右键时，底部的「删除」就会被窗口下沿裁掉**（用户报告的 bug）。
  //   所以这里改为：菜单插入 DOM 后量真实高度，再决定上/下摆放。
  //
  // 摆放规则（与系统右键菜单一致）：
  //   1. 默认在光标下方展开（top = y）；
  //   2. 下方放不下就整体上移，让菜单底边贴住视口底部；
  //   3. 上移后若顶边越过视口（菜单比视口还高），则夹到 0，保证至少能看到顶部；
  //   4. 横向同理：右边放不下就左移，左移到 0 为止。
  function clampMenuIntoViewport(menu, x, y) {
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    const margin = 8;                       // 与视口边缘留一点缝，避免贴死
    const h = rect.height || 0;
    const w = rect.width || 0;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // 纵向：优先在光标下方；放不下就上移贴底；菜单过高时夹到顶部
    let top = y;
    if (h && y + h + margin > vh) top = vh - h - margin;
    if (top < margin) top = margin;

    // 横向：优先在光标右侧；放不下就左移；仍放不下就贴左边
    let left = x;
    if (w && x + w + margin > vw) left = x - w;   // 翻到光标左侧（与系统右键菜单一致）
    if (left + w + margin > vw) left = vw - w - margin;
    if (left < margin) left = margin;

    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }

  // 名字的**形状**校验（纯函数：只依赖入参，可在 Node 里直接断言，不用开浏览器）。
  // 重命名与新建共用这一段，但撞名口径不同（重命名里同名 = 「没有变化」，新建里 = 「已存在」），
  // 所以撞名判断留在两个上层函数里，这里只判「这个名字能不能当文件名」。
  // 返回 { ok, name, error }：name 是**夹掉首尾空白后**的成品名，
  // 上层必须用它写回（" a.md" 与 "a.md" 在磁盘上是两个文件，不能让用户无意中造出来）。
  //
  // 为什么必须在弹层里「输入即校验」：失败只在 toast 里说一句，用户得反复试；
  // 而磁盘层面对非法名只会抛一个看不懂的 DOMException。
  function validateEntryNameShape(rawName) {
    const raw = String(rawName == null ? '' : rawName);
    const name = raw.replace(/^\s+|\s+$/g, '');
    if (!name) return { ok: false, name: '', error: '文件名不能为空' };
    // 反斜杠用 fromCharCode 表示：存盘时写成字面量极易被工具链吃掉一层转义
    if (name.indexOf('/') >= 0 || name.indexOf(String.fromCharCode(92)) >= 0) {
      return { ok: false, name: '', error: '文件名不能包含路径分隔符（斜杠或反斜杠）' };
    }
    if (/^\.+$/.test(name)) {
      return { ok: false, name: '', error: '不能使用「.」或「..」作为文件名' };
    }
    // 以下是 Chromium / Windows 都会直接拒绝的字符（Windows 还拒绝结尾的点与空格）
    if (/[<>:"|?*\u0000-\u001f]/.test(name) || /[. ]$/.test(name)) {
      return { ok: false, name: '', error: '文件名不能包含 < > : " | ? * 等字符，也不能以点或空格结尾' };
    }
    return { ok: true, name: name, error: '' };
  }

  // 重命名名字校验（形状规则 + 「没变化」+ 目标路径撞列表）。
  // 返回 { ok, name, newPath, error }。
  function validateRenameName(rawName, item, files) {
    const shape = validateEntryNameShape(rawName);
    if (!shape.ok) return { ok: false, name: '', newPath: '', error: shape.error };
    const name = shape.name;
    const oldName = item && item.name ? item.name : '';
    if (name === oldName) {
      return { ok: false, name: '', newPath: '', error: '文件名没有变化' };
    }
    const oldPath = item && item.path ? item.path : oldName;
    // 路径一律走 trimDirPath / parentDirOf / joinDirName：手写切片会拼出 'notes//a.md'
    const newPath = joinDirName(parentDirOf(oldPath), name);
    const list = Array.isArray(files) ? files : [];
    const clash = list.some(function (f) { return f && f !== item && f.path === newPath; });
    if (clash) return { ok: false, name: '', newPath: '', error: '同目录下已有同名文件' };
    return { ok: true, name: name, newPath: newPath, error: '' };
  }

  // 新建文档 / 文件夹的名字校验（纯函数）。
  // 与重命名共用形状规则，撞名口径更严：同名**文件**、同名**显式文件夹**、
  // 以及「由文件路径隐含出来的目录」都算撞 —— 否则树上会出现两个同名节点。
  // opts: { dir, kind: 'file'|'folder', files, folders }
  function validateCreateName(rawName, opts) {
    const o = opts || {};
    const shape = validateEntryNameShape(rawName);
    if (!shape.ok) return { ok: false, name: '', path: '', error: shape.error };
    const path = joinDirName(trimDirPath(o.dir), shape.name);
    const files = Array.isArray(o.files) ? o.files : [];
    const folders = Array.isArray(o.folders) ? o.folders : [];

    const takenDirs = new Set();
    folders.forEach(function (d) { if (d) takenDirs.add(trimDirPath(d)); });
    files.forEach(function (f) {
      if (!f || !f.path) return;
      const parts = String(f.path).split('/');
      parts.pop();
      let acc = '';
      parts.forEach(function (p) {
        acc = acc ? acc + '/' + p : p;
        takenDirs.add(acc);
      });
    });

    const clash = files.some(function (f) { return f && f.path === path; }) || takenDirs.has(path);
    if (clash) return { ok: false, name: '', path: '', error: '该目录下已有同名的文件或文件夹' };
    return { ok: true, name: shape.name, path: path, error: '' };
  }

  // 菜单条目的统一写法。禁用态**必须留在菜单里**并给出 title 写明原因
  // （与 §6.4「缩进口宁可显示一个置灰项，也不要让功能消失」同一条道理）。
  function menuItemHtml(id, label, disabled, title) {
    const attrTitle = title ? ' title="' + escapeHtml(title).replace(/"/g, '&quot;') + '"' : '';
    return '<button id="' + id + '" class="context-menu-item"' +
      (disabled ? ' disabled' : '') + attrTitle + '>' + label + '</button>';
  }

  // 分组拼接：空组直接省略 → 永远不会出现「两条分隔线相邻」或「开头 / 结尾的孤立分隔线」。
  function joinMenuGroups(groups) {
    const used = groups.filter(function (g) { return !!g; });
    return {
      html: used.join('<div class="context-menu-sep"></div>'),
      hasAny: used.length > 0
    };
  }

  // 文档列表右键菜单的 HTML（纯函数，便于脱离浏览器验证结构）。
  //
  // 每件事一个**独立布尔**（§6.10 的教训）：关掉「复制文件路径」不许连带把「重命名」也关掉。
  //   opts.canCopyPath       复制该文件的路径（拿不到 path 时传 false，不渲染而不是渲染后点不动）
  //   opts.copyPathLabel     复制项的**文案**（v1.1.47：设了工作区根路径 = 复制绝对路径，
  //                          未设置 = 仍复制相对路径并在文案里写明，见 BUG.md BUG-01）。
  //                          文案是独立字符串参数、不是布尔（§6.10：一个布尔只表达一件事），
  //                          且必须经 escapeHtml —— 它会被拼进 innerHTML。
  //   opts.canRename         重命名
  //   opts.canRemoveFromList 从列表移除
  //   opts.canCreate         是否渲染「新建文档 / 新建文件夹」这一组（没打开目录 = false，整组不出现）
  //   opts.canMove           是否渲染「移动到…」（同上）
  //   opts.createDenied      渲染但置灰（快照模式：能力不足，不是「没有这个功能」）
  //   opts.moveDenied        同上，针对「移动到…」
  //   opts.deniedTitle       置灰原因（写进 title，必须讲清「为什么不能」）
  // 分组顺序：新建 → 复制/重命名 → 移动到… → 从列表移除（危险项固定最末并隔开）。
  function buildFileMenuHtml(opts) {
    const o = opts || {};
    const deniedTitle = o.deniedTitle || '';
    const createHtml = o.canCreate
      ? menuItemHtml('ctx-new-doc', '📄 新建文档', !!o.createDenied, o.createDenied ? deniedTitle : '') +
        menuItemHtml('ctx-new-folder', '📁 新建文件夹', !!o.createDenied, o.createDenied ? deniedTitle : '')
      : '';
    const copyHtml = o.canCopyPath
      ? menuItemHtml('ctx-copy-path', escapeHtml(o.copyPathLabel || '📋 复制文件路径'))
      : '';
    const renameHtml = o.canRename
      ? '<button id="ctx-rename" class="context-menu-item">✏️ 重命名</button>'
      : '';
    const moveHtml = o.canMove
      ? menuItemHtml('ctx-move', '📦 移动到…', !!o.moveDenied, o.moveDenied ? deniedTitle : '')
      : '';
    // 删除（v1.1.42）与「从列表移除」是**两件事**，各有独立布尔（§6.10）：
    //   · 删除到回收站 = 真的动磁盘（移到 .trash/），快照模式下不可用 → 置灰；
    //   · 从列表移除 = 只改内存列表（文件仍在磁盘上），任何模式都能用。
    // 用同一个布尔串起来会造成「A 功能被关掉，B 功能跟着消失」那类难反推的 bug。
    const trashHtml = o.canTrash
      ? menuItemHtml('ctx-trash', '🗑️ 删除到回收站', !!o.trashDenied, o.trashDenied ? deniedTitle : '')
      : '';
    const removeHtml = o.canRemoveFromList
      ? '<button id="ctx-remove" class="context-menu-item ctx-danger">🗑️ 从列表移除</button>'
      : '';
    return joinMenuGroups([createHtml, copyHtml + renameHtml, moveHtml, trashHtml + removeHtml]);
  }

  // 目录项的右键菜单：只有「在这个目录下新建」与「把这个目录里的文件移走」——
  // 目录本身不支持重命名 / 从列表移除（那是 v1.1.39 之后的事），所以那几组恒空。
  function buildFolderMenuHtml(opts) {
    const o = opts || {};
    const deniedTitle = o.deniedTitle || '';
    const createHtml = o.canCreate
      ? menuItemHtml('ctx-new-doc', '📄 新建文档', !!o.createDenied, o.createDenied ? deniedTitle : '') +
        menuItemHtml('ctx-new-folder', '📁 新建文件夹', !!o.createDenied, o.createDenied ? deniedTitle : '')
      : '';
    return joinMenuGroups([createHtml]);
  }

  // 重命名弹层（替代 window.prompt）。结构与 showCodeLangPicker 一致：
  // mask + panel + header/body/footer，role="dialog" / aria-modal，输入框预填并全选。
  // 取消语义是 callback(null) 之外什么都不做 —— 和原生 prompt 的「取消」一致。
  // Esc 由 layerStack 统一分发（v1.1.43）：本层入栈后只关自己，一次 Esc 只影响最上面一层。
  // 名字保留 isRenameOpen（既有调用点的契约），语义已扩成「任意输入弹层是否打开」：
  // 重命名 / 新建文档 / 新建文件夹 / 移动到… 共用同一层。
  let promptDialogOpen = false;

  // 注意保持「多行写法」：tools/scope_check.js 靠「缩进相同的单独一行 }」闭合函数区间，
  // 写成单行 `function foo() { … }` 会让它的区间一直吞到下一个 `  }`，
  // 把后面几个顶层函数误判成「嵌套在它内部」。
  function isRenameOpen() {
    return promptDialogOpen;
  }

  // 工作区根路径的校验（v1.1.47）：空 = 允许（「清除」是合法操作，不能让用户只能改不能删）。
  // rootDialogMode: 'set' | 'clear'。
  function validateWorkspaceRoot(raw) {
    const value = normalizeWorkspaceRoot(raw);
    return { ok: true, name: value, error: '' };
  }

  // 记录用户「已经提供过根路径 / 主动选择暂不提供」：两个入口都只问一次，
  // 否则每打开一次文件夹就弹一次，变成新的打扰。
  let workspaceRootAsked = false;
  function markWorkspaceRootAsked() {
    workspaceRootAsked = true;
    try {
      localStorage.setItem('markdown-viewer-workspace-root-asked', '1');
    } catch (e) { /* ignore */ }
  }
  function hasWorkspaceRootBeenAsked() {
    if (workspaceRootAsked) return true;
    try {
      return localStorage.getItem('markdown-viewer-workspace-root-asked') === '1';
    } catch (e) {
      return false;
    }
  }

  // 「设置工作区根路径」弹层（v1.1.47，BUG.md BUG-01）。
  // 三个入口共用：打开文件夹成功后、设定默认目录时、设置抽屉的「修改」按钮。
  // onDone(value) 只在确认时调用；取消什么都不做（**不阻断**调用方后续流程，见 §6.14 口径）。
  function showWorkspaceRootDialog(opts, onDone) {
    const o = opts || {};
    const shell = buildDialogShell({
      label: '设置工作区根路径',
      title: o.title || '设置工作区根路径',
      okLabel: o.okLabel || '保存',
      onClose: function (value) {
        if (typeof onDone === 'function') onDone(value);
      }
    });
    if (!shell) return null;

    const label = document.createElement('label');
    label.className = 'rename-label';
    label.setAttribute('for', 'rename-input');
    label.textContent = '工作区根目录的系统绝对路径';
    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'rename-input';
    input.className = 'rename-input';
    input.value = state.workspaceRoot || '';
    input.setAttribute('placeholder', o.placeholder || '例如 D:\\notes 或 /home/me/notes');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('spellcheck', 'false');
    shell.body.appendChild(label);
    // 输入框 + 「📁 选择目录」放在同一行（.inline-row 就是抽屉里那套 flex 度量）：
    // 手输框**保留**为兜底（没有本地服务器 / 缺 zenity 的机器只能手输，§6.4 口径）。
    const row = document.createElement('div');
    row.className = 'inline-row';
    row.appendChild(input);
    const pickBtn = document.createElement('button');
    pickBtn.type = 'button';
    pickBtn.id = 'btn-rename-pick-dir';
    pickBtn.className = 'btn';
    pickBtn.textContent = '📁 选择目录';
    row.appendChild(pickBtn);
    shell.body.appendChild(row);
    const extra = document.createElement('div');
    extra.className = 'rename-hint';
    extra.textContent = '点「📁 选择目录」可以由本地服务器弹出系统文件夹对话框直接取路径；' +
      '浏览器出于隐私不暴露所选文件夹的系统路径，所以也可以手动填写或粘贴。' +
      '它只保存在本机浏览器里，用于「复制文件路径」时拼出绝对路径。';
    shell.body.appendChild(extra);

    function sync() {
      const res = validateWorkspaceRoot(String(input.value == null ? '' : input.value));
      shell.okBtn.disabled = !res.ok;
      const blank = !String(input.value == null ? '' : input.value).replace(/\s+/g, '');
      shell.hint.textContent = res.ok
        ? (blank ? '留空 = 清除（继续复制工作区相对路径）' : '保存后：复制文件路径 = ' + workspaceAbsolutePath(res.name, 'a.md'))
        : res.error;
      shell.hint.classList.toggle('is-error', !res.ok);
      return res;
    }
    function submit() {
      const res = sync();
      if (!res.ok) return;
      shell.close(res.name);
    }
    input.addEventListener('input', sync);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    });
    shell.okBtn.addEventListener('click', submit);
    // 选中目录 = 直接作为根路径（回填 + 提交，一次点击完成 —— 用户要的就是「当前这个文件夹」）。
    // 取消 / 失败时**不动输入框里的值**，并把原因写在按钮旁（弹层仍开着可重试或手改）。
    pickBtn.addEventListener('click', function () {
      runWorkspaceRootPick(pickBtn, function (path) {
        input.value = path;
        sync();
        submit();
      });
    });
    markWorkspacePickButton(pickBtn, '📁 选择目录');
    sync();
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    if (typeof input.select === 'function') input.select();
    return shell.mask;
  }

  // 系统目录选择按钮的**统一**外观与可用性（抽屉 / 弹层两处共用，别各写一份）：
  //   · 没有本地服务器（file://）时置灰，并用 title 讲清原因 —— 宁可显示置灰入口，
  //     也不要让功能悄悄消失（§6.4）；
  //   · 有服务器时恢复可用并清掉那条原因。
  function markWorkspacePickButton(button, label) {
    if (!button) return;
    if (typeof label === 'string') button.dataset.idleLabel = label;
    const text = button.dataset.idleLabel || button.textContent || '';
    button.textContent = text;
    const available = workspacePickerAvailable();
    button.disabled = !available;
    button.title = available
      ? '用系统文件夹对话框选择（由本地服务器 serve.py 弹出）'
      : '需要本地服务器才能弹系统对话框：请用 python serve.py 打开本页，或直接手动填写路径';
    return available;
  }

  // 点「📁 选择目录…」的唯一实现（抽屉 / 弹层共用）：
  // 禁用按钮 → 请求服务器弹框 → 成功交回 onPicked(path)；取消静默；失败只 toast 原因。
  // **永不抛错、永不阻断调用方流程** —— 弹窗失败最多让人回去手输（§6.27 同款口径）。
  function runWorkspaceRootPick(button, onPicked) {
    if (!workspacePickerAvailable()) {
      toast(describeWorkspacePickFailure('file-protocol').message);
      return false;
    }
    const btn = button || null;
    const idleLabel = btn ? (btn.dataset.idleLabel || btn.textContent || '') : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ 等待选择…';
    }
    const restore = function () {
      if (!btn) return;
      btn.textContent = idleLabel;
      // 恢复时重新按「有没有服务器」判可用性，别无条件 enable
      markWorkspacePickButton(btn, idleLabel);
    };
    toast('已请求系统文件夹对话框，请在弹窗中选择目录（取消不影响已保存的值）');
    requestWorkspaceRootPick({}).then(function (res) {
      restore();
      if (res.ok) {
        if (typeof onPicked === 'function') onPicked(res.path);
        return;
      }
      // 用户取消：什么都不改，也不打扰（取消是合法操作，不是错误）
      if (res.reason === 'cancelled') return;
      toast(res.message);
    }, function () {
      restore();
    });
    return true;
  }

  // 「要不要问一次根路径」的决策点（唯一）：用户已经提供过或明确跳过一次就不再问；
  // 已有根路径时也不问（只在设置抽屉里给「修改」入口）。
  // 返回 true 表示这次弹了询问层；调用方据此**不**等待它的结果（打开目录流程先继续）。
  function askWorkspaceRootOnce(onDone) {
    if (state.workspaceRoot || hasWorkspaceRootBeenAsked()) return false;
    showWorkspaceRootDialog({}, function (value) {
      markWorkspaceRootAsked();
      const saved = saveWorkspaceRoot(value);
      if (saved) toast('已记录工作区根路径，复制文件路径将得到系统绝对路径');
      else toast('未设置工作区根路径：复制文件路径仍是工作区相对路径');
      if (typeof onDone === 'function') onDone(saved);
    });
    return true;
  }

  // 弹层骨架（重命名 / 新建 / 移动到… 三处共用）：mask + panel + header/body/footer，
  // role="dialog" / aria-modal。关闭逻辑只写这一份 —— Esc / ✕ / 取消 / 点遮罩空白处。
  //
  // Esc 由 layerStack 分发（v1.1.43）：本层入栈后一次 Esc 只关它自己，不会连带抽屉/灯箱。
  // 同一时刻只允许一层（已开着直接返回 null），避免两个弹层叠在一起抢 Esc。
  // 返回 { mask, body, hint, okBtn, cancelBtn, close }；cfg.onClose(value) 只在确认时收到值。
  function buildDialogShell(cfg) {
    const c = cfg || {};
    if (promptDialogOpen) return null;

    const mask = document.createElement('div');
    mask.className = 'rename-mask';

    const panel = document.createElement('div');
    panel.className = 'rename-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', c.label || '对话框');

    const header = document.createElement('div');
    header.className = 'rename-header';
    const title = document.createElement('h2');
    title.className = 'rename-title';
    title.textContent = c.title || '';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'rename-close';
    closeBtn.setAttribute('aria-label', '关闭');
    closeBtn.textContent = '✕';
    header.appendChild(title);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'rename-body';

    const footer = document.createElement('div');
    footer.className = 'rename-footer';
    // 提示行同时承担「校验错误」与「这次会发生什么」：错误时是红字原因，
    // 合法时说明会改磁盘还是只改列表 —— 能力边界必须提前讲清（§6.14）。
    const hint = document.createElement('div');
    hint.className = 'rename-hint';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = '取消';
    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'btn btn-primary rename-ok';
    okBtn.textContent = c.okLabel || '确定';
    footer.appendChild(hint);
    footer.appendChild(cancelBtn);
    footer.appendChild(okBtn);

    panel.appendChild(header);
    panel.appendChild(body);
    panel.appendChild(footer);
    mask.appendChild(panel);

    promptDialogOpen = true;

    let done = false;
    function close(value) {
      if (done) return;
      done = true;
      promptDialogOpen = false;
      // v1.1.43：Esc 的唯一入口已移到 layerStack，这里只负责退栈（不再有私有监听）
      popLayer('prompt-dialog');
      if (mask.parentNode) mask.parentNode.removeChild(mask);
      // 只有确认（非 null）才回调：'' 是合法值（移动到根目录），不能当成「取消」
      if (value != null && typeof c.onClose === 'function') c.onClose(value);
    }

    cancelBtn.addEventListener('click', function () { close(null); });
    closeBtn.addEventListener('click', function () { close(null); });
    mask.addEventListener('click', function (e) { if (e.target === mask) close(null); });
    document.body.appendChild(mask);
    pushLayer('prompt-dialog', function () { close(null); });

    return { mask: mask, body: body, hint: hint, okBtn: okBtn, cancelBtn: cancelBtn, close: close };
  }

  // 单行输入弹层。opts:
  //   title / label / okLabel / value / placeholder / emptyHint / hint / dialogLabel
  //   validate(raw) → { ok, name, error }   合法时才允许确认
  // onConfirm(name) 只在确认且合法时调用；取消什么都不做（与原生 prompt 一致）。
  function showPromptDialog(opts, onConfirm) {
    const o = opts || {};
    const shell = buildDialogShell({
      label: o.dialogLabel || o.title || '输入',
      title: o.title || '',
      okLabel: o.okLabel || '确定',
      onClose: function (value) {
        if (typeof onConfirm === 'function') onConfirm(value);
      }
    });
    if (!shell) return null;

    const label = document.createElement('label');
    label.className = 'rename-label';
    label.setAttribute('for', 'rename-input');
    label.textContent = o.label || '名称';
    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'rename-input';
    input.className = 'rename-input';
    input.value = o.value == null ? '' : String(o.value);
    if (o.placeholder) input.setAttribute('placeholder', o.placeholder);
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('spellcheck', 'false');
    shell.body.appendChild(label);
    shell.body.appendChild(input);

    function sync() {
      const raw = String(input.value == null ? '' : input.value);
      const res = typeof o.validate === 'function' ? o.validate(raw) : { ok: true, name: raw, error: '' };
      shell.okBtn.disabled = !res.ok;
      const blank = !raw.replace(/^\s+|\s+$/g, '');
      if (!res.ok && blank && o.emptyHint) {
        // 刚打开就空着不算「错误」：别一上来就红字，先说清这里要填什么
        shell.hint.textContent = o.emptyHint;
        shell.hint.classList.remove('is-error');
      } else {
        shell.hint.textContent = res.ok ? (o.hint || '') : res.error;
        shell.hint.classList.toggle('is-error', !res.ok);
      }
      return res;
    }

    function submit() {
      const res = sync();
      if (!res.ok) return;
      shell.close(res.name);
    }

    input.addEventListener('input', sync);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    });
    shell.okBtn.addEventListener('click', submit);

    sync();   // 初始态：名字没改 → 确认按钮置灰并说明原因
    try {
      input.focus({ preventScroll: true });
    } catch (e) {
      input.focus();
    }
    if (typeof input.select === 'function') input.select();
    return shell.mask;
  }

  // 重命名：薄壳，只把「校验函数 / 文案」喂给 showPromptDialog（校验口径只有一处）。
  function showRenameDialog(item, onConfirm) {
    if (!item) return null;
    return showPromptDialog({
      dialogLabel: '重命名文件',
      title: '重命名文件',
      label: '新文件名',
      okLabel: '重命名',
      value: item.name || '',
      hint: state.dirReadOnly
        ? '快照模式：只会改列表名，磁盘文件名不变'
        : '将同时修改磁盘上的文件名（内容逐字节不变）',
      validate: function (raw) { return validateRenameName(raw, item, state.files); }
    }, onConfirm);
  }

  // 新建文档 / 新建文件夹（kind: 'file' | 'folder'）—— 目标目录在标题与提示里点明，
  // 否则用户分不清「新建到哪一层」（右键目录项与右键空白处走的是同一个弹层）。
  function showCreateDialog(kind, dir, onConfirm) {
    const isFolder = kind === 'folder';
    const targetDir = trimDirPath(dir);
    const dirLabel = targetDir || '根目录';
    return showPromptDialog({
      dialogLabel: isFolder ? '新建文件夹' : '新建文档',
      title: (isFolder ? '新建文件夹' : '新建文档') + '：' + dirLabel,
      label: isFolder ? '文件夹名' : '文件名',
      okLabel: '创建',
      value: '',
      placeholder: isFolder ? '例如 notes' : '例如 备忘.md',
      emptyHint: '输入名字后即可创建（会真正写入磁盘）',
      hint: '将在「' + dirLabel + '」下创建',
      validate: function (raw) {
        return validateCreateName(raw, {
          dir: targetDir,
          kind: kind,
          files: state.files,
          folders: state.folders
        });
      }
    }, onConfirm);
  }

  // 移动到…：目标目录用下拉选（不另开一层选择器）。
  // 候选 = 根目录 + 所有已知目录，**排除文件当前所在目录**（移到原地是无意义操作）。
  function showMoveDialog(item, onConfirm) {
    if (!item) return null;
    const fromDir = parentDirOf(item.path);
    const candidates = [''].concat(listWorkspaceDirs()).filter(function (d) {
      return trimDirPath(d) !== fromDir;
    });
    const shell = buildDialogShell({
      label: '移动文件',
      title: '移动「' + (item.name || '') + '」',
      okLabel: '移动',
      onClose: function (value) {
        if (typeof onConfirm === 'function') onConfirm(value);
      }
    });
    if (!shell) return null;

    const label = document.createElement('label');
    label.className = 'rename-label';
    label.setAttribute('for', 'move-target');
    label.textContent = '目标目录';
    const select = document.createElement('select');
    select.id = 'move-target';
    select.className = 'rename-input';
    candidates.forEach(function (d) {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d || '根目录';
      select.appendChild(opt);
    });
    shell.body.appendChild(label);
    shell.body.appendChild(select);

    function sync() {
      const target = String(select.value == null ? '' : select.value);
      const blocked = state.dirReadOnly || candidates.length === 0 || target === fromDir;
      shell.okBtn.disabled = blocked;
      if (state.dirReadOnly) {
        shell.hint.textContent = '快照模式无法移动：请用「打开文件夹」重新授权';
      } else if (!candidates.length) {
        shell.hint.textContent = '没有其它目录可以移动';
      } else {
        shell.hint.textContent = '将移动到「' + (target || '根目录') + '」（内容逐字节不变）';
      }
      shell.hint.classList.toggle('is-error', blocked);
      return { ok: !blocked, target: target };
    }

    function submit() {
      const res = sync();
      if (!res.ok) return;
      shell.close(res.target);
    }

    select.addEventListener('change', sync);
    shell.okBtn.addEventListener('click', submit);
    sync();
    try {
      select.focus({ preventScroll: true });
    } catch (e) {
      select.focus();
    }
    return shell.mask;
  }
