  function initMarkdown() {
    // 统一使用内置 Markdown 渲染器，避免旧缓存中的 CDN 脚本干扰
    md = { render: builtinMarkdown };
  }

  function miniMarkdown(text) {
    // 极简回退：CDN 加载失败时也能看纯文本结构
    const escaped = escapeHtml(text);
    return '<pre>' + escaped + '</pre>';
  }

  // ---------- 原生 HTML 图片支持 ----------
  function extractHtmlImages(text) {
    const images = [];
    const replaced = String(text || '').replace(/<img\b[^>]*>/gi, function (match) {
      const token = '%%%MD_IMAGE_' + images.length + '%%%';
      images.push(match);
      return token;
    });
    return { text: replaced, images: images };
  }

  function resolveImageSrc(src) {
    if (!src) return src;
    if (/^(https?:|data:|blob:|\/)/i.test(src)) return src;
    let srcPath = src;
    try {
      srcPath = decodeURIComponent(src);
    } catch (e) {
      // 原样使用
    }
    const currentPath = state.currentPath || '';
    const baseDir = currentPath.indexOf('/') >= 0 ? currentPath.replace(/[^/]*$/, '') : '';
    const combined = baseDir + srcPath;
    const parts = combined.split('/');
    const stack = [];
    parts.forEach(function (part) {
      if (part === '' || part === '.') return;
      if (part === '..') {
        if (stack.length) stack.pop();
      } else {
        stack.push(part);
      }
    });
    const normalized = stack.join('/');
    if (state.imageMap[normalized]) return state.imageMap[normalized];
    return src;
  }

  function restoreHtmlImages_broken(container, images) {
    images.forEach(function (imgHtml, idx) {
      const token = '%%%MD_IMAGE_' + idx + '%%%';
      const srcMatch = imgHtml.match(/\bsrc\s*=\s*["']([^"']*)["']/i);
      let finalHtml = imgHtml;
      if (srcMatch) {
        const resolved = resolveImageSrc(srcMatch[1]);
        {


  // ---------- 工作区内部跳转 ----------
  
    return String(text || '').toLowerCase().trim()
      .replace(/[^\w\u4e00-\u9fa5\s-]/g, '')
      .replace(/\s+/g, '-');
  }

  function resolveWorkspacePath(href) {
    let decoded = href;
    try {
      decoded = decodeURIComponent(href);
    } catch (e) {
      // 原样使用
    }
    const currentPath = state.currentPath || '';
    const baseDir = currentPath.indexOf('/') >= 0 ? currentPath.replace(/[^/]*$/, '') : '';
    const combined = baseDir + decoded;
    const parts = combined.split('/');
    const stack = [];
    parts.forEach(function (part) {
      if (part === '' || part === '.') return;
      if (part === '..') {
        if (stack.length) stack.pop();
      } else {
        stack.push(part);
      }
    });
    return stack.join('/');
  }

  function scrollToAnchor(anchor) {
    if (!anchor) return;
    const el = document.getElementById(anchor);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

        finalHtml = imgHtml.replace(srcMatch[0], 'src="' + resolved.replace(/"/g, '&quot;') + '"');
      }
      container.innerHTML = container.innerHTML.split(token).join(finalHtml);
    });
  }

  function restoreHtmlImages(container, images) {
    images.forEach(function (imgHtml, idx) {
      const token = '%%%MD_IMAGE_' + idx + '%%%';
      const srcMatch = imgHtml.match(/\bsrc\s*=\s*["']([^"']*)["']/i);
      let finalHtml = imgHtml;
      if (srcMatch) {
        const resolved = resolveImageSrc(srcMatch[1]);
        finalHtml = imgHtml.replace(srcMatch[0], 'src="' + resolved.replace(/"/g, '&quot;') + '"');
      }
      container.innerHTML = container.innerHTML.split(token).join(finalHtml);
    });
  }



  // 统一对正文中的代码块做高亮（Markdown 围栏与代码文件共用）
  function highlightPreBlocks(container) {
    container.querySelectorAll('pre code').forEach(function (block) {
      const langMatch = block.className.match(/language-([\w-]+)/);
      const lang = langMatch ? langMatch[1] : '';
      block.classList.add('hljs');
      block.innerHTML = highlightCode(block.textContent, lang);
    });
    // 工具条挂在这里：Markdown 围栏与「整份代码文件」两条渲染路径唯一的共同收口
    //（renderMarkdown 的两个分支都会调它），只在一处挂就不可能漏掉一条。
    installCodeToolbars(container);
  }

  // ---------- 代码块工具条（v1.1.40）：复制 / 语言徽标 / 折行切换 ----------
  //
  // 为什么工具条是 <pre> 的**第一个子节点**（普通流，位于 code 之上）：
  //   1) 不能包 wrapper：正文块的识别（右键菜单 / 编辑 / 删除 / 插入锚点）靠
  //      「沿 parentNode 找 #markdown-body 的直接子节点」+ pre 上的
  //      data-source-line~data-source-end（§6.20）。包一层后「块」变成 wrapper(DIV)，
  //      这些全部失效；
  //   2) 也不能绝对定位浮在右上角：pre 是 position:relative + overflow:auto，
  //      浮层只能挤在 code 的 padding 里，高度不够就压住首行代码（hover 更明显）。
  //      放进普通流后代码首行永远在工具条下方，任何状态下都压不住首行。
  //   pre 的属性一个都不动 —— data-source-* 是插入 / 编辑 / 删除的唯一锚点。
  //
  // 工具条文字不进 <code>：复制一律读 code.textContent，
  // 高亮 span 不影响取文，工具条自己的标签也不会被抄进去。
  function codeToolbarLangLabel(codeEl) {
    const cls = (codeEl && codeEl.className) || '';
    const m = /(?:^|\s)language-([\w-]+)(?:\s|$)/.exec(cls);
    const raw = m ? m[1] : '';
    // 与渲染时的归一同口径（如 Plain Text → text）；没有标记就如实说没有
    return normalizeFenceLang(raw) || '无语言标记';
  }

  function syncCodeToolbarWrapBtn(btn) {
    if (!btn) return;
    const on = state.settings.codeWrap !== false;
    btn.textContent = on ? '⇄ 折行：开' : '⇄ 折行：关';
    // 去掉 is-on 强调态（v1.1.41）：折行按钮与「复制」按钮共用同一套
    // .code-toolbar-btn 配色，不再一蓝一灰；开/关只由文案与 title 表达。
    btn.title = on ? '当前自动折行，点击改为横向滚动' : '当前横向滚动，点击改为自动折行';
  }

  function makeCodeToolbarBtn(action, label) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-toolbar-btn';
    btn.setAttribute('data-code-action', action);
    btn.textContent = label;
    return btn;
  }

  // 复制前剥掉 shell 提示符（v1.1.43）。从命令行记录里拷命令时每行都顶着 `$ `，
  // 粘到终端里要逐行删 —— 这里在**复制**这一步清掉，渲染与 code.textContent 一律不动。
  //
  // 三条口径（与 TASKLIST 一致，别自己加「聪明」的猜测）：
  //   · 只认**列 0**：行首就是 `$` 才算提示符。缩进里的 `$`（如 `    $var`）是源码，不动。
  //   · 行首 `$` + 恰好一个空格/制表符 → 去掉 `$` 与那一个空白，其余逐字节保留
  //     （后续缩进、行尾空格都不碰：`$   ls -l` → `  ls -l`）。
  //   · 行首只有 `$`（行尾即结束）→ 整行去掉，不留空行；`$ ` 后跟空白的行同口径（去掉整行）。
  //   · `#` 不处理：bash 里它同时是注释符与 root 提示符，无法区分，宁可不动。
  function stripShellPromptLines(text) {
    const src = String(text == null ? '' : text).replace(/\r\n/g, '\n');
    const out = [];
    src.split('\n').forEach(function (line) {
      // `$` 后必须紧跟一个空白（或行尾）：`$PATH` / `$$` / `$(` 都是真正的 shell 语法
      if (line.charAt(0) === '$' && (line.length === 1 || line.charAt(1) === ' ' || line.charAt(1) === '\t')) {
        const rest = line.slice(2);
        if (rest.replace(/[ \t]+$/, '') === '') return;   // 纯提示符行：整行去掉（不产出空行）
        out.push(rest);
        return;
      }
      out.push(line);
    });
    return out.join('\n');
  }

  // 按语言决定要不要剥提示符：只对 bash 生效（normalizeFenceLang 已把
  // sh / shell / zsh / ksh / console / terminal 都归一到 bash）。
  // 其它语言（python / json / text / conf …）原样返回 —— 绝不做「跨语言剥 `$`」这种猜测。
  function copyCodeTextFor(codeEl) {
    const text = codeEl ? (codeEl.textContent == null ? '' : String(codeEl.textContent)) : '';
    if (codeToolbarLangLabel(codeEl) !== 'bash') return text;
    return stripShellPromptLines(text);
  }

  function buildCodeToolbar(pre) {
    const codeEl = pre.querySelector('code');
    if (!codeEl) return null;
    // 用 span 而不是 div：<pre> 的内容模型是 phrasing content，div 属块级内容
    const bar = document.createElement('span');
    bar.className = 'code-toolbar';

    const badge = document.createElement('span');
    badge.className = 'code-toolbar-lang';
    badge.textContent = codeToolbarLangLabel(codeEl);
    bar.appendChild(badge);

    // 复制按钮是纯文字（v1.1.41）：v1.1.40 的 📋 emoji 自带彩色字形、与小字号基线对不齐，
    // 与「低调的工具条」不协调；按钮用途由 title 说明，去掉图标不损失信息。
    // （折行按钮的 ⇄ 是普通符号字形、不是 emoji，保留以区分「开关状态」。）
    const copyBtn = makeCodeToolbarBtn('copy', '复制');
    copyBtn.title = '复制这段代码（读 code.textContent；bash 块会去掉行首的「$ 」提示符）';
    bar.appendChild(copyBtn);

    const wrapBtn = makeCodeToolbarBtn('wrap', '');
    syncCodeToolbarWrapBtn(wrapBtn);
    bar.appendChild(wrapBtn);

    return bar;
  }

  function installCodeToolbars(container) {
    if (!container || !container.querySelectorAll) return;
    container.querySelectorAll('pre').forEach(function (pre) {
      // 幂等：同一容器被重复高亮时不要再挂第二份
      if (pre.querySelector('.code-toolbar')) return;
      const bar = buildCodeToolbar(pre);
      if (!bar) return;
      pre.insertBefore(bar, pre.firstChild);
    });
  }

  // 折行开关改动后**不重渲染**（§6.18(b)：重建 DOM 会丢滚动位置），
  // 只把按钮文案与高亮同步成新状态；实际换行由 CSS 变量 --md-code-wrap 驱动。
  function refreshCodeToolbarWrapButtons() {
    const btns = document.querySelectorAll('.code-toolbar [data-code-action="wrap"]');
    if (!btns || !btns.forEach) return;
    btns.forEach(syncCodeToolbarWrapBtn);
  }

  // 导出前把工具条从**克隆体**里剥掉：工具条是阅读交互，不属于导出内容。
  // 只动 clone（inlineImagesForExport 里 cloneNode 出来的那份），活 DOM 不受影响。
  function stripCodeToolbarsForExport(rootEl) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    rootEl.querySelectorAll('.code-toolbar').forEach(function (bar) {
      if (bar.parentNode) bar.parentNode.removeChild(bar);
    });
  }

  // 代码/配置文件：整份内容作为一个代码块显示，按语言规则高亮。
  // 不走 Markdown 管线（否则代码里的 <img>/<font>/<br> 字面量会被当作 HTML 处理而损坏）。
  function renderCodeContent(container, text, lang) {
    container.innerHTML = '<pre data-source-line="0" data-code-file="1">' +
      '<code class="language-' + escapeHtml(lang) + '">' + escapeHtml(text) + '</code>' +
    '</pre>';
  }

  function renderMarkdown(text) {
    const container = document.getElementById('markdown-body');
    const welcome = document.getElementById('welcome');
    // 正文变了，PDF 预览缓存的正文 HTML 必须作废（图片内联结果也随之重算）
    state.pdfPreviewBody = null;
    if (text == null) {
      container.innerHTML = '';
      welcome.style.display = '';
      return;
    }
    welcome.style.display = 'none';

    // 代码/配置文件：按对应语言的代码块显示（不解析 Markdown）
    const codeLang = getFileLang(state.currentPath);
    if (codeLang) {
      renderCodeContent(container, text, codeLang);
      highlightPreBlocks(container);
      renderOutline();
      return;
    }

    const extracted = extractHtmlImages(text);
    const rendered = md ? md.render(extracted.text) : builtinMarkdown(extracted.text);
    container.innerHTML = rendered;
    restoreHtmlImages(container, extracted.images);

    // 统一解析所有 <img> 的相对路径（同时覆盖 Markdown 图片语法和原生 HTML 图片）
    container.querySelectorAll('img').forEach(function (img) {
      const src = img.getAttribute('src');
      if (src) {
        const resolved = resolveImageSrc(src);
        if (resolved !== src) img.setAttribute('src', resolved);
      }
      // 图片加载失败（文件不存在 / 路径无效）：加标记便于样式提示，避免显示裂图
      const markError = function () {
        if (!img.classList.contains('image-load-error')) {
          img.classList.add('image-load-error');
          img.setAttribute('title', '图片无法加载：' + (img.getAttribute('src') || ''));
        }
      };
      img.addEventListener('error', markError);
      if (img.complete && img.naturalWidth === 0) markError();
    });

    // 用内置高亮器统一高亮代码块
    highlightPreBlocks(container);

    renderOutline();
  }


  // ---------- PDF 水印 logo ----------
  // 第一页右上角印项目 logo。
  //
  // v1.1.47 起图标与图片素材统一放在 assets/ 目录：
  //   assets/hutao.ico（应用图标）、assets/hutao-logo-300.jpg（水印小图）、assets/hutao.jpg（水印原图）。
  //
  // 为什么在导出前把 logo 读成 data URL：
  //   导出时 PDF 的 HTML 会写到临时文件、以 file:// 打开，相对路径 `assets/hutao.jpg`
  //   在那种上下文里取不到；内联后文档完全自包含（与正文图片 inlineImagesForExport 同理）。
  //
  // 为什么用预生成的小图 assets/hutao-logo-300.jpg 而不是原图 assets/hutao.jpg：
  //   水印只显示 14mm 宽，原图却是 1022x1022 / 127KB，base64 后 169KB。
  //   每次导出都要读它、再在浏览器里用 canvas 缩放，纯属浪费。
  //   assets/hutao-logo-300.jpg 是预先缩好的 300x300 / 26KB（base64 约 34KB），
  //   体积只有原图的 1/5，且 300px 覆盖 14mm@300dpi（约 165px）还留了余量。
  //   有了它，运行时只需一次 FileReader，不再需要 canvas 缩放那一步。
  //
  // 为什么还保留 canvas 缩放分支：
  //   万一小图缺失（用户误删），回退到原图时仍然需要缩放，
  //   所以 downscaleLogoBlob 保留下来作为回退路径，而不是直接删掉。
  var _pdfLogoDataUrl = null;   // 成功读到后缓存，避免每次导出都重新读一遍
  var PDF_LOGO_SRC = 'assets/hutao-logo-300.jpg';      // 预生成的小图（首选）
  var PDF_LOGO_SRC_FULL = 'assets/hutao.jpg';          // 原图（小图读不到时的回退）
  var PDF_LOGO_MAX_PX = 300;                           // 回退缩放时的最长边上限

  function loadPdfLogo(callback) {
    if (_pdfLogoDataUrl) { callback(_pdfLogoDataUrl); return; }
    // file:// 下 fetch 本地文件会被浏览器拦截，此时优雅降级为「不印水印」，
    // 而不是让整个导出失败（导出 PDF 本来就需要走本地服务器）
    function fetchAsBlob(url) {
      return fetch(url).then(function (resp) { return resp.ok ? resp.blob() : null; });
    }
    fetchAsBlob(PDF_LOGO_SRC)
      .then(function (blob) {
        if (blob) {
          // 小图已经够小，只需转成 data URL，不必再缩放
          return new Promise(function (resolve) { blobToDataUrl(blob, resolve); });
        }
        // 小图不在（例如用了旧版本留下的文件），回退到原图 + canvas 缩放
        return fetchAsBlob(PDF_LOGO_SRC_FULL).then(function (fullBlob) {
          if (!fullBlob) return null;
          return new Promise(function (resolve) {
            downscaleLogoBlob(fullBlob, resolve);
          });
        });
      })
      .then(function (dataUrl) {
        if (dataUrl && /^data:image\//.test(dataUrl)) _pdfLogoDataUrl = dataUrl;
        callback(dataUrl || null);
      })
      .catch(function () { callback(null); });
  }

  // Blob → data URL。任何失败都回调 null（调用方会降级为「不印水印」）。
  function blobToDataUrl(blob, callback) {
    try {
      var reader = new FileReader();
      reader.onload = function () { callback(reader.result); };
      reader.onerror = function () { callback(null); };
      reader.readAsDataURL(blob);
    } catch (e) {
      callback(null);
    }
  }

  // 把 logo 等比缩到最长边 PDF_LOGO_MAX_PX 并转成 data URL。
  // 任何一步失败都回退到「原图 data URL」；再失败则回调 null（不印水印），绝不阻断导出。
  function downscaleLogoBlob(blob, callback) {
    function toDataUrl(b, cb) {
      var reader = new FileReader();
      reader.onload = function () { cb(reader.result); };
      reader.onerror = function () { cb(null); };
      reader.readAsDataURL(b);
    }
    var url = URL.createObjectURL(blob);
    var img = new Image();
    img.onload = function () {
      try {
        var w = img.naturalWidth || img.width;
        var h = img.naturalHeight || img.height;
        var scale = Math.min(1, PDF_LOGO_MAX_PX / Math.max(w, h));
        var tw = Math.max(1, Math.round(w * scale));
        var th = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        var ctx = canvas.getContext && canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, tw, th);
          // JPEG 有损但 logo 是插画类图片，q=0.9 肉眼无损；不支持 toDataURL 的极老环境会抛错
          var out = canvas.toDataURL('image/jpeg', 0.9);
          URL.revokeObjectURL(url);
          if (out && /^data:image\//.test(out)) { callback(out); return; }
        }
      } catch (e) {
        // 落到下面的原图回退
      }
      URL.revokeObjectURL(url);
      toDataUrl(blob, callback);   // 回退：用未经缩放的原图
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      callback(null);
    };
    img.src = url;
  }

  // 把「页面上图片的实际渲染尺寸」固化到导出的 <img> 上。
  //
  // 为什么需要：导出文档里的 img 只有 `max-width: 100%`，**没有固定宽度**，
  // 于是它的最终尺寸由**导出文档自身的容器宽度**决定，而不是用户在页面上看到的尺寸。
  // 导出容器比阅读器窄时图会变小（可接受），但容器更宽时图会撑回接近原始文件大小 ——
  // 用户报告的「导出的图片使用原始文件大小」就是这个：页面上被 max-width 压小的图，
  // 换到一份更宽的文档里又按原始像素铺开了。
  // 现在按**当前渲染宽度**写成 px，导出结果与页面所见一致；`max-width: 100%` 仍然保留，
  // 所以导出容器更窄时图依旧等比缩小，不会溢出。
  //
  // 只写 width、不写 height：高度交给 CSS 的 `height: auto` 按原比例算。
  // 若把 height 也写死，导出容器变窄时宽度被 max-width 压住而高度不变，图会被压扁。
  //
  // 必须在 clone **之后**、把 HTML 序列化**之前**调用，且用**活的** container 量尺寸
  // （clone 不在文档流里，getBoundingClientRect 量到的是 0）。
  function freezeRenderedImageWidths(sourceContainer, clone) {
    const srcImgs = sourceContainer.querySelectorAll('img');
    const cloneImgs = clone.querySelectorAll('img');
    // cloneNode 保留文档顺序，所以按下标一一对应即可
    const count = Math.min(srcImgs.length, cloneImgs.length);
    for (let i = 0; i < count; i++) {
      const src = srcImgs[i];
      const dst = cloneImgs[i];
      // 只处理**已成功加载**的图：未加载 / 已损坏时量到的宽度是 0，
      // 写成 0px 会把图片直接压没，所以宁可跳过、保持原样。
      if (!src.complete || src.naturalWidth === 0) continue;
      const rect = src.getBoundingClientRect();
      const w = Math.round(rect.width);
      if (w <= 0) continue;
      // 清掉 width/height 属性：它们会与内联 style 打架，
      // 且页面若靠属性定尺寸，用渲染宽度覆盖后结果等价、更准确
      dst.removeAttribute('width');
      dst.removeAttribute('height');
      dst.style.width = w + 'px';
    }
  }

  function inlineImagesForExport(container, callback) {
    const clone = container.cloneNode(true);
    // 先把渲染尺寸固化下来（两套导出——HTML 与 PDF——都走这里，所以一处改动两边生效）
    freezeRenderedImageWidths(container, clone);
    // 工具条是阅读交互（复制 / 折行），不属于导出内容：只从克隆体里剥掉，
    // 活 DOM 一点不动。放在这里两边（exportCurrentHtml / exportCurrentPdf / 预览）同时生效。
    stripCodeToolbarsForExport(clone);
    const imgs = clone.querySelectorAll('img');
    const pending = [];
    imgs.forEach(function (img) {
      const src = img.getAttribute('src') || '';
      // data:/https: 图片可直接使用；其余（blob: 或未解析相对路径）尝试读取为 data URL
      if (/^(data:|https?:)/i.test(src)) return;
      pending.push(
        fetch(src).then(function (resp) { return resp.blob(); }).then(function (blob) {
          return new Promise(function (resolve) {
            const reader = new FileReader();
            reader.onload = function () { img.setAttribute('src', reader.result); resolve(); };
            reader.onerror = function () { resolve(); };
            reader.readAsDataURL(blob);
          });
        }).catch(function () {
          // 读取失败保留原样（如 file:// 下无法 fetch 相对路径）
        })
      );
    });
    Promise.all(pending).then(function () {
      callback(clone.innerHTML);
    });
  }

  // ---------- 导出 HTML ----------
  function exportCurrentHtml() {
    var container = document.getElementById('markdown-body');
    if (!container || !container.innerHTML.trim()) {
      toast('当前没有可导出的内容');
      return;
    }

    var title = state.currentPath
      ? state.currentPath.replace(/^.*[\\/]/, '').replace(/\.md$/i, '')
      : 'markdown-export';

    // 收集当前主题 CSS
    var theme = state.theme;
    var cssVars = themeCss(theme);

    // 收集 markdown-body 相关样式（从 style.css 中提取关键规则）
    var bodyStyles = [
      'body { margin: 0; padding: 0; background: ' + (theme.isDark ? '#0d1117' : '#ffffff') + '; }',
      '.markdown-body { max-width: 900px; margin: 0 auto; padding: 32px 24px 64px; color: var(--app-fg); font-size: ' + state.settings.textSize + 'px; line-height: 1.6; word-wrap: break-word; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }',
      '.markdown-body h1, .markdown-body h2 { padding-bottom: 0.3em; border-bottom: 1px solid var(--toolbar-border); }',
      // 标题节奏与阅读界面保持一致（v1.1.46）：上方留白恒大于下方。
      '.markdown-body h1 { font-size: 2em; margin: 1.1em 0 0.6em; }',
      '.markdown-body h2 { font-size: 1.5em; margin: 1.3em 0 0.55em; }',
      '.markdown-body h3 { font-size: 1.25em; margin: 1.4em 0 0.5em; }',
      '.markdown-body h4 { font-size: 1em; margin: 1.4em 0 0.45em; }',
      '.markdown-body h5 { font-size: 0.875em; margin: 1.5em 0 0.45em; }',
      '.markdown-body h6 { font-size: 0.85em; margin: 1.5em 0 0.45em; color: var(--muted); }',
      '.markdown-body h1, .markdown-body h2, .markdown-body h3, .markdown-body h4, .markdown-body h5, .markdown-body h6 { line-height: 1.3; }',
      '.markdown-body p { margin-top: 0; margin-bottom: 16px; }',
      '.markdown-body a { color: var(--md-link); text-decoration: none; }',
      '.markdown-body a:hover { text-decoration: underline; }',
      '.markdown-body ul, .markdown-body ol { padding-left: 2em; margin-bottom: 16px; }',
      '.markdown-body li + li { margin-top: 4px; }',
      '.markdown-body li > ul, .markdown-body li > ol { margin-bottom: 0; }',
      '.markdown-body li > p { margin-bottom: 8px; }',
      '.markdown-body li > p:last-child { margin-bottom: 0; }',
      '.markdown-body li > input[type="checkbox"] { margin-right: 6px; }',
      '.markdown-body strong, .markdown-body b { font-weight: bold; color: var(--md-strong); }',
      '.markdown-body blockquote { margin: 0 0 16px; padding: 0 1em; color: var(--muted); border-left: 4px solid var(--toolbar-border); }',
      '.markdown-body blockquote > :last-child, .markdown-body td > :last-child, .markdown-body th > :last-child { margin-bottom: 0; }',
      '.markdown-body table { border-collapse: collapse; width: 100%; margin-bottom: 16px; }',
      '.markdown-body table th, .markdown-body table td { border: 1px solid var(--toolbar-border); padding: 6px 13px; }',
      '.markdown-body table th { font-weight: 600; background: var(--inline-code-bg); }',
      '.markdown-body table tr:nth-child(2n) { background: var(--inline-code-bg); }',
      '.markdown-body hr { height: 2px; margin: 24px 0; background: var(--toolbar-border); border: none; }',
      '.markdown-body img { max-width: 100%; height: auto; background-color: ' + (state.settings.imageBackground ? state.settings.imageBackgroundColor : 'transparent') + '; box-sizing: content-box; }',
      '.markdown-body :not(pre) > code { background: var(--md-inlineCodeBackground); color: var(--md-codeText); padding: 2px 6px; border-radius: 4px; font-size: ' + state.settings.inlineCodeSize + 'px; }',
      '.markdown-body pre { background: var(--md-codeBackground); color: var(--md-codeText); padding: 16px; border-radius: 6px; overflow-x: auto; margin-bottom: 16px; font-size: ' + state.settings.codeSize + 'px; line-height: 1.45; }',
      '.markdown-body pre code { background: transparent; padding: 0; font-size: inherit; color: inherit; }'
    ].join('\n');

    // 补充应用级 CSS 变量
    var appVars = ':root {\n' +
      '--app-fg: ' + (theme.isDark ? '#e6edf3' : '#1f2328') + ';\n' +
      '--muted: ' + (theme.isDark ? '#8b949e' : '#6e7781') + ';\n' +
      '--toolbar-border: ' + (theme.isDark ? '#30363d' : '#d0d7de') + ';\n' +
      '--inline-code-bg: ' + (theme.isDark ? '#2d333b' : '#eff1f3') + ';\n' +
      '--md-link: ' + (theme.colors.link || '#0969da') + ';\n' +
      '--md-strong: ' + (theme.colors.strong || (theme.isDark ? '#e6edf3' : '#1f2328')) + ';\n' +
      '}';

    var fullCss = appVars + '\n' + cssVars + '\n' + bodyStyles;

    // 先内联图片（blob/相对路径 → data URL），再生成完整 HTML 下载
    inlineImagesForExport(container, function (bodyHtml) {
      var html = '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n' +
        '<meta charset="UTF-8">\n' +
        '<meta name="viewport" content="width=device-width, initial-scale=1.0">\n' +
        '<title>' + escapeHtml(title) + '</title>\n' +
        '<style>\n' + fullCss + '\n</style>\n' +
        '</head>\n<body>\n' +
        '<div class="markdown-body">\n' + bodyHtml + '\n</div>\n' +
        '</body>\n</html>';

      download(title + '.html', html, 'text/html;charset=utf-8');
      toast('已导出：' + title + '.html');
    });
  }

  // ---------- 导出 PDF 的 CSS / HTML 构建（预览与导出共用） ----------
  // 为什么要单独抽出来：即时样式预览必须与真实导出**看起来完全一样**，
  // 样式只在这里生成一次，导出流程与两套预览都调它，从结构上杜绝两边走偏。
  // 纯函数、只依赖入参（见 AGENTS.md §5.1 / §7）。
  // logo 水印的宽度决策：buildPdfCss 与 buildPdfDocumentHtml **必须共用**这一个判据，
  // 否则会出现「CSS 按 A4 的 13mm 排、HTML 却按别的尺寸插节点」这种两边不一致。
  //
  // 为什么要算而不是写死 13mm：logo 只能落在右侧那条 padding 带里，带宽恰好 = marginH。
  // 13mm 图 + 2mm 右边距 + 3mm 与正文的间隙 = 需要 18mm 带宽，
  // 所以用户把 marginH 调到 15mm 以下时，固定 13mm 的 logo 会**盖住正文首行右端**
  // （marginH=0 时整块压在正文上）。带宽不够就缩图，缩到认不出（< 4mm）就干脆不印。
  // 返回 0 = 不印水印，与 loadPdfLogo 读不到文件时的降级方式一致（见 AGENTS.md §6.16）。
  const PDF_LOGO_MAX_MM = 13;    // 历史尺寸（A4 + 18mm 时就是这个值，默认外观不变）
  const PDF_LOGO_MIN_MM = 4;     // 再小就认不出来了，不如不印
  const PDF_LOGO_RIGHT_MM = 2;   // logo 距纸张右边缘
  const PDF_LOGO_GAP_MM = 3;     // logo 与正文的间隙（横向、纵向共用）
  const PDF_LOGO_TOP_MIN_MM = 3; // 首页内容框上边距的下限（别让 logo 贴到纸边）
  function pdfLogoWidthMm(layout) {
    const L = normalizePdfLayout(layout);
    // 唯一的水印开关点：用户在「PDF 主题 → 版式」里关掉 watermark → 返回 0 = 不印。
    // 因为 pdfLogoVerticalPlan / buildPdfCss / buildPdfDocumentHtml 全都从「宽度」派生，
    // 关掉时连 @page :first 与 body 的 padding-top 都不会出现 ——
    // 版面回到与「从来没有水印」完全一致，不会留下 16mm 的空带。
    if (!L.watermark) return 0;
    const avail = L.marginH - PDF_LOGO_RIGHT_MM - PDF_LOGO_GAP_MM;
    const w = Math.min(PDF_LOGO_MAX_MM, avail);
    // avail 为负（带宽不够摆下右边距+间隙）时同样落到这里 → 0 → 不印
    return w >= PDF_LOGO_MIN_MM ? w : 0;
  }

  // logo 的**纵向**安排（v1.1.10）：把首页的内容框上边距单独收紧，logo 就顶到纸张右上角；
  // 收紧掉的那一段再由 body 的 padding-top 补回去，于是**首页正文的位置一个字都没动**。
  //
  //   纸张顶 ─┬─ firstTop（= 首页上边距，收紧后）
  //           │   ← logo 落在这里（top:0 相对 body 的 padding-box = 首页内容框顶）
  //           ├─ firstTop + logo 宽 + 3mm 间隙
  //   纸张顶 ─┴─ firstTop + bodyPadTop = marginV  ← 正文仍然从这里开始（与收紧前完全一致）
  //
  // 为什么必须用 `@page :first` 而不是负偏移：实测（无头 Edge，见 AGENTS.md §6.16）
  // Chromium 会把每一页的内容**裁剪在 @page 内容框内**（内容流里有 `re W* n` 裁剪指令，
  // 范围正是内容框），所以想把 logo 画进上边距留白是**画不进去**的 ——
  // 负偏移的 logo 在内容流里连绘制指令都没有（v1.1.04→v1.1.06 的「logo 消失」就是这个原因），
  // 而且元素溢出还会触发整页缩放（实测内层缩放从 3.125 掉到 2.9039）。
  // `@page :first { margin-top }` 实测有效，且**只改首页**（第 2 页起内容框上边距不变）。
  //
  // bodyPadTop 取 max(…, band) 而不是直接用 marginV - firstTop：
  // 当 marginV 比 logo 带还窄（用户把上边距调到 10mm 以下）时，正文必须给 logo 让路，
  // 否则 logo 会压住正文首行。
  function pdfLogoVerticalPlan(layout) {
    const L = normalizePdfLayout(layout);
    const w = pdfLogoWidthMm(L);
    if (w <= 0) return { width: 0, firstTopMm: L.marginV, bodyPadTopMm: 0 };
    const band = w + PDF_LOGO_GAP_MM;
    const firstTopMm = Math.max(PDF_LOGO_TOP_MIN_MM, L.marginV - band);
    return {
      width: w,
      firstTopMm: firstTopMm,
      bodyPadTopMm: Math.max(L.marginV - firstTopMm, band)
    };
  }

  function buildPdfCss(layout, colors) {
    const L = normalizePdfLayout(layout);
    const C = colors || PDF_BASE_COLORS;
    const logoPlan = pdfLogoVerticalPlan(L);
    const logoW = logoPlan.width;
    // 代码块语法配色来自 PDF 配色（state.pdfColors 已含完整语法色），可单独配置
    // 注释斜体是阅读器设置（不是 PDF 版式字段），这里显式透传，避免隐式读全局
    const cssVars = themeCss({
      colors: C,
      isDark: false,
      customCSS: ''
    }, { commentItalic: state.settings.commentItalic });
    const bodyFont = PDF_FONT_PRESETS.body[L.bodyFont] || PDF_FONT_PRESETS.body.system;
    const codeFont = PDF_FONT_PRESETS.code[L.codeFont] || PDF_FONT_PRESETS.code.mono;
    // 标题档位在 JS 里算好再写 em，不用 calc()（prince 对 calc 的支持不可依赖）
    const scaled = function (base) {
      return (Math.round(base * L.headingScale * 1000) / 1000) + 'em';
    };

    const bodyStyles = [
      // 页边距的分工（v1.1.08 定稿，v1.1.10 加首页特例）：
      //   · 上下边距交给 @page —— 必须由 @page 提供，因为分页时它们要在**每一页**生效，
      //     而 body 的 padding-top 只作用于第一页那个片段；
      //   · 左右边距交给 body 的 padding —— 这样**屏幕预览也是对称的**
      //     （@page 在屏幕上不生效，若只用 @page 的左右边距，抽屉里的即时预览就会文字贴左）。
      //   · 右边那条 padding 带同时是 logo 的落点：它在 body 的 padding-box 内（属于绘制区，
      //     不依赖把元素画进 @page 页边距，因而没有被裁掉的风险）。
      // 于是正文左右边界仍是 [marginH, 纸张宽 - marginH]，宽度与历史值完全一致
      // （A4 + 18mm → [18mm, 192mm]，宽 174mm）。
      //
      // 首页特例（v1.1.10，见 pdfLogoVerticalPlan）：`@page :first` 把**首页**的内容框上边距
      // 单独收紧到 firstTop，body 再用 padding-top 把正文推回 marginV ——
      // 于是 logo（top:0，贴着内容框顶）落在纸张右上角，而首页正文位置与收紧前完全一致。
      // 不印水印时 firstTop === marginV、bodyPadTop === 0，这两条规则等于什么都没做。
      //
      // 踩过的坑（v1.1.06）：把**整个**页边距同时写进 @page 和 body padding，
      // 等于页边距算了两遍 → 正文宽度从 174mm 缩到 138mm（用户反馈「文字边界变窄了」）。
      '@page { size: ' + L.pageSize + '; margin: ' + L.marginV + 'mm 0 ' + L.marginV + 'mm 0; }',
      '@page :first { margin-top: ' + logoPlan.firstTopMm + 'mm; }',
      'body { margin: 0; padding: ' + logoPlan.bodyPadTopMm + 'mm ' + L.marginH + 'mm 0; background: ' + C.pdfPageBg + '; color: ' + C.pdfText + '; position: relative; box-sizing: border-box; }',
      '.markdown-body { max-width: 100%; margin: 0 auto; padding: 0; color: ' + C.pdfText + '; font-size: ' + L.textSize + 'px; line-height: ' + L.lineHeight + '; word-wrap: break-word; font-family: ' + bodyFont + '; }',
      '.markdown-body h1, .markdown-body h2 { padding-bottom: 0.3em; border-bottom: 1px solid ' + C.pdfBorder + '; }',
      '.markdown-body h1 { font-size: ' + scaled(2) + '; margin: 0.67em 0; color: ' + C.pdfHeading + '; }',
      '.markdown-body h2 { font-size: ' + scaled(1.5) + '; margin: 0.83em 0; color: ' + C.pdfHeading + '; }',
      '.markdown-body h3 { font-size: ' + scaled(1.25) + '; margin: 1em 0; color: ' + C.pdfHeading + '; }',
      '.markdown-body h4 { font-size: ' + scaled(1) + '; margin: 1.33em 0; }',
      '.markdown-body h5 { font-size: ' + scaled(0.875) + '; margin: 1.67em 0; }',
      '.markdown-body h6 { font-size: ' + scaled(0.85) + '; margin: 2.33em 0; color: ' + C.pdfMuted + '; }',
      '.markdown-body p { margin-top: 0; margin-bottom: 16px; }',
      '.markdown-body a { color: ' + C.pdfLink + '; text-decoration: none; }',
      '.markdown-body ul, .markdown-body ol { padding-left: 2em; margin-bottom: 16px; }',
      '.markdown-body li + li { margin-top: 4px; }',
      '.markdown-body li > input[type="checkbox"] { margin-right: 6px; }',
      '.markdown-body strong, .markdown-body b { font-weight: bold; color: ' + C.pdfStrong + '; }',
      '.markdown-body blockquote { margin: 0 0 16px; padding: 0 1em; color: ' + C.pdfMuted + '; border-left: 4px solid ' + C.pdfBorder + '; }',
      '.markdown-body table { border-collapse: collapse; width: 100%; margin-bottom: 16px; }',
      '.markdown-body table th, .markdown-body table td { border: 1px solid ' + C.pdfBorder + '; padding: 6px 13px; }',
      '.markdown-body table th { font-weight: 600; background: ' + C.pdfInlineBg + '; }',
      '.markdown-body table tr:nth-child(2n) { background: ' + C.pdfInlineBg + '; }',
      '.markdown-body hr { height: 2px; margin: 24px 0; background: ' + C.pdfBorder + '; border: none; }',
      '.markdown-body img { max-width: 100%; height: auto; border-radius: 4px; }',
      '.markdown-body :not(pre) > code { background: ' + C.pdfInlineBg + '; color: ' + C.pdfInlineText + '; padding: 2px 6px; border-radius: 4px; font-size: ' + L.inlineCodeSize + 'px; }',
      '.markdown-body pre { background: ' + C.pdfCodeBg + '; color: ' + C.pdfCodeText + '; padding: 16px; border-radius: 6px; overflow-x: visible; margin-bottom: 16px; font-size: ' + L.codeSize + 'px; line-height: ' + L.codeLineHeight + '; font-family: ' + codeFont + '; white-space: pre-wrap; word-break: break-word; }',
      '.markdown-body pre code { background: transparent; padding: 0; font-size: inherit; color: inherit; }',
      /* 标题避免跨页 */
      'h1, h2, h3, h4, h5, h6 { page-break-after: avoid; }',
      /* 第一页右上角的 logo 水印（见 buildPdfDocumentHtml）：
         用 position:absolute 而**不是** fixed —— fixed 会在每一页重复，
         绝对定位元素相对「首页内容框」定位，所以天然只出现在第一页。

         定位基准是 body 的 padding-box：右边界就是纸张右边缘，所以 right:2mm
         让 logo 距纸张右边缘 2mm；上边界就是首页内容框顶 = `@page :first` 里的
         firstTop（默认 A4 + 20mm 上边距时是 4mm），于是 top:0 让它落在**纸张右上角**。
         横向间距（13mm 宽时）：与正文留 3mm 间隙。

         **不要**改成负值往外推：实测（无头 Edge --print-to-pdf）负偏移的 logo
         在内容流里连绘制指令都没有、整块不可见，而且元素溢出还会触发整页缩放
         —— 因为 Chromium 把每页内容裁剪在 @page 内容框内（见 AGENTS.md §6.16）。
         **也不要**再给 body 加「整页边距」的 padding：那会把正文挤窄
         （v1.1.06 的教训，见上面 @page 处的分工说明）。
         想让 logo 更靠上，只能调 pdfLogoVerticalPlan()（收紧首页上边距），
         不能靠负偏移。

         宽度由 pdfLogoWidthMm() 算出来，不是写死的 13mm：
         右边那条 padding 带的宽度恰好就是 marginH，带宽不够时缩图，
         缩到认不出（< 4mm）就不印 —— 否则 marginH 调小后 logo 会盖住正文首行右端。 */
      '.pdf-logo { position: absolute; top: 0; right: ' + PDF_LOGO_RIGHT_MM + 'mm; }',
      '.pdf-logo img { width: ' + logoW + 'mm; height: auto; display: block; }'
    ].filter(function (rule) {
      // 放不下水印时（logoW = 0）丢掉 logo 规则与首页特例，不留「width: 0mm」这种空规则；
      // 节点本身也不会插（见 buildPdfDocumentHtml），版面回到与以前完全一致
      if (logoW > 0) return true;
      return rule.indexOf('.pdf-logo') !== 0 && rule.indexOf('@page :first') !== 0;
    }).join('\n');

    const appVars = ':root {\n' +
      '--app-fg: ' + C.pdfText + ';\n' +
      '--muted: ' + C.pdfMuted + ';\n' +
      '--toolbar-border: ' + C.pdfBorder + ';\n' +
      '--inline-code-bg: ' + C.pdfInlineBg + ';\n' +
      '--md-link: ' + C.pdfLink + ';\n' +
      '--md-strong: ' + C.pdfStrong + ';\n' +
      '}';

    return appVars + '\n' + cssVars + '\n' + bodyStyles;
  }

  // 完整独立 HTML 文档（导出 PDF 的、以及预览 iframe 里用的，是同一份构建结果）
  // logoDataUrl 为 null 时不加水印（例如 file:// 下读不到 logo 文件）
  // 右侧留白带放不下水印时（pdfLogoWidthMm 返回 0）同样不加水印：
  // 宁可没有水印，也不能让 logo 盖住正文——判据与 buildPdfCss 共用同一个函数。
  function buildPdfDocumentHtml(bodyHtml, title, layout, colors, logoDataUrl) {
    const logoHtml = (logoDataUrl && pdfLogoVerticalPlan(layout).width > 0)
      ? '<div class="pdf-logo"><img src="' + logoDataUrl + '" alt=""></div>\n'
      : '';
    return '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n' +
      '<meta charset="UTF-8">\n' +
      '<title>' + escapeHtml(title) + '</title>\n' +
      '<style>\n' + buildPdfCss(layout, colors) + '\n</style>\n' +
      '</head>\n<body>\n' +
      logoHtml +
      '<div class="markdown-body">\n' + bodyHtml + '\n</div>\n' +
      '</body>\n</html>';
  }

  // ---------- 导出 PDF（通过 serve.py + prince） ----------
  function exportCurrentPdf() {
    var container = document.getElementById('markdown-body');
    if (!container || !container.innerHTML.trim()) {
      toast('当前没有可导出的内容');
      return;
    }

    var title = state.currentPath
      ? state.currentPath.replace(/^.*[\\/]/, '').replace(/\.md$/i, '')
      : 'markdown-export';

    // 先内联图片（blob/相对路径 → data URL），再构建完整 HTML 发送给 serve.py 转 PDF
    inlineImagesForExport(container, function (bodyHtml) {
      // logo 也要先读成 data URL 才能随文档一起走（见 loadPdfLogo）
      loadPdfLogo(function (logoDataUrl) {
        // 版式取自 PDF 主题（state.pdfLayout），与阅读器字号 state.settings 无关
        var html = buildPdfDocumentHtml(bodyHtml, title, state.pdfLayout, state.pdfColors, logoDataUrl);

        toast('正在生成 PDF...');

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
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = title + '.pdf';
          document.body.appendChild(a);
          a.click();
          setTimeout(function () {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
          }, 0);
          toast('已导出：' + title + '.pdf');
        }).catch(function (err) {
          console.error('[Markdown Viewer] PDF 导出失败', err);
          toast('PDF 导出失败：' + err.message);
        });
      });
    });
  }

  function resetImageMap() {
    Object.keys(state.imageMap).forEach(function (k) {
      try {
        URL.revokeObjectURL(state.imageMap[k]);
      } catch (e) {
        // ignore
      }
    });
    state.imageMap = {};
  }
