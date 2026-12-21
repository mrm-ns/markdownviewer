  // ---------- 工具函数 ----------
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  // Markdown 文档：按 Markdown 语法排版渲染
  function isMarkdownFile(name) {
    return /\.(md|markdown|mdown|mkd)$/i.test(name);
  }

  // 扩展名 → 代码块语言：这类文件按对应语言的代码块规则高亮显示（不做 Markdown 解析）
  const EXT_LANG_MAP = {
    txt: 'text',
    bash: 'bash', sh: 'bash', zsh: 'bash', ksh: 'bash',
    py: 'python',
    js: 'javascript',
    json: 'json',
    yaml: 'yaml', yml: 'yaml',
    ini: 'ini',
    conf: 'conf',
    sql: 'sql',
    promql: 'promql',
    // XML 家族。注意**不要**加 svg：isSupportedFile() 先于 isImageFile() 判断，
    // 加了会让 Markdown 里引用的 .svg 图片被当成代码文件打开，图片就不显示了。
    xml: 'xml', xsl: 'xml', xslt: 'xml', xsd: 'xml'
  };

  // 按文件名（无扩展名）识别的文件
  const FILENAME_LANG_MAP = {
    dockerfile: 'dockerfile',
    containerfile: 'dockerfile'
  };

  // 取文件名（去掉目录部分）
  function baseName(nameOrPath) {
    return String(nameOrPath || '').replace(/^.*[\\/]/, '');
  }

  // ---------- 工作区路径小工具（v1.1.39） ----------
  // 全项目对「目录前缀」只有一种写法：**不带**结尾斜杠（根目录是 ''）。
  // 新建 / 移动 / 菜单目标目录都靠这三个函数，别在调用处手写字符串切片 ——
  // 少写一次 replace 就会拼出 'notes//a.md' 这种路径，树里凭空多一级空目录。
  function trimDirPath(dir) {
    return String(dir == null ? '' : dir).replace(/^\/+|\/+$/g, '');
  }

  function parentDirOf(path) {
    const p = String(path == null ? '' : path);
    const i = p.lastIndexOf('/');
    return i >= 0 ? p.slice(0, i) : '';
  }

  function joinDirName(dir, name) {
    const d = trimDirPath(dir);
    return d ? d + '/' + String(name == null ? '' : name) : String(name == null ? '' : name);
  }

  // ---------- 工作区根路径：系统绝对路径（v1.1.47） ----------
  // 为什么需要它：File System Access API 出于隐私**不暴露**用户所选目录的系统绝对路径
  // （FileSystemDirectoryHandle 只有 name；webkitRelativePath 也只到「选中目录名/…」），
  // 浏览器侧没有任何 API 能拿到 `D:\notes`。所以根路径只能由用户**手动提供一次**，
  // 之后复制文件路径时由这里拼出绝对路径 —— 不得把用户输入描述成「浏览器探测结果」。
  // normalizeWorkspaceRoot 是唯一校验入口：值会写进 localStorage，还会参与拼路径；
  // 不规范化就会拼出 `D:\notes\\a.md`、带引号的路径、重复分隔符这类怪串。
  const WORKSPACE_ROOT_KEY = 'markdown-viewer-workspace-root';

  function pathSeparatorForRoot(root) {
    // 只按**用户输入的写法**判断分隔符风格：带盘符或反斜杠 = Windows 风格，否则 POSIX 风格。
    // 不去探测操作系统：用户贴 `D:\notes` 就复制 `D:\notes\a.md`，贴 `/home/me/notes`
    // 就复制 `/home/me/notes/a.md`；跨平台一致，也不需要假装是浏览器自动探测的。
    return /^[A-Za-z]:|\\/.test(String(root == null ? '' : root)) ? '\\' : '/';
  }

  function normalizeWorkspaceRoot(raw) {
    let s = String(raw == null ? '' : raw)
      // 控制字符（换行 / 制表 / NUL）压成空格：从资源管理器或终端整行粘贴时
      // 常带 CRLF，不清掉会把后半行也吞进路径。
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .trim();
    if (!s) return '';
    // 「复制文件地址」/ 终端里路径常被引号包住：`"D:\notes"`、`'D:\notes'`
    if (s.length >= 2) {
      const head = s.charAt(0);
      const tail = s.charAt(s.length - 1);
      if ((head === '"' && tail === '"') || (head === "'" && tail === "'")) {
        s = s.slice(1, -1).trim();
      }
    }
    if (!s) return '';
    if (pathSeparatorForRoot(s) === '\\') {
      const isUnc = s.slice(0, 2) === '\\\\';   // `\\server\share` 的前两个反斜杠要留住
      s = s.replace(/[\\/]+/g, '\\');
      if (isUnc) s = '\\' + s;
      // 结尾分隔符去掉（`D:\notes\` → `D:\notes`），但盘符根 `D:\` 必须保留一个
      while (s.length > 1 && s.charAt(s.length - 1) === '\\') s = s.slice(0, -1);
      if (/^[A-Za-z]:$/.test(s)) s += '\\';
      return s === '\\' ? '' : s;
    }
    s = s.replace(/[\\/]+/g, '/');
    while (s.length > 1 && s.charAt(s.length - 1) === '/') s = s.slice(0, -1);
    return s;
  }

  // 拼绝对路径：root 为空 → 原样返回工作区相对路径（调用方据此提示「未设置根路径」）。
  // 分隔符跟 root 风格走；相对路径里的 `/` 一律换成它，根结尾已有分隔符就不再补一个。
  function workspaceAbsolutePath(root, relPath) {
    const r = normalizeWorkspaceRoot(root);
    const p = String(relPath == null ? '' : relPath)
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
    if (!r) return p;
    if (!p) return r;
    const sep = pathSeparatorForRoot(r);
    const joined = p.split('/').join(sep);
    return r.charAt(r.length - 1) === sep ? r + joined : r + sep + joined;
  }

  // ---------- 回收站路径规则（v1.1.42） ----------
  // 「删除」不是真删：文件被移到工作区根的 .trash/ 目录，可随时还原。
  //   · 回收站文件名：<时间戳>-<原名>（同名冲突时序号插在时间戳之后：<时间戳>-2-<原名>）
  //   · 原始路径记在 .trash/index.json（文件名只保留原名，保持可读）
  //   · .trash/ 永远不出现在文件树 / 全文搜索 / 目录候选里 —— isTrashPath 是唯一判据
  const TRASH_DIR = '.trash';
  const TRASH_INDEX_NAME = 'index.json';

  // 判据是「路径里**任意一级**叫 .trash」而不是只看根前缀：
  //   · 本应用自己的回收站在工作区根（`.trash/a.md`）；
  //   · 但兼容模式（<input webkitdirectory>）下用户选中目录的 webkitRelativePath 会带上
  //     选中目录名（`笔记/.trash/a.md`），只看前缀就漏了 → 回收站内容照样混进文件树 / 全文搜索。
  // .trash 约定为隐藏目录（与 .git 同口径），任何层级都不进文档列表。
  function isTrashPath(path) {
    const p = String(path == null ? '' : path).replace(/\\/g, '/').replace(/^\/+/, '');
    if (!p) return false;
    const parts = p.split('/');
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === TRASH_DIR) return true;
    }
    return false;
  }

  // 回收站内的条目路径：`<时间戳>-<原名>`（不带 .trash/ 前缀，句柄层用它）
  function trashPathOf(trashName) {
    return TRASH_DIR + '/' + String(trashName == null ? '' : trashName);
  }

  function pad2(n) {
    n = Number(n) || 0;
    return n < 10 ? '0' + n : String(n);
  }

  // 本地时间戳（YYYYMMDD-HHmmss）：人类可读，且按名字排序即按删除时间排序
  function trashTimestamp(date) {
    const d = date || new Date();
    return String(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
      '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
  }

  // 回收站里的文件名。seq > 1 时序号插在**时间戳之后**（不是接在原名末尾）：
  // 这样 parseTrashName 仍能还原出完整原名。
  function buildTrashName(originalName, stamp, seq) {
    const name = baseName(originalName) || 'file';
    const prefix = String(stamp == null ? '' : stamp) || trashTimestamp();
    const n = Number(seq) >= 2 ? Math.floor(Number(seq)) : 1;
    return prefix + (n > 1 ? '-' + n : '') + '-' + name;
  }

  function parseTrashName(trashName) {
    const m = /^(\d{8}-\d{6})(?:-(\d+))?-(.+)$/.exec(String(trashName == null ? '' : trashName));
    if (!m) return null;
    return { stamp: m[1], seq: m[2] ? Number(m[2]) : 1, originalName: m[3] };
  }

  // 没有 index.json 时的兜底元数据：还原到根目录、用文件名里的原名
  function trashMetaFromName(trashName) {
    const parsed = parseTrashName(trashName);
    const name = parsed ? parsed.originalName : baseName(trashName);
    return { originalPath: name, originalName: name, deletedAt: null };
  }

  function parseTrashIndexText(text) {
    try {
      const parsed = JSON.parse(String(text == null ? '' : text));
      const entries = parsed && parsed.entries;
      return entries && typeof entries === 'object' ? entries : {};
    } catch (e) {
      return {};
    }
  }

  // 还原时的同名冲突处理：`a.md` → `a (2).md`（插在扩展名之前，不破坏文件类型）
  function buildRestoreName(name, seq) {
    const base = baseName(name) || 'file';
    const n = Number(seq) >= 2 ? Math.floor(Number(seq)) : 1;
    if (n === 1) return base;
    const dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(0, dot) + ' (' + n + ')' + base.slice(dot) : base + ' (' + n + ')';
  }

  // 返回该文件应使用的代码块语言；Markdown 或未识别的类型返回 ''
  function getFileLang(nameOrPath) {
    const base = baseName(nameOrPath).toLowerCase();
    if (!base) return '';
    if (FILENAME_LANG_MAP[base]) return FILENAME_LANG_MAP[base];
    const dot = base.lastIndexOf('.');
    if (dot < 0 || dot === base.length - 1) return '';
    const ext = base.slice(dot + 1);
    return EXT_LANG_MAP[ext] || '';
  }

  // 是否为「按代码块显示的代码/配置文件」
  function isCodeFile(nameOrPath) {
    return !!getFileLang(nameOrPath);
  }

  // 是否可加入文档列表：Markdown 文档 或 代码/配置文件
  function isSupportedFile(name) {
    return isMarkdownFile(name) || isCodeFile(name);
  }

  function isImageFile(name) {
    return /\.(png|jpe?g|gif|svg|webp|bmp|ico)$/i.test(name);
  }

  function readFileText(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsText(file, 'utf-8');
    });
  }

  function debounce(fn, wait) {
    let timer = null;
    return function () {
      const args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, wait);
    };
  }

  function toast(message) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  // ---------- 键盘层栈：Esc 的唯一入口（v1.1.43） ----------
  // 为什么有这一层：改动前有 20 处 addEventListener('keydown')、22 处 Escape 分支，
  // 每加一个弹层都得去**别的**处理器里手写一句 `if (isPageEditorOpen()) return;` 让位
  // （§6.24 已真实回归过「一次 Esc 连关两层」：stopPropagation 挡不住同一节点上的兄弟监听）。
  // 现在「Esc 该关谁」只由这一张栈决定：
  //   · 弹层在自己的 openXxx() 里 pushLayer(名字, close)，在 closeXxx() 里 popLayer(名字)；
  //   · 唯一的 document 级 Esc 监听 handleEscapeKey() 只看**栈顶**，只调它的 close()；
  //   · close() 真正关掉那一层之后自己 pop —— 所以「需要二次确认」的层
  //     （整页编辑的丢弃确认）可以只消费这次 Esc 而**不**退出栈，一次 Esc 永远只影响一层。
  // 名字是字面量字符串（'settings-drawer' / 'page-editor' / 'file-menu' …）；
  // 同一层重复 push 只保留一份并移到栈顶（幂等：重复打开不该叠出两层）。
  const layerStack = [];

  function layerIndex(name) {
    for (let i = layerStack.length - 1; i >= 0; i--) {
      if (layerStack[i].name === name) return i;
    }
    return -1;
  }

  function pushLayer(name, close) {
    const i = layerIndex(name);
    if (i >= 0) layerStack.splice(i, 1);   // 已在栈里：先摘掉再压到栈顶（重新打开 = 最新一层）
    layerStack.push({ name: name, close: close });
  }

  function popLayer(name) {
    const i = layerIndex(name);
    if (i >= 0) layerStack.splice(i, 1);
  }

  function topLayer() {
    return layerStack.length ? layerStack[layerStack.length - 1] : null;
  }

  // 唯一的 document 级 Esc 监听。**它自己不 pop** —— 由各层的 closeXxx() 决定
  // （这正是「二次确认」能成立的原因：确认那一按只消费 Esc，层还留着）。
  // 栈空时什么都不做：保留浏览器默认行为，与改动前一致。
  function handleEscapeKey(event) {
    if (!event || event.key !== 'Escape') return;
    const top = topLayer();
    if (!top) return;
    event.preventDefault();
    event.stopPropagation();
    top.close();
  }

  // 由 bindEvents() 调**一次**（见 60-ui-init.js）。不要在各弹层里再各挂一份 Esc 监听。
  function bindEscapeLayerStack() {
    document.addEventListener('keydown', handleEscapeKey);
  }

  function download(filename, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 0);
  }
