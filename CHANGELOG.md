---

## [v1.1.48] - 2026-11-28
### 新增
- 浏览器打印 / 另存为 PDF（`Ctrl + P`）：`css/style.css` 末尾新增唯一一段 `@media print`，打印时只输出正文——工具栏、侧栏、设置抽屉、右键菜单与下拉菜单、PDF 预览弹层、整页编辑弹层、图片放大层、toast、插入预览线、代码块工具条全部 `display: none`；界面里没有「打印模式」开关，靠媒体查询覆盖所有打印入口（浏览器菜单 / 系统打印对话框 / 无头 `--print-to-pdf` 都算）。
- 正文适配纸张：`@page` 给 12mm / 10mm 页边距（不写 `size`，纸张大小仍由打印对话框选）；`#app` / `.layout` 由 flex 列换回块级流（原 `height: 100vh` 会把正文裁在一页内）；`.content` 去掉滚动容器；`.markdown-body` 取消屏幕阅读宽度（默认 900px 在纸上右侧空一大块）并铺满可打印宽度。
- 图片 / 表格 / 代码块不溢出纸面：图片 `max-width: 100% + height: auto`；表格由屏幕上的 `display:block + overflow:auto` 换回 `display: table`、`table-layout: auto`、单元格 `overflow-wrap: anywhere`（超长无空格串如 URL / base64 折行而不裁切），表头单独 `overflow-wrap: normal`（短表头被从中间断成 `IDX_C / OL_A` 很难读）；代码块 `white-space: pre-wrap + overflow: visible`，边框只加在 `pre` 上（与 `code.hljs` 各加一圈会成双线框）。
- 黑白友好与分页：正文 / 标题 / 链接统一黑字，链接加下划线（黑白打印里颜色信息会丢失）；表头与代码块保留浅灰底（`print-color-adjust: exact`）；标题 `break-after: avoid`、代码块 / 表格 / 引用块 / 列表 / 图片 `break-inside: avoid`，同时写老引擎兼容的 `page-break-*`。
- 分块编辑中未保存的 textarea **按正文外观打印**（白底黑字、折行、无边框），因为它承载的就是那一块正文——实测隐藏它会让那一段在纸上凭空消失。
- 新增 `tests/print_css_selfcheck.js`（92 条）：A 段打印段结构（唯一性 / 末尾位置 / 18 个界面选择器逐个点名 / 不许把 `.markdown-body` 与 `.content` 藏掉 / 拼错的 `.table-edit-tools` 不存在），B 段纸张适配约束逐条，C 段「不改变 PDF 导出」（`buildPdfCss` 唯一、导出源码不读 `style.css`、JS 里不许出现 `@media print` / `beforeprint` / `matchMedia('print')` / `print-open`），D 段真起无头 Edge `--print-to-pdf`：界面标记词零泄漏、正文标记词全在、长代码与长单元格尾部仍在、单页与多页分页都验；缺浏览器时明确 skip 而不谎报。已接入 `tests/run_all.js`（正向 11 项、反向协议 A 8 个），支持 `REVERSE=1`（取反后 79 项失败、退出码非零）。
### 说明
- **不改变现有 PDF 导出**：导出走 `buildPdfCss()` / `buildPdfDocumentHtml()` 的自包含产物，不读 `css/style.css`，两条路径各自独立；`@page` 边距也没有抄进 JS（同一个值两处各写一份必然走偏，`tests/print_css_selfcheck.js` C4 会拦住）。
- 为什么不用 JS 打印模式开关：打印入口不止一个，在 `beforeprint` 里改 DOM 需要配套的状态回滚，容易漏；CSS 媒体查询本身就能覆盖全部入口，且不新增 DOM、不依赖 JS。
- 暗色主题打印同样输出白底黑字（实测 `data-app-theme="dark"` 夹具的 PDF 填充色只剩黑 / 灰 / 白，与浅色夹具的文本输出逐字节一致）；字体族与打印纸张无关。
- 版本号升到 `1.1.48`（`src/60-ui-init.js` 与 `js/app.js` 的 `(v1.1.48)`、`index.html` 两处 `?v=1.1.48` 一致）；`js/app.js` 逻辑未变（`--diff` 与 `--checkall --baseline` 都零改动），这次改的是 `css/style.css` 与测试 / 文档。

## [v1.1.47] - 2026-11-25
### 新增
- **系统绝对路径（BUG.md BUG-01）**：设置抽屉「🔗 路径与链接」新增「工作区根目录的系统绝对路径」录入项（保存 / 清除各一键），默认目录下拉新增「🧭 工作区根路径…」主动入口。设置后右键「📋 复制文件路径」会拼出 `D:\notes\a.md` 这类系统绝对路径；未设置时仍复制工作区相对路径，并在菜单文案与 toast 里讲清「未设置工作区根路径，无法拼出系统绝对路径」。浏览器出于隐私不暴露所选文件夹的系统路径，所以这一项由用户手动填写一次，存在独立 localStorage 键（`markdown-viewer-workspace-root`），随时可改可清；另支持 `index.html?root=D:\notes` 由快捷方式带入。打开文件夹 / 设定默认目录成功后会在未设置时顺带询问一次（可取消，不阻断目录打开）。
- **素材集中到 `assets/`**：`hutao.ico` / `hutao-logo-300.jpg` / `hutao.jpg` 三份图标与水印素材从根目录移入新的 `assets/` 目录，根目录不再散落素材；代码、脚本与文档的引用一并同步。
- **`tools/gen_icon.py`**：从 `assets/hutao.jpg` 重新生成 6 帧 PNG ICO（16 / 24 / 32 / 48 / 64 / 128，每档独立 LANCZOS 缩放），自带 `--verify`（解 ICO 目录逐帧取图、比对尺寸与体积）。
### 修复
- **工作区根路径可以「选」了（BUG.md BUG-02，2026-11-26 补齐，版本号仍是 v1.1.47）**：设置抽屉「🔗 路径与链接」的输入框旁、以及「🧭 工作区根路径…」弹层里各新增「📁 选择目录」按钮 —— 点击后由本地服务器 `serve.py` 弹出**系统原生文件夹对话框**，选中的目录即作为工作区根路径，直接回填并保存（写入仍只走 `saveWorkspaceRoot()` 这唯一出口）。手输框保留作兜底：`file://` 打开、用 `python -m http.server`、Linux 缺 `zenity`、或用户点了取消时都不改已存值；按钮不可用时置灰并在 `title` 里写明原因，不再有「应用刚打开过这个目录，却要用户离开去资源管理器手抄路径」的重复劳动。
### 优化
- 图标清晰度改良（TASKLIST 第二项）：favicon、20px 工具条图标、48px 欢迎页图标统一改用多帧 ICO，小尺寸与高 DPI 下不再模糊，也不再有旧版单帧最近邻缩放造成的像素噪点。
### 说明
- **新增服务端接口（`serve.py`，只对 127.0.0.1 开放）**：`GET /api/session-token` 发一次性令牌，`POST /api/choose-dir` 弹对话框并回传选中路径（Windows `powershell -STA` + `System.Windows.Forms.FolderBrowserDialog`；macOS `osascript` 的 `choose folder`；Linux `zenity --file-selection --directory`）。四道闸门顺序固定：仅回环来源 → `Host` 必须是本机名且端口等于本服务 → `Origin` 必须是本页（`null` 拒绝）→ 自定义头 `X-MD-Chooser: 1`（逼出 CORS 预检，本服务不回应 `OPTIONS`）；令牌一次核销、1 小时过期。子进程一律参数数组 + `shell=False`，输出按 UTF-8 解码、失败兜 GBK；超时 `MD_DIR_CHOOSER_TIMEOUT`（默认 180s），同时只允许一个对话框（非阻塞锁 + `finally` 释放）。`serve.py` 末尾改为 `main()` + `if __name__ == '__main__'`，`import serve` 不再自动起服务（测试与复用纯函数才安全）。
- 新增 `tests/choose_dir_selfcheck.js`（135 条断言 + `REVERSE=1`）与 `tests/choose_dir_probe.py`（80 条事实断言，真跑服务端纯函数与 `choose_directory()` 的桩 subprocess）；`tests/workspace_root_selfcheck.js` 由 95 条扩到 116 条；`tests/run_all.js` 现为正向 12 项、反向 9 项有效。
- **版本与存档口径**：本次修复刻意**不升版本号**，仍是 v1.1.47；修复前那份未含「📁 选择目录」的构建已归档为 `backup/markdown-viewer-v1.1.47(bug).zip`（仅作历史保留，**请以新的 `backup/markdown-viewer-v1.1.47.zip` 为准**）。
- 图标哈希闸门与素材自检全部跟着改到 `assets/` 口径：`EXPECTED_ICON_HASH`（新 ICO 的 SHA-256）、`compute_icon_hash.py`、`all_backup.py` / `packup.py` 的哈希校验、`packup.py` 的运行时素材扫描（DIRS 新增 `assets`，`EXCLUDED_ASSETS` 登记 `assets/hutao.jpg`，便携版仍只用 300 版水印、不入原图）。
- 新增 `tests/workspace_root_selfcheck.js`（95 条断言 + `REVERSE=1` 反向通道），覆盖路径规范化 / 拼接 / 持久化 / `?root=` 参数 / 只问一次 / 文案随状态变 / 入口与回填 / 静态唯一实现；`tests/run_all.js` 现为正向 11 项、反向 8 项有效。

## [v1.1.46] - 2026-11-24
### 新增
- **顶部工具栏按「文件 / 编辑 / 输出」三组重排**（`index.html` 的 `.toolbar-group` + `.toolbar-sep`）：主操作（打开文件、打开文件夹、导出）带 `.btn-key` 加粗，低频辅助（默认目录、撤销改动、整页编辑、文本上色、取消颜色）降为 `.btn-quiet`（`--muted` 文字 + 透明背景），右侧视图区（重载、深浅切换、设置、收起工具栏）统一成 `.btn-icon`。按钮 id 一个未改；`#text-color-picker` 仍是 `#btn-apply-text-color` 的后代（`e.target === textColorPicker` 判据不变）；`#btn-toggle-dark` 保持裸 emoji（`updateDarkModeButton()` 用 `textContent` 覆盖，套图标盒会被破坏）。
- **统一图标盒**：新增 `.btn-ico`（16×16 固定盒、`line-height: 1`）与 `.btn-label`，工具栏按钮、侧栏三页签（`.tab-ico` / `.tab-label`）、设置抽屉与整页编辑的标题图标（`.ui-ico`）全部走同一套度量，emoji 与文字的基线和留白不再各自为政。
- **欢迎页改为行动优先的卡片**（`.welcome-card`）：图标 + 标题 + 一句副标题 +「打开文件」（主按钮）/「打开文件夹」两个入口 + 拖入提示 +「支持的格式与功能」折叠块。新按钮 `#welcome-open-file` / `#welcome-open-folder` 复用 `bindFileOpenEvents()` 里已有的 `openSingleFile` 与 `openFolderFlow`（后者由原 `#btn-open-folder` 的匿名处理器提出），不复制打开逻辑。
### 优化
- **阅读排版节奏**（`css/style.css` 与导出 HTML 的 `bodyStyles` 同步）：标题间距由「上下对称」改为「上大下小」（h1 `1.1em 0 0.6em` … h6 `1.5em 0 0.45em`）并统一 `line-height: 1.3`，标题与下一段更紧、与上一段更松；列表内嵌套列表与末段落的外边距归零（`li > ul/ol`、`li > p:last-child`）；表格列头加 `--sidebar-bg` 底以便与正文区分。PDF 导出的 `buildPdfCss()` 一行未动（§5.1 硬约束）。
- **响应式断点按实测按钮总宽重定**：`@media (max-width:1260px)` 只收 `.btn-quiet` 的文字标签，`@media (max-width:800px)` 收全部 `.btn-label` / `.btn-caret`，另有 960px（隐藏 `.brand-text`）、620px（工具栏内边距与分隔符收紧）、`max-height:560px`（欢迎页上边距收紧）。原 1080 / 780 两档是估算值，实测 1150px 与 781px 会折成两行（工具栏高度 47 → 89px）。
- 原生 `<input type="color">` 补 `:focus-visible` 焦点环（`.text-color-picker`）：浏览器自带的 0.8px auto 轮廓与相邻按钮的 2px 环不是一套语言。
### 说明
- 真渲染验收（`serve.py` + 内置浏览器）：1600 → 560px 共 17 个宽度全部工具栏单行、无右侧裁切；深浅主题对比度最低 4.56:1（浅）/ 4.63:1（深），均过 WCAG AA 4.5；560px 下 `#default-dir-menu`、`#export-dropdown-menu`、正文右键菜单及其二级菜单均 `clippedBy = null`（§6.9「祖先不得加 overflow」未被破坏）；`prefers-reduced-motion: reduce` 下新增元素的 transition 全为 0s。
- 回归：`node tools/split_app.js --checkall --baseline backup/markdown-viewer-v1.1.45.zip` 通过（11701 个原始非空行全部保留），`node tests/run_all.js` 正向 10/10、反向 7/7 有效；导出 HTML / PDF 均成功。
- 不改变任何功能语义：按钮 id、快捷键、菜单能力参数（§6.10）、文件操作路径全部原样；未引入外部字体、图标库或 CDN。

## [v1.1.45] - 2026-11-23
### 新增
- 整页编辑（`#page-editor`）打开时自动定位到「正文当前正在读的那一行」：先按大纲同款判定线（`OUTLINE_ACTIVE_OFFSET` = 96px，与 `updateOutlineActive()` 同口径）取 `.content` 视口顶部的源码行，再让 `textarea` 滚到该行、光标落在该行行首。读到中段点「编辑整页」不用再自己滚回去找那一段。
- 定位优先用镜像测量（`pageEditorMirrorScrollTop`）：隐藏 div 从 `getComputedStyle(textarea)` 抄字体/字号/行高/字距/`tab-size`/`overflow-wrap`，宽度取 `clientWidth − paddingLeft − paddingRight`（已排除滚动条），塞入「目标行之前的源码 + 零宽标记」，`marker.offsetTop` 即精确滚动量；超过 `PAGE_EDITOR_MIRROR_MAX_CHARS`（200k 字符）或镜像构造失败时回退「行号 × 行高」估算（`pageEditorEstimatedScrollTop`）；宁可差几行也不让编辑面停在第 1 行。
- 新增 `tests/page_editor_scroll_selfcheck.js`（68 项，真实求值 `pickSourceLineAtPoint` / `sourceLineStartOffset` / `collectSourceLineBlocks` / `resolvePageEditorLine` / `pageEditorScrollTopForLine` / `pageEditorMirrorScrollTop` / `applyPageEditorInitialSelection` / `openPageEditor` / `closePageEditorNow`，用最小 DOM 桩断言）；同时支持 `REVERSE=1`（断言取反）与 `MUTATE_FIRSTLINE=1`（把定位改回固定第 1 行时自测必须变红）。
### 优化
- 定位与优先级：`textarea` 的行首偏移和 `scrollTop` 一起给（只滚不落光标的话一按键就被浏览器拉回光标行）；顺序固定为「先读判定线（`.content` 还没被 `page-editor-open` 锁住）→ 弹层可见 → 写 `scrollTop` + `setSelectionRange`」，隐藏节点量不到布局，两步不能合并。
- 「定位不算修改」：不碰 `textarea.value`、不派发 `input` 事件，状态行与「未保存」标记仍只由内容是否真的变化决定，不会误触发两步放弃流程；`pageEditorTargetLine` 在 `closePageEditorNow()` 里清空，下一篇不继承上一次定位。
- 「已打开 → 只 `textarea.focus()` 再 return」分支原样保留：重复点「编辑整页」不会把用户正在滚的编辑面拽走。
### 说明
- 真渲染验证（`serve.py` + 内置浏览器，249 行 / 329 行长文档各一次）：滚到中段打开 → 编辑面顶部就是正文顶部那段、光标在该行行首（col 0）、`textarea.value` 与原文逐字节一致、「未保存」未触发；滚回顶部重开 → 显示第 1 行；含 1220 字符长 URL 的软换行段落单独验证：目标行与光标都在该 URL 行，编辑面顶部显示的也是它（镜像探测 `topLine = 166` 与实现一致）。没有外部依赖、不改变导出/保存路径。

## [v1.1.44] - 2026-11-23
### 新增
- **统一测试入口 `tests/run_all.js`（v1.1.44）**：一次跑完 8 个 `tests/*_selfcheck.js` + `tools/test_table_cells.js`，先正向、再 `REVERSE=1` 反向，逐项打印测试名称 / 退出状态 / 结果，最后给汇总表；任一正向失败、反向行为异常、进程错误、超时或信号终止都令整体非零退出（原来 9 个脚本各跑各的，§6 的 26 条回归没有统一闸门）。
### 优化
- **两种反向协议分别识别，不再靠「退出码非零」一刀切**：`file_menu_rename_selfcheck.js` 是自检反转协议（断言全红、但自检成功时以 **exit=0** 结束并打印「反向验证通过：检查器确实会失败」），runner 用「通过标记 + 失败计数 > 0 + exit=0」三者同时成立判定有效；其余 5 个是断言取反协议（预期非零退出且必须有 `✗` 断言失败证据）。**协议判定读的是源码里 `console.log(...)` 实际打印的标记**，只在文件头注释里提到该词不会误判。
- **无反向通道的 3 项明确标「未跑反向」**（`code_lang_picker` / `insert_kinds` / `table_editor` 未声明 `REVERSE=1`），`--no-reverse` 时逐项写「未运行（--no-reverse 已禁用反向通道）」，汇总里也单独说明，绝不静默通过。
- runner 加固：`spawnSync` 加 180s 超时（`RUN_ALL_TIMEOUT_MS` 可覆盖）与 64MB `maxBuffer`；子进程环境先清掉外部 `REVERSE` / `MUTATE_*` 再按需注入（外部环境污染不会改变判定）；无断言证据的非零退出按「进程异常（疑似崩溃/被信号终止）」上报而非「断言失败」；支持 `-v/--verbose`、`--help`，未知参数退出码 2；缺必需脚本时直接报错退出 2。
### 说明
- 版本号升到 **v1.1.44**（用户明确要求本次做版本升级 + 备份；此前按 §9.2「只改开发脚本不升版本号」的口径已与用户确认改为正式发版）。运行时源码只改了 `src/60-ui-init.js` 的版本字符串并 `--bundle` 生成 `js/app.js`，`index.html` 两处 `?v=` 同步为 1.1.44，**无任何行为改动**：`--diff` 与 `--checkall --baseline backup/markdown-viewer-v1.1.44.zip` 均逐行零改动，`scope_check` 通过。
- 反向覆盖实测：6/6 有效（断言取反 5 项：code_toolbar 82/82、file_menu_write 107/107、file_trash 120/120、layer_stack 95/95、test_table_cells 12 项；自检反转 1 项：file_menu_rename 81/81 全红且 exit=0 + 通过标记）。
- 故障注入实测（全部可恢复、验证后哈希还原）：改坏 `src/24-core-files.js` 的移动路径 `arrayBuffer()` → `text()` → runner 非零退出并点名 `file_menu_write_selfcheck.js`（2 项失败）与 `file_trash_selfcheck.js`（1 项失败）；往 `code_lang_picker_selfcheck.js` 注入一条必失败断言 → 点名该脚本「1 项断言失败」；`SIGTERM` 自杀与 5s 挂起脚本分别按「进程异常 / 超时」上报；另外三种反向坏味道（取反后仍全绿、反向通道崩溃、伪造自检反转标记）都被正确判为「反向无效 / 反向异常 / 反向自检异常」，整体非零退出。

## [v1.1.43] - 2026-11-21
### 新增
- **键盘 / Esc 统一层栈**：一个 `layerStack`（`pushLayer` / `popLayer` / `topLayer` / `handleEscapeKey`）+ **唯一的** document 级 keydown 监听（`bindEscapeLayerStack()`，在 `bindEvents()` 里第一个绑），各弹层在自己的 `openXxx()` 里入栈、`closeXxx()` 里出栈 —— 改动前是 20 处 `addEventListener('keydown')`、22 处 `Escape` 分支、8 处手写 `isPageEditorOpen()` 让位，再叠一个弹层必然复发「一次 Esc 关两层」（§6.24 已踩过一次）。
- 覆盖全部 9 类弹层：设置抽屉（`settings-drawer`）、整页编辑（`page-editor`）、语言选择面板（`code-lang-picker`）、表格面板（`table-cells`）、插入框（`insert-editor`）、文档列表菜单（`file-menu`）、正文菜单含二级菜单（`content-menu`）、图片灯箱（`image-lightbox`）、PDF 预览（`pdf-preview`）、重命名弹层（`prompt-dialog`）。`handleEscapeKey` **只调栈顶的 `close()`、自己绝不 pop** —— 所以整页编辑的「两步放弃」仍然成立：第一次 Esc 只把按钮改成「⚠ 放弃修改」并留在栈里，第二次才真的关（层还在，就不会被下一层抢走 Esc）。
- `pushLayer` 遇到同名层先摘掉再压顶：重复打开同一弹层不会叠出两层，重新打开等于「最新一层」。
### 修复
- **`📋 复制` 自动去掉每行开头的 shell 提示符**（本版唯一允许的可见行为变化）：命令行记录里每行都顶着 `$ `，粘进终端要逐行删。新增纯函数 `stripShellPromptLines()` + `copyCodeTextFor()`（`src/23-core-parse.js`，工具条函数旁边），复制分支改调后者。
- **按语言门控**：仅当 `normalizeFenceLang()` 归一后是 `bash`（`sh`/`shell`/`zsh`/`ksh`/`console`/`terminal` 早已归一为 `bash`）才剥；`python`/`json`/`text`/`conf` 等原样复制 —— 绝不跨语言猜「开头的 `$` 是不是提示符」。
- **只认列 0**：行首 `$` + 一个空格/制表符 → 去掉 `$` 与那一个空白，其余（含后续缩进、行尾空格）逐字节保留（`$   ls -l` → `  ls -l`）；行首只有 `$`（纯提示符行）→ 整行去掉、不留空行；缩进里的 `$`、`$PATH`/`$$`/`$(` 一律不动；`#` 不处理（bash 里它同时是注释，与 root 提示符无法区分）。
### 优化
- 新增 `tests/layer_stack_selfcheck.js`（95 项断言）：把 `src/` 里**真实的** open/close 函数与真实层栈一起求值，用最小 DOM 桩真跑，断言每个弹层按一次 Esc **只关最上面那一层**（含「灯箱开着时 Esc 不会连带关掉下面的抽屉」「正文菜单二级菜单先收、主菜单留在栈里」「整页编辑第一次 Esc 只武装」）。Esc 的正确性完全由层栈决定、与渲染无关，所以按 §7 不开浏览器即可充分验证。
- `tests/code_toolbar_selfcheck.js` 扩到 82 项：新增 B2 段覆盖 `$ echo hi` → `echo hi`、`$   ls -l` → `  ls -l`、纯 `$` 行整行消失、`$PATH` 不动、`# apt update` 不动、CRLF、`sh`/`console` 别名同样剥、`json`/`python`/无语言块逐字节相等、以及端到端点一次复制按钮的行为（`pre` 属性与 `code.textContent` 都没被改）。
- `tests/code_lang_picker_selfcheck.js`（119 项）与 `tools/test_table_cells.js`（106 项）改成通过 `handleEscapeKey` 驱动 Esc：这两个弹层不再自己挂 document 级监听，原来的「监听器数量」断言换成断言层栈内容。
### 说明
- 反向验证四条通道全部成立：`REVERSE=1`（断言取反）在 `layer_stack_selfcheck`（应失败 95/95）、`code_toolbar_selfcheck`（应全红）都变红；`MUTATE_STACK=drain`（把「只关栈顶」改成「一次 Esc 关整栈」）让层栈自测失败 12 项，其中一条正是「图片灯箱没有被同一次 Esc 连带关掉」；`MUTATE_PROMPT=firstline`（只剥第一行）失败 12 项、`MUTATE_LANG=all`（不分语言一律剥）失败 4 项、`MUTATE_COPY=innerhtml` 失败 4 项。
- 「Esc 层栈零行为变化」的唯一证据是 `--checkall`：对 v1.1.42 基线跑 `node tools/split_app.js --checkall --baseline backup/markdown-viewer-v1.1.42.zip` → 逐行解释差异（1 行版本号 + 8 行有意修改（`KNOWN_FIXED`）+ 43 行整函数重写（`REWRITTEN_FUNCS` 新增 v1.1.43 一段）），`✓ 原始 11457 个非空行全部保留且顺序一致`，scope_check `✓ 无跨作用域引用`。
- 4 处**元素级** `Esc → textarea.blur()`（代码块 / 代码文件 / 行内文本 / 整份代码文件编辑）**有意保留**：它们是「取消这一格的编辑」而不是弹层，层级语义不同，并入层栈会跟弹层抢 Esc。
- 改了 `js/app.js`（与 `src/` 片段同步），请 `Ctrl + F5` 强制刷新。

## [v1.1.42] - 2026-11-20
### 新增
- **删除文件走 `.trash/` 回收站，不再真删**：右键「🗑️ 删除到回收站」把文件**移动**到工作区根的 `.trash/<时间戳>-<原名>`（同一秒同名冲突序号插在时间戳之后，原名仍可解析），原路径消失、内容逐字节不变。`removeEntry()` 在 File System Access 下不可恢复、撤销栈只有 20 步且不跨文件，直接删掉用户笔记是不可接受的失败模式。
- **侧栏第三个页签「🗑️ 回收站」**：列出全部已删文件（名字 / 原路径 / 大小 / 删除时间），每条带「↩ 还原」；底部「🗑️ 清空回收站」。
- **还原：放回原目录**。`.trash/index.json` 记 `originalPath`/`originalName`/`deletedAt`；索引丢失或坏掉时从文件名兜底还原到根目录并在 toast 里说明。原目录已不存在 → 落根目录 + toast 明说。原处已有同名文件 → 用 `a (2).md`（序号插在扩展名前，不破坏文件类型；**绝不能** `create:true` 静默覆盖，那是数据丢失）。还原后自动展开原目录、重新写回文档列表与阅读现场。
- **删除/还原/清空都按「磁盘是事实来源」处理**：磁盘动作失败就 toast 报错并保持列表不动（要么都改、要么都不改）；回收站页签每次切进来都重读磁盘（可能被别的窗口/手改过）。
### 修复
- **清空回收站要两次确认**：第一次点只把按钮改成「⚠ 确认清空（不可恢复）」并 toast 讲清后果，第二次点才真删；4 秒无操作或切走页签自动复位（回到「🗑️ 清空回收站」）。不用 `window.confirm`，与整页编辑「两步放弃」同一口径。
- **快照模式（`webkitdirectory` / 无写权限）如实拒绝**：删除 / 还原 / 清空一律 toast 讲清「请用「打开文件夹」重新授权」并返回失败，**不假装成功**（§6.11 / §6.14：宁可如实告知，也不静默给出过期状态）。此时菜单里「删除到回收站」**置灰并带 title 说明原因**（§6.4：宁可显示置灰项，也不要让功能消失），另给「🗑️ 从列表移除」这条快照模式唯一可用的出口。
- **删的正是当前文档时**：回欢迎页 + toast **点名**删了哪个文件，并清掉 `readingState.lastPath` / `scrollByPath[该文件]` / `searchTextCache[该文件]`，否则下次刷新会去找一篇已被移走的文档。若正在整页编辑，同时 `closePageEditorNow()` —— 弹层里是已被移走文档的内容，再按 Ctrl+S 会拿新路径写旧内容（§6.24 第 4 条最危险那类 bug）。
- **`.trash/` 从所有索引入口排除**：`indexFiles` / `indexWrappedFiles` / `performContentSearch` / `listWorkspaceDirs`（「移动到…」的目标候选）、以及目录遍历源头 `listFilesFromDirectoryHandle`（整枝跳过）、浏览器缓存快照 `buildFolderSnapshot` 与 `restoreFromSnapshot`。判据 `isTrashPath()` 认**任意层级的 `.trash`**，不只是根前缀 —— 兼容模式下路径是 `选中目录名/.trash/a.md`。漏一个入口，删掉的笔记就会重新出现在列表或搜索里。
- **侧栏三个页签的连带修复**：`#file-count` 在回收站页签下由 `renderTrashPanel` 写「N 项」，`renderTree` 不再覆盖它（否则切过去计数显示成「N 个文件」）；切回文档列表重新 `renderTree()` 还原文件计数。`.sidebar-tab` 加 `min-width:0` + 省略号，侧栏拖到 220px 时三个页签不再溢出被裁。
- **「复制文件路径」仍是工作区相对路径**：浏览器的 File System Access API 拿不到所打开文件夹的系统绝对路径（`showDirectoryPicker()` 返回的句柄只有 `name`，规范无任何 API 给出 `D:\notes`），所以这是**能力边界**而不是 bug。已在 `BUG.md` 记 BUG-01（绕过方案是用户手动填一次工作区根目录、前端拼绝对路径；排期在 v1.1.43 之后）。
### 优化
- 回收站样式（`css/style.css`「回收站（v1.1.42）」段）刻意不复用 `.file-item`：每条要两行元信息，行内「还原」按钮也不是 flex 容器（§6.25 同款道理）。
- 新增 `tests/file_trash_selfcheck.js`（120 项断言），真实跑抽取出来的函数：虚拟 FS + 异步 `entries()` 迭代器 + `removeEntry(recursive)` 真删，覆盖二进制字节一致性（测试里刻意含 `0xFF`/`0x00`/代理字节，任何 `text()` 往返都会改坏）、同名不覆盖、索引丢失兜底、只读拒绝、两步确认（真跑 `bindTrashEvents` 的点击回调而不是只做字符串断言）、静态约束。`REVERSE=1` 反向验证成立（应失败）。
### 说明
- 回收站只收**文件**；`.trash/` 目录本身不可打开、不可移入垃圾桶。
- 改了 `js/app.js`（与 `src/` 片段同步），请 `Ctrl + F5` 强制刷新。
- `all_backup.py` 的 `SKIP_ROOT_FILES` 加入 `BUG.md`（本机临时缺陷清单，文件头写明「不保存、不上传、修完即删」），与构建产物同口径不备份。

## [v1.1.41] - 2026-11-20
### 优化
- **代码块工具条去掉图标**：`📋 复制` → `复制`。v1.1.40 的 emoji 在 12px 行里自带彩色字形、基线也对不齐，与低调的阅读辅助工具条不协调；按钮本来就有 `title` 说明用途，去掉图标不损失信息。
- **折行按钮配色改成和复制一样**：删掉 `.code-toolbar-btn.is-on { color: var(--accent) }` 规则与按钮上的 `classList.toggle('is-on')`，两个按钮统一走 `.code-toolbar-btn` 的 `var(--muted)`（hover / focus 时一起变化），不再一蓝一灰。开 / 关状态仍由文案（「折行：开 / 关」）与 `title` 表达，状态可辨识性不变。
- 设置抽屉里的提示文案**没有改动**：它提到的「⇄ 折行」正是折行按钮的实际文案，改它反而会让说明与按钮对不上。
### 说明
- 折行按钮的 `⇄` 符号**保留**：它不是彩色 emoji，只是普通符号字形，去掉后「折行：开」会与语言徽标混淆；本次只处理复制按钮的图标与配色割裂。
- `tests/code_toolbar_selfcheck.js` 同步更新（49 项）：新增「复制按钮是纯文字、不含 emoji」「CSS 已无 is-on 规则」「不再切换 is-on 类」三项，`REVERSE=1` 仍全红。
- `tools/split_app.js` 的 `KNOWN_FIXED` 登记 v1.1.40 被有意替换的两行（去掉 `📋` 的复制按钮、删掉的 `is-on` toggle），`--checkall` 对 v1.1.40 基线仍可逐行解释。
- 只改 `src/23-core-parse.js`、`css/style.css`、`index.html` 与自测；工具条位置、`pre` 属性和复制取的字节都没动。改了 `js/app.js`，请 `Ctrl + F5` 强制刷新。

## [v1.1.40] - 2026-11-20
### 新增
- 代码块工具条（正文围栏块与「整份代码文件」两条渲染路径都生效）：`📋 复制` 读 `code.textContent` —— 高亮 span 不影响取文，取回内容与源码逐字节相等（含缩进与行尾空格）；语言徽标显示 `normalizeFenceLang()` 归一后的名字，无标记时写「无语言标记」、不伪造高亮；`⇄ 折行` 在 `pre-wrap` / `pre` 之间切换。
- 设置 →「阅读与显示」新增「代码块自动折行」开关（`state.settings.codeWrap`，默认开 = 历史外观），落到 CSS 变量 `--md-code-wrap`；它与工具条上的「⇄ 折行」是同一个开关，改任一处另一处同步。
- 导出 HTML / 导出 PDF / PDF 预览统一从 clone 里剥掉工具条（`stripCodeToolbarsForExport()` 挂在 `inlineImagesForExport()`），产物与旧版一致。
- 新增 `tests/code_toolbar_selfcheck.js`（44 项）：两条路径都出工具条、复制内容逐字节相等、徽标文案、折行写回、`data-source-*` 未被改写、导出剥离；`REVERSE=1` 全红、`MUTATE_COPY=innerhtml` 能让「逐字节相等」变红。
### 修复
- 修复「设置 → 外部链接在新窗口打开」后点击外部链接时，**原本窗口也被导航到外部链接**：`window.open(url, '_blank', 'noopener,noreferrer')` 的 features 带 `noopener` 时规范要求**恒返回 `null`**，旧代码却拿返回值判断「弹窗被拦截」并兜底 `window.location.href = href`，判据永真 → 每次点击都多跳一次。现在只开新窗口、不再兜底导航（处理器仍在点击同步栈内，属用户手势，不会被拦截）。
### 说明
- 工具条**不包外层 wrapper**：Markdown 围栏的 `pre` 一旦被 `div` 包住，`getTopLevelBlock()` 会认到 wrapper，右键菜单 / 编辑 / 删除 / 插入锚点全部失效（§6.20 依赖 `pre[data-source-line]`）。工具条是 `insertBefore(bar, pre.firstChild)` 放进 `pre` 内部的 flex 条（`position: sticky` 顶在上方），`pre` 自身属性一个没动；实测工具条底边与首行代码顶边零重叠（`bar.bottom == code.top`）。

## [v1.1.39] - 2026-11-19
### 新增
- **笔记库写操作补全：新建文档 / 新建文件夹 / 移动到…**：文件树标题栏新增 `＋` 入口，右键菜单按目标分三种（文件 / 目录 / 树空白处）。右键目录项时新建到该目录下，右键文件时新建到它所在目录。名字校验与重命名共用同一套规则（`validateEntryNameShape`），输入即校验、非法时确认按钮置灰。
- **新建走「先进列表、后写磁盘」**：失败按 path 精确回滚，磁盘上的半成品一并清掉，绝不留下「磁盘上有、列表里没有」的孤儿文件。新建的空文档会在磁盘上真落一个 0 字节文件 —— 只加列表的话，写回内容时 `getFileHandle` 不带 `create` 会 NotFoundError，刷新一次文档就没了。
- **移动到…**：目标目录用下拉选（根目录 + 所有已知目录，自动排除文件当前所在目录），底层是「二进制读 → 建目标 → 写 → 删源」，**不用** `FileSystemFileHandle.move()`（该方法在 Chromium 里只为 OPFS 实现，普通目录句柄恒没有它）。移动后 `item.path` / `currentPath` + `document.title` / 阅读现场（`lastPath` + `scrollByPath`）/ `searchTextCache` 四处一起搬。
- **空目录也能出现在文件树里**：新增 `state.folders`，`buildTree(files, extraFolders)` 先把它们铺成目录节点；`listFilesFromDirectoryHandle` 现在会把目录自身也记一条（`dir: true`），所以重载目录、缓存快照重启后新建的空文件夹仍在 —— 文件树是拿文件路径反推的，空目录反推不出来。
### 修复
- **目标同名的移动会静默覆盖**：`getFileHandle(name, { create: true })` 对已存在的文件是覆盖而不是报错，等于数据丢失。现在移动前先不带 `create` 探一次存在性并拒绝；列表层与磁盘层各判一次（列表挡住「树里已有」，磁盘挡住「树里没索引的同名文件」）。
- **弹层状态变量改名**：`renameDialogOpen` → `promptDialogOpen`（骨架已由重命名 / 新建 / 移动到… 三处共用）；`isRenameOpen()` 的名字与语义保持不变，既有调用点不受影响。
### 优化
- 重命名弹层的骨架抽成 `buildDialogShell()`，`showRenameDialog` 退化成薄壳，新增 `showCreateDialog` / `showMoveDialog` 复用同一层：Esc 一次只关最上面那一层，同一时刻只允许一层。
- 菜单 HTML 改用 `menuItemHtml()` + `joinMenuGroups()` 生成：空组自动省略，永远不会出现「两条分隔线相邻」或开头/结尾的孤立分隔线；能力不足（快照模式）的条目一律留在菜单里置灰并用 `title` 写明原因，而不是让功能消失。
### 说明
- 快照模式下写盘不可能（浏览器不允许脚本重写用户选过的目录），创建与移动一律如实拒绝并引导「打开文件夹」重新授权，不会只往内存里塞条目假装成功。
- 新增自测 `tests/file_menu_write_selfcheck.js`（107 项断言，`REVERSE=1` 反向验证同样成立）：桩化目录句柄真实执行建 / 移 / 回滚，断言删源在写完之后、失败清理半成品、四处路径迁移、菜单分组与置灰原因。

## [v1.1.38] - 2026-11-18
### 新增
- 文档列表右键菜单新增「📋 复制文件路径」：把该文件的工作区相对路径（如 `notes/子目录/a.md`）写进剪贴板，复用 `copyTextToClipboard`（`navigator.clipboard` 不可用时回退 `execCommand`）；拿不到路径时该项不渲染，而不是渲染后点不动。
- 重命名从 `window.prompt` 换成页面内小弹层 `showRenameDialog()`：预填原名并全选，输入即校验（空名 / 含斜杠或反斜杠 / 与同目录其它文件重名 / 名字没变 → hint 报错且确认按钮置灰），`Enter` 确认、`Esc` 取消，一次 `Esc` 只关最上面那层。
- 新增纯函数 `buildFileMenuHtml()`（三个独立布尔 `canCopyPath` / `canRename` / `canRemoveFromList`，不复用语义不同的参数）与 `validateRenameName()`，菜单条目改由 JS 生成，`index.html` 的 `#context-menu` 变成空壳容器。
### 修复
- **重命名真正改磁盘了**：旧实现只调 `fileHandle.move()`——该 API 在 Chromium 里只为 OPFS 实现，用户选的普通目录句柄 `typeof move !== 'function'`，于是永远走「只改列表」，刷新/重载目录后又变回旧名。现在改成 `renameEntryOnDisk()`：`getDirectoryHandleByPath` 取父目录 → 查询/申请 `readwrite` 权限 → 按**二进制**（`arrayBuffer()`）读旧文件 → `getFileHandle(new, {create:true})` 写入 → `close()` → **最后** `removeEntry(旧名)`；写入中途抛错会清掉半成品并保留旧名，列表名一点都不动（磁盘与列表要么都改、要么都不改）。
- 改名后一起迁移引用：`state.files` 的 `name`/`path`、`state.currentPath`、`document.title`，以及阅读现场的 `lastPath` 与 `scrollByPath` / `searchTextCache` 键（新函数 `migrateReadingStatePath()`）；被改名的正是当前文档时按新路径 `openFile(item, true)` 重开并保留滚动位置。
- 右键菜单摆放不再用写死常数：删掉 `Math.min(x, innerWidth - 180)` / `Math.min(y, innerHeight - 100)` 与常量式 `cssText`，改由 IIFE 顶层的 `clampMenuIntoViewport()` 按**实测高度**夹进视口（§6.9），窗口底部/右侧右键时最后一项不再被裁；正文菜单里那份嵌套定义一并搬到顶层，两处共用一个实现。
### 优化
- 文件菜单按「普通项 / 危险项」分组：复制文件路径 → 重命名 → 分隔线 → 🗑️ 从列表移除，观感与正文右键菜单一致；`#context-menu` 不再写内联样式，全部交给 `.context-menu` 样式表，避免内联与样式表两份慢慢走偏。
- 快照模式 / 没有目录句柄 / 权限被拒时如实提示「只改了列表名」并说明原因，不再含糊地说「已重命名（仅当前列表）」。
### 说明
- File System Access API **没有 rename、也拿不到磁盘绝对路径**，所以重命名是「新建 → 写入 → 删旧」模拟，「复制文件路径」复制的是工作区相对路径（菜单文案不写「绝对路径」）。
- 新增 `tests/file_menu_rename_selfcheck.js`（81 项检查：桩化目录句柄后真实执行 `renameFile`，并断言菜单按实测尺寸夹进视口），并做了两次变异反向验证（删掉「删旧名」那行 / `arrayBuffer()` 换成 `text()`）确认自测会变红。
- 改了 `js/app.js`，请 `Ctrl + F5` 强制刷新。
- 补充 `AGENTS.md` §6.26：`FileSystemFileHandle.move()` 只为 OPFS 实现（重命名只能「新建→写入→删旧」）、菜单摆放只保留 `clampMenuIntoViewport()` 一份、顶层函数写成多行函数体（`scope_check.js` 按缩进配对大括号）。

## [v1.1.37] - 2026-11-18
### 修复
- 表格单元格编辑的控件排版错乱：列头的 ＋ / － 竖着堆在第一列、整行错位。原因是给 `th`/`td` 直接加了 `display: flex`，而控件格一旦不是 `table-cell` 就会退出表格布局。现在控件格保持表格单元格，flex 只加在内层 `span.table-edit-ops` 上，每列的 ＋ / － 正常对齐到自己那一列。
- 列头角格 `#` 从最左改到最右：行尾 ＋ / － 落在表格最右一列，角格放最左会整体错开一列。
- 「点编辑什么都不改，第一列却被清空成空表格」：进入编辑态时曾**递归**收集格内文本节点，会把 `<strong>`/`<a>`/`<code>` 内部那个文本节点当成 host，随后这些元素又被 `display: none` 隐藏 —— host 不可见、`cellValue()` 跳过隐藏元素读出空串，于是判定成「改过了」，保存就把这一格写成空值。现在只收**直属层级**的文本节点，没有就新建一个空 host；不改动即零写入。
### 优化
- `tools/test_table_cells.js`：新增 v1.1.37 回归用例（带 `<strong>` 的表头格进入编辑后不改动保存 → 必须零写入、首列内容不变），DOM 桩补上 `querySelectorAll('*')` 通配（此前进编辑态的「隐藏格内元素」在桩里是空操作，反向验证压不到这个 bug）；`btnOf` 改为从内层 `span.table-edit-ops` 取按钮，并断言控件格只放一个内层 span、角格在最后。正向 104 项全通过，`REVERSE=1` 时 12 项变红（含本 bug 的 3 项根因变异）。
- `tests/table_editor_selfcheck.js`：新增 8 项静态约束（flex 只在 `.table-edit-ops`、`.table-edit-colops/-rowops` 不得是 flex 容器、角格追加在列头末尾、不再递归收集文本节点），共 102 项断言。
### 说明
- 这轮只改 `css/style.css` 与 `src/31-core-block.js` 的 `startEditTableCells`，数据结构与源码写回口径未变（仍走 `cutRowSegments` / `splitCellPad`，逐字节保留未改动部分）。
- 刷新页面请 `Ctrl + F5`（`?v=` 已同步到 1.1.37）。

## [v1.1.36] - 2026-11-18
### 新增
- 表格「✏️ 编辑」（单元格就地编辑，v1.1.31）支持增删行列：每列表头一格 ＋/－ 在右侧插入一列或删除该列，每行行尾一格 ＋/－ 在下方插入一行或删除该行，表格底部另有「＋ 加行 / ＋ 加列」在末尾追加。
- 符号与交互沿用 v1.1.33「插入表格」面板（同一套 ＋ / －、删除项 is-danger、不能删时置灰并写明原因），不另造一套。
- 加列会同时改表头、分隔行（沿用相邻格的对齐标记 `:---` / `:---:` / `---:`）与全部数据行，不会再出现「表头 4 列、分隔行 3 列」的错位；行/列结构变化走新增纯函数 `applyTableStructOp()`。
### 修复
- 空格子不再把整张表退回源码编辑：v1.1.31 里任何空格子都会 `bail` 到 `startEditTableSource`，而加行/加列造出来的正是空格子 —— 现在空格子先补一个空文本节点再进入编辑，可以接着往里填。
- 结构变化不再触发「段数与表头不一致」的整体降级：结构修改统一经 `applySourceChange()` 写回源码并**一次**入撤销栈，然后按新行号重新进入单元格编辑、把焦点落到新格上。
### 优化
- 点表格内部（含新加的 ＋/－ 控件）不再被文档捕获阶段的 `pointerdown` 当成「点了表格外」而立刻保存退出；控件自身也 `preventDefault` + `stopPropagation`，点一下不会丢焦点。
- 结构操作前先把「改了但还没保存」的格子同步进源码，避免加一列把刚打的字一起冲掉。
- 删到只剩一行数据行 / 一列时，对应 － 按钮置灰，并在 `title` 里写明原因（Markdown 表格必须有数据行与列，删完就不是表格了）。
### 说明
- `tools/test_table_cells.js` 扩到 96 项断言：`applyTableStructOp` 的四种操作、加列时分隔行沿用相邻对齐标记、只剩一行/一列被拒、格内 `**粗体**` / `` `a|b` `` / 转义 `\|` 逐字节保留、控件注入、点 ＋/－ 只写一次源码、未保存改动不被冲掉、控件 `pointerdown` 拦截、点表格内部不算「点表格外」、完全没有文本节点的空格子也能进编辑并落盘。
- `tests/table_editor_selfcheck.js` 加 25 项（共 94 项）：结构与 CSS 钩子断言，确保 ＋/－ 符号、`is-danger`、置灰、`applySourceChange` 单一入口、空格式子可编辑不会退化。
- 反向验证：`REVERSE=1` 时 9 项变红，其中 3 项正落在加列的分隔行同步路径上（把 `sepTextFor` 换回空格即失败）、1 项落在「空格式子不许吞掉新值」上，确认结构同步与空格式子编辑确实被测到。
- `all_backup.py` 把 `hutao.jpg` 加进 `SKIP_ROOT_FILES`：它是 PDF 水印原图（1022×1022 / 127KB），便携包只用 `hutao-logo-300.jpg`（`packup.py` 的 `EXCLUDED_ASSETS` 早已登记同一件事），不属于源码快照。

## [v1.1.35] - 2026-11-17
### 优化
- `all_backup.py` 备份时跳过 `__pycache__` 目录（任意层级）：CPython 字节码缓存由解释器自动生成、随 Python 版本变化，不属于源码快照；实现上用 `SKIP_DIR_NAMES` 对 `os.walk` 的 `dirs` 剪枝（不进入目录），再加一条路径级兜底过滤，避免插件式漏网。

## [v1.1.34] - 2026-11-17
### 优化
- **「更改类型」直接列出全部类型，不再按输入框内容筛选**：旧实现是 `input` + `<datalist>`，候选跟着输入框内容走，而打开时输入框又被填成当前语言标记 —— 一旦这个标记不在候选表里（手写的 ` ```mermaid `、` ```golang `、` ```Plain Text ` 之类），候选就被筛成空列表，用户必须先清空输入框才能重新看到选项。现在改成固定面板，候选恒定全量可见；输入框移到面板底部，只负责「自定义类型」，且完全不参与筛选。
- **类型清单改成分组数据 + 单一数据源**：新增 `CODE_LANG_GROUPS`（通用 / Shell 脚本 / 编程语言 / 数据标记 / 配置 / 查询），`CODE_LANG_SUGGESTIONS` 改为由它按序去重派生，`getInsertLangDatalist()` 仍读后者，插入框的语言补全未受影响。表里**只列规范名**（`bash` 而不是再摆 `sh`/`zsh`，`python` 而不是 `py`）—— `normalizeFenceLang` 本来就把别名归一，重复摆一份只是让人多犹豫一次；要用别名走底部自定义框。
- **选取界面重做**：遮罩 + 面板浮层（`role="dialog"` / `aria-modal` / `aria-label`），头部显示「当前：X」（无标记时写「当前：无语言标记」）、候选按组排成两栏药丸按钮、底部「自定义」+「应用」。全部样式落到 `css/style.css` 的 `.code-lang-*`，不再有任何内联 `style.cssText`。分组标题不做 `text-transform: uppercase`（「Shell / 脚本」会变成「SHELL / 脚本」）；候选容器用 `grid` 等宽分栏，长短不一时边界也整齐；`@media (max-width: 560px)` 回单栏并把「自定义」标签独占一行。
- **当前类型能落到对应项**：先按字面匹配，匹配不到再按 `normalizeFenceLang()` 归一比对，所以 `Plain Text` → `text`、`yml` → `yaml`、`js` → `javascript` 都能正确高亮；两者都不命中（`mermaid` 这类自定义类型）则不高亮任何一项，改把当前值预填进自定义输入框。初始焦点落在当前项上。
### 新增
- **键盘操作**：方向键在候选间循环移动、`Home`/`End` 到首尾、`Enter`/空格选中、`Esc` 取消；焦点在输入框时方向键交给输入框（面板不抢键）。
- **`tests/code_lang_picker_selfcheck.js`**（113 项断言）：分 5 段 —— 候选清单、**候选不受当前类型影响**（本次修复的核心）、当前项高亮（含三种别名与未知类型）、交互（单击 / 自定义 / `Enter` / 应用 / `Esc` / `✕` / 点遮罩 / 点面板内部不关 / 幂等 / 键盘导航）、结构与 CSS 钩子（含 `var(--x)` 变量是否真实存在于 `:root`）。
- **反向验证两次都变红**：① 把候选生成改回「按当前类型筛选」→ 7 项失败，且失败信息正好复现用户报的现象（只剩「无语言标记」一枚）；② 关掉归一化高亮分支 → 4 项失败（三种别名 + 未知类型预填）。恢复后全绿。
### 说明
- `Esc` 兜底监听挂在 `document` **捕获阶段**并 `stopPropagation`，一次 `Esc` 只关这一层。已用无头 Edge 实测确认：捕获阶段 `stopPropagation` 能阻止同一 `document` 上的冒泡监听（日志只剩 `["capture"]`），因此不需要再去 `src/60-ui-init.js:2111` 的全局处理器里加让位判断。
- 浅色 / 深色 / 两栏 / 480px 窄屏四种情形都用无头 Edge 截图确认过（面板层级、遮罩、间距、按钮排布）。
- `tools/split_app.js` 的 `REWRITTEN_FUNCS` 登记 `showCodeLangPicker` —— 整函数重写；函数区间的起点会向上扩到「上一条非空行之后」，旧的 `CODE_LANG_SUGGESTIONS` 常量与它的两行注释一并被覆盖。

## [v1.1.33] - 2026-11-16
### 新增
- 插入表格改为**可视化编辑面板**：不再给用户看 Markdown 源码，表头与数据行以**渲染后的表格样式**呈现（表头灰底、边框、可横向滚动的表格容器），每个单元格是一个输入框，所见即所填。
- 面板底部新增「＋ 加行 / ＋ 加列」，每行右侧「＋/－」加删行、每列表头「＋/－」加删列，右下角实时显示「N 列 × M 行」。加删列时表头、分隔行、所有数据行同步增删，不会出现「表头 4 列、分隔行 3 列」这种会把表格渲染坏的状态。
- 只保留一行数据行时拒绝删行、只剩一列时拒绝删列，并在面板底部写明原因（避免删空后表格从 Markdown 里消失）。
- 在已有表格上插入时，面板会先读出该表格的内容供修改；纯文本格子落盘成 `| a | b |`，与 v1.1.32 的模板逐字节一致。
### 修复
- 单元格里含 `|` 时，落盘写成 `\|`（渲染器只认这种转义），渲染出来仍是 `a|b` 而不是被切成两列。
- 单元格里含 `*` `_` `~` `` ` `` `\` 等内联记号时，落盘改用 HTML 实体写法，渲染后显示的是字面文本（例如 `a*b` 不会被渲染成斜体），面板回读仍是原文。
### 说明
- 新增自测 `tests/table_editor_selfcheck.js`（69 项断言）：覆盖单元格切分/转义、grid↔源码往返、加删行列、含 `|` 的格子、真渲染器（整份 `js/app.js` 求值后喂源码）以及面板结构（断言面板里没有 textarea、没有 contenteditable，即「对用户隐藏源码」）。两次反向验证（关掉实体转义、加列时不扩 align）均按预期让测试变红。
- 渲染器的行内代码只支持单反引号 `/`([^`]+)`/`，所以格子里的特殊字符用 HTML 实体而不是行内代码包裹 —— 后者会渲染成 `<code> </code>` 加裸文本。

## [v1.1.32] - 2026-11-16
### 新增
- 右键「插入」菜单从 2 种对象扩展为 4 种：新增**表格**（📊，模板含 3 列表头 + `| --- |` 分隔行）与**注释块**（💬，逐行加 `> ` 前缀）。表格缺分隔行时自动按表头的列数补一行——缺了它渲染器只当普通段落，等于「点了插入却没有表格」。
- 表格插入按「相邻行会不会被吞」补空行：上方是表格行时必须补（否则新表头被并进上一张表的表体），上下是段落时补空行隔开；紧贴列表项 / 围栏 / 标题则不补（它们自带块边界）。注释块与围栏同口径，段落旁补空行避免被并进同一个 `<blockquote>`。
- 插入菜单从 4 项变 8 项，窄窗口下放不下：二级菜单在可用宽度不足 230px 时改为**两项一行折行**，并新增分组标签「⬆️ 在上方插入 / ⬇️ 在下方插入」；高度仍放不下时按 27→24→22px 逐级压缩行高，最后整体上移贴住视口底部。
### 修复
- 右键菜单的 Esc 改为**逐层关闭**：以前一次 Esc 把主菜单和二级菜单一起关掉，现在先关展开的二级菜单（并同时撤掉插入预览线），再按一次才关主菜单。
### 说明
- 新增 `tests/insert_kinds_selfcheck.js`（`node tests/insert_kinds_selfcheck.js`，退出码 0 = 通过）：70 项断言覆盖补空行规则（§6.3 的「插入列表项不补空行」反例仍在）、输入到源码行的转换、以及把转换结果**真喂进渲染器**确认产出 `<table>` / `<blockquote>`。已做两次反向验证（关掉隔离规则、关掉分隔行自动补全），测试都会失败。
- 表格 / 注释块的补空行判据集中在 `computeInsertPadding` 的 `opts.kind` 一处，`isTableRowLine` 与渲染器的吞行条件同口径；代码文件仍然没有插入入口（`insertMode: 'none'`）。

## [v1.1.31] - 2026-11-16
### 新增
- 表格单元格就地编辑：右键表格「✏️ 编辑」现在直接进入**单元格编辑**，双击或点哪一格改哪一格（`Tab` / `Shift+Tab` 在格间移动，`Ctrl+Enter` 保存，`Esc` 取消，点表格外即保存）。原来那种「把整张表源码塞进一个大文本框」的方式保留为降级路径（`startEditTableSource`），只在 DOM 与源码对不上时启用。
- 单元格里显示的是**该格源码原样**（`**粗体**`、`` `a|b` ``、`x\|y` 都保持可见可改），保存时只替换这一格那一段字符，其余行、其余格逐字节不变，所以含转义竖线与行内代码的表格不会被打散，对齐表（`:---:`）的分隔行也不会被碰。
- 清空一格不会塌表格：段仍然保留，行还是合法的表格行（不会把整行降级成段落）。
### 修复
- `builtinTableRow` 改为复用新的 `cutRowCells()`，渲染与写回共用同一份切分逻辑 —— 两处各写一份迟早走偏（一边认 `\|`、一边不认，编辑一次就会把表格改坏）。

## [v1.1.30] - 2026-11-16
### 新增
- **统一键盘焦点环**：`.btn` / `.btn-icon` / `.sidebar-tab` / 文件树行 / 大纲项 / 三种菜单项 / 抽屉折叠标题 / 灯箱按钮 / 侧栏拖拽把手等统一加 `:focus-visible`（2px 环 + 1px 间距，深色用 `--focus-ring: #58a6ff`），Tab 走一遍工具栏与抽屉，每一步都能看出焦点在哪。
- **控件尺度 tokens**（`css/style.css` 的 `:root`）：`--control-height`(30) / `--control-height-sm`(26) / `--control-radius`(6) / `--control-radius-sm`(4) / `--control-pad-x`(10) / `--control-pad-x-sm`(8) / `--control-gap`(8)，深浅两套各自覆盖；另把原先硬编码在灯箱、toast、主按钮、插入预览线里的色值收成变量（`--overlay-*` / `--toast-*` / `--btn-primary-*` / `--accent*` / `--focus-ring*` / `--danger-soft`）。
### 优化
- **顶部工具栏**：`.btn` 统一 30px 高 + 水平内边距 10px + 圆角 6px，补 `:active` 压暗与 `disabled` 半透明；`.btn-icon` 32 → 30px 见方、hover 不再跳高；`.btn-primary` 走 token。
- **侧边栏**：tab 30px 高；搜索框与搜索模式下拉同高，且搜索框由固定 220px 改成弹性宽度（侧栏拖到最窄 200px 时不再横向溢出）；文件树行 / 大纲项 / 搜索结果行统一 26px 行高、圆角 6px 与 hover 过渡。
- **设置抽屉**：宽度 420 → 384px。`input[type=number]`（正文字号 / 代码字号 / 行内代码字号）、`input[type=color]`、`select`、`textarea` 原来各长一套（数字框是浏览器默认长相），现在统一 30px 高、圆角 6px、边框 1px，聚焦时边框转 `--focus-ring` 并带 3px 柔光环；复选框 16px 且 `accent-color` 跟随主题；配色行改成 1fr / 84 / 108 三列，名称列改为换行显示而非省略号截断。
- **右键菜单与二级菜单**：导出 / 工具 / 正文右键三种菜单条目合并成一条规则，30px 行高、圆角 6px、hover 同一底色；「删除」保留危险色。
- **图片灯箱与 toast**：工具条按钮 30px 高、半透明白底走 `--overlay-*`；toast 的圆角、边框、最大宽度（`min(560px, 92vw)`）走 token。
- **间距**：抽屉内边距、`.form-row` 间距、折叠区标题内边距统一到 8 / 12 / 16。
- **`prefers-reduced-motion`**：本版新增的所有 `transition` 在该模式下全部关闭（`active` 的 `filter` 一并取消）。
### 修复
- **水印开关行被 `.form-row label` 抢走属性**：`.layout-row.layout-row-check` 本身是 `<label>`，`display: grid` 被 specificity 更高的 `.form-row label` 压成 `block` —— 复选框紧贴文字、行高 28px 与其它行的 36px 不一致、文字还继承 600 粗体。改用 `.form-row .layout-row` 同权重取回，并给 `.layout-row` 补 `min-height`，修后所有版式行实测等高 36px。
- **`.switch-label` 的 `display: flex` 同样被压成 block**（一直只靠 `font-weight: normal !important` 顶着字体，布局其实是坏的）：改用 `.form-row .switch-label` 取回 flex 与 `gap`。
- **`append_changelog.py --stdin` 把内容里的分类标题当正文**：喂 `### 新增` / `- 条目` / `### 优化` / `- 条目` 时，开头的 `### 新增` 被包成 `- **### 新增**`、后续 `### 优化` 被缩成 `  ### 优化`（变成上一条的续行），同一版本的分类全塌进一条。现由 `parse_section_heading()` 识别内容自带的分类标题（`### 新增` / `## 修复` / 独立一行的 `优化` 都认，统一归一成 `### …`），**一次调用写完多个分类**，不必「一个分类调一次 `--section`」（那样每次都会独立插一条 `## [v…]`，同一版本散成好几条记录）；没有标题时输出与旧版**逐字节一致**。另把「同版本已存在」的提示改成指明「补写分类请一次传完」，并说明 `--force` 是再插一条同名 `## [v…]`、不是追加进上一条。
### 说明
- 纯 CSS 改动：`js/app.js` 与 v1.1.29 逐行一致（`--diff` 与 `--checkall --baseline backup/markdown-viewer-v1.1.29.zip` 均零改动），未动任何 DOM 结构与 id。
- TASKLIST 里写的「代码块工具条」在本仓库并不存在（`code-toolbar` / `copy-code` / `lang-badge` 全无命中），故本项未涉及该区域。
- 上面那条 `append_changelog.py` 修正是 **v1.1.30 的补充**（用户要求不作为新版本）：只改开发脚本，`js/app.js` / `index.html` / `css/style.css` 一字未动，运行期行为与 v1.1.30 完全相同；备份 `backup/markdown-viewer-v1.1.30.zip` 已按补充内容重打。

## [v1.1.29] - 2026-11-14
### 新增
- 设置抽屉的每个分类改为**可折叠区块**（`<details class="settings-group" data-settings-section>`）：主题与配色 / 导出 PDF 主题 / 阅读与显示 / 编辑 / 链接，**默认全部收起**（点标题展开，箭头随状态旋转），打开设置先看到 5 行分类标题而不是一长串控件
- 折叠状态写入 localStorage（`markdown-viewer-settings-sections`），刷新后保持上次的展开组合；`pdf` 分区展开时自动刷新预览
- 「🎨 主题」抽屉并入设置：工具栏只剩 ⚙ 一个入口，主题、PDF 主题与阅读/编辑/链接设置同处一栏
### 优化
- 主题与 PDF 两块不再用 tab 互斥切换（旧 `#theme-mode-code` / `#theme-mode-pdf` 已移除），改为各自占一个折叠区，一次能同时看到「外观模式」和「导出 PDF 版式」
- `openDrawer()` / `closeDrawer()` 保留为 `openSettingsDrawer()` / `closeSettingsDrawer()` 的别名，旧调用点全部零改动；`setThemeMode()` 改为「仅当 tab 按钮存在时才切面板 hidden」，新布局下不再把展开区清空
- 清掉三条对已删除节点的裸解引用（`btn-theme` / `btn-close-theme` / `drawer-mask`），否则打开设置会抛 TypeError
- 逐项配色与自定义 CSS 收进折叠区（`#theme-color-section`），默认不展开；主题操作按钮合并为**一组** `.drawer-actions`（原来嵌套了两层）

### 说明
- 主题、配色、PDF、阅读、编辑、链接的所有控件 id 与渲染函数**全部未变**，`renderThemeEditor()` / `renderSettingsEditor()` / `renderPdfLayoutEditor()` 无需改动
- 自测 75 项（`C:/Users/pc/AppData/Local/Temp/v1129_verify.js`）：抽屉结构、折叠状态真跑（save/restore/坏 JSON）、旧 id 零引用、CSS 选择器；反向验证（把 `node.open = map[key] === true` 改成 `node.open = true`）能抓出 1 条失败
- 旧 localStorage 里的 `markdown-viewer-theme-mode` 键不再使用（没有 tab 了），保留不读；分组展开态是新增键，首次打开五个分组**全部收起**（HTML 里不再写 `open` 属性），之后按用户上次的展开组合恢复
- **新增 `TASKLIST.md`（工作区待办清单）**：集中罗列后续版本要做的功能（v1.1.30 界面控件美化 / v1.1.31 表格单元格就地编辑 / v1.1.32 右键插入表格与注释块 / v1.1.33 插入菜单重排），每条按代码实况写清必读小节与关键位置；规则是**一次只做一项，做完就把该条删掉**（不留「已完成」，历史看本文件）。属开发文档，`packup.py` 白名单天然不入便携包；`AGENTS.md` 新增 §0 指向它。
- **`AGENTS.md` 精简 4452 字节（65229 → 60777）**：删掉 §6.16 的 PDF 内容流量测表与负偏移复盘、§6.15 的实现方案对比论证、§7 里已弃用工具 bsk 的整段说明、§4.1 的 lookbehind 分色范例、§6.8 的 bindEvents 代码块、§6.4 的旧行为复盘，并把 §6.15 / §6.16 / §6.22 压成结论式 —— 只留「改代码前必须知道的事」，注入预算从仅剩 15 字节回到 4.4KB 余量。

## [v1.1.28] - 2026-11-14
### 新增
- **主题抽屉新增「外观模式」切换条**：`☀️ 浅色` / `🌙 深色` 直接指定目标外观，`⇄ 一键切换` 在两者间来回；高亮由 `renderAppearanceSwitch()` 按当前主题回填（`aria-pressed` + `.active`），下方提示同时给出两个槽当前用的主题名。
- **浅色 / 深色主题各记一套（主题槽）**：`state.themeSlots = { light, dark }`，每次选主题（含导入的用户主题）都写回所属槽；一键切换 = 「应用另一个槽里的主题」，所以从深色切回浅色会回到你挑的那套浅色主题，而不是硬编码的 github-light。持久化在 `markdown-viewer-theme-slots`（两槽同写，避免半新半旧）；损坏 / 缺失回落 github-light / github-dark 并纠正 `isDark`。
- **设置抽屉按功能分组**：📖 阅读与显示 / ✏️ 编辑 / 🔗 链接。

### 优化
- **两个抽屉职责分清**：主题抽屉只留「外观 + 主题预设 + 逐项配色」；正文字号 / 代码字号 / 行内代码字号 / 注释斜体 / 图片背景与底色 / 阅读宽度 / 编辑模式全部迁到设置抽屉（`renderSettingsEditor()` 本来就已回填这些控件，HTML 搬家后无需改回填逻辑）。
- **逐项配色与高级 CSS 折叠**进 `🎛 逐项配色与高级 CSS（可选）`（`<details class="drawer-section">`）：日常换主题不再要滚过 40 多个颜色输入框。
- **预设下拉按明暗分组**（`☀️ 浅色主题` / `🌙 深色主题` / `其它`），仍是同一个 select，绑定不变。
- **去掉「深色界面」复选框**：它的语义只有「翻 isDark 不换配色」，正是这次要修的病根，改由外观模式切换条取代（`#btn-toggle-dark` 保留为兼容入口，内部指向 `toggleAppearance()` 别名）。
- **修掉主题抽屉里嵌套两层 `.drawer-actions`**（内层多出一条边框与额外留白）。
- 启动时把当前在用的主题 seed 进它所属的槽（只填「不来自存储」的槽），所以首次升级后第一次点一键切换就能回到用户真正在用的那一套。
### 说明
- 外观模式与主题槽的刷新点只有一个 `renderAppearanceSwitch()`，由 `applyTheme()` 调用；`data-app-theme` 属性的唯一写入点仍是 `applyTheme()`。
- 自测 92 条断言，直接对拼接产物 `js/app.js` 里的真实函数断言；另做反向验证（注入「一键切换永远走 dark 槽」变异后失败 2 条），证明断言能抓回归。
- `#theme-dark-toggle` 已从 index.html 移除，`src/60-ui-init.js` 里对应的 change 监听同步删除；`src/50-ui-theme.js` 不再有任何对该复选框的裸解引用。

## [v1.1.27] - 2026-11-14
### 新增
- **图片预览缩放（用户反馈）**：图片放大弹层新增底部工具条（`−` / 百分比 / `＋` / 适应 / 1:1）与提示「滚轮缩放 · 拖动平移 · 双击切换适应/原始」。滚轮以**光标位置为锚点**缩放（光标下的点在缩放前后不动），`zoom > 1` 时可按住拖动平移；快捷键 `+`/`=` 放大、`-` 缩小、`0` 适应窗口、`1` 原始大小、双击在适应与 1:1 之间切换。百分比标签显示的是**相对原图**的比例（适应窗口时按图片尺寸自动算出，如 50%），1:1 = `zoom = 1/fitScale`。
- 缩放的状态与位移全部集中在 `src/50-ui-theme.js` 的 IMAGE_LIGHTBOX 段（`imageLightboxZoom/PanX/PanY`、`imageLightboxFitScale`、`setImageLightboxZoom`、`zoomImageLightboxBy`、`resetImageLightboxZoom`、`showImageLightboxActualSize`、`begin/move/endImageLightboxDrag`），`bindContentJumpEvents` 只转接事件；`refreshImageLightboxZoomLabel()` 是 transform 与百分比标签的唯一刷新点。

### 优化
- **整页编辑支持长行软换行（用户反馈）**：此前 textarea 用 `white-space: pre`，几百字符的段落/链接行必须横向滚动才看得全。改为 `pre-wrap` + `overflow-wrap: anywhere`：保留源码换行与缩进，超宽行在容器内软折，没有空格的长串（URL、base64、长路径）也能断开；横向滚动关闭，只留垂直滚动。

### 说明
- AGENTS.md 的 §6.6 补记缩放的四个不要改的口径（相对适应窗口的 zoom vs 相对原图的标签、fitScale 要除掉当前 zoom、锚点反算 pan、拖动挂 document），并把全文压回注入预算内：65325 → **65153 字节**（超 65244 就会被从尾部静默截断）。
- 软换行只影响**显示**，`textarea.value`、Tab 缩进、保存写盘仍按源码的行与字符处理 —— 折行不会插入换行符，保存后的文件与编辑时看到的行数一致。
- **便携版不再打原图水印 `hutao.jpg`（127KB，打包脚本改动，不升版本号）**：水印只用 `hutao-logo-300.jpg`（26KB），原图那条「小图读不到 → 回退原图」的路径在便携版里走不到，留着只是徒增体积。`packup.py` 新增 `EXCLUDED_ASSETS` 登记这条故意排除，素材自检会打印「按 EXCLUDED_ASSETS 故意排除：hutao.jpg」；顺带修掉 cp936 控制台下 `print('✓ …')` 抛 `UnicodeEncodeError` 导致打包中断的问题（stdout/stderr 强制 UTF-8）。

## [v1.1.26] - 2026-11-14
### 新增
- **整页编辑模式**：工具栏新增「✏️ 整页编辑」（`#btn-fullpage-edit`）与 `#page-editor` 弹层，可直接编辑当前文档的完整源码。弹层**不走「失焦即保存」**，只有 Ctrl+S / 「💾 保存」才写盘；取消是两步（第一次点只把按钮变成「⚠ 放弃修改」并 toast），避免整篇内容被误覆盖。
- 设置抽屉新增「编辑模式」下拉（`#edit-mode-select`）：**分块编辑**（默认，右键「✏️ 编辑」仍把被点那一块换成编辑框、失焦保存）与**整页编辑**（右键「编辑」直接弹整篇源码）。值存 `state.settings.editMode`，旧 localStorage 没有该键时回落 `'block'`，升级后老用户行为不变。
- 弹层附带：Tab / Shift+Tab 整行缩进（纯函数 `pageEditorIndentSelection`）、状态栏「共 N 行 · M 字符 · 未保存」、Esc 两步放弃。

### 修复
- **交叉文档覆盖（两份独立审查报告共同指出的阻塞项）**：整页编辑弹层开着时用 Ctrl+O / 拖入换到另一篇文档，再按 Ctrl+S 会把**上一篇**的内容按 `state.currentPath` 写进**新文件**。现在 `openPageEditor()` 记下 `pageEditorPath`，`savePageEditor()` 开头比对 `state.currentPath`，不一致就提示「内容属于「X」」并**放弃保存**（绝不写盘）；`openFile()` 开头在换文档时顺手 `closePageEditorNow()`（同一篇重载不动弹层，否则会把正在写的内容丢掉）。
- **Tab / Shift+Tab 的缩进边界**：① 选区终点正好落在**下一行行首**时，那一行也被缩进/反缩进（「从第 1 行拖到第 3 行行首」会连带改第 3 行；反缩进更会删掉**没被选中**那行的缩进）—— 修法是终点落在行首时按 `e - 1` 计算行尾；② 反缩进时 `start` 被夹到 `0`，光标跳到**上一行行尾**，改为夹到本行 `lineStart`：`a` / `  b` 选区 2–5 反缩进后光标停在 2（原来跑 0）。
- **「确认放弃」会被 Tab 绕过**：Tab / Shift+Tab 直接改 `textarea.value` 不触发 `input` 事件，于是「改了内容 → 点一次取消（已武装）→ 再按 Tab 改两行 → 再按 Esc」会**静默丢掉**这几行。Tab 分支现在也复位 `pageEditorDiscardArmed`。
- **Esc 会连带关掉抽屉**：弹层打开时按 Esc，既关弹层又关主题/设置抽屉。`stopPropagation` 挡不住**同一节点上的兄弟监听**，所以其它 document 级 Esc 处理器改为显式 `if (isPageEditorOpen()) return;` 让位（共 3 处）。
- **状态栏刷新防抖**：十万行级文档每次按键都全文比较 + 重写状态栏会拖手，改为 150ms 防抖（`pageEditorStatusTimer`），`discardArmed` 仍然立即复位。
- **滚动锁错对象**：`body.page-editor-open{overflow:hidden}` 锁不住正文 —— 真正的滚动容器是 `.content`，补 `body.page-editor-open .content { overflow: hidden }`；同时把 `#d29922` / `#f85149` 提成主题变量 `--md-warn` / `--md-danger`，不再在弹层样式里硬编码颜色。

### 优化
- 编辑面分发收敛到 `startEditForTarget(target)` **一处**（原先动态菜单处理器与静态菜单兜底处理器各写一份 `if PRE / TABLE / else` 分支，容易走偏）；菜单文案由 `editMenuLabel()` 决定，按设置显示「✏️ 编辑」或「✏️ 编辑整页」。
- 保存统一回到 `applySourceChange()`：撤销栈、重渲染就地保持滚动、写盘去向提示三条完全一致；整页编辑「内容未修改」时只关弹层、不写盘也不入撤销栈。

### 说明
- 整页编辑必须显式保存的理由：整篇内容一旦失焦落盘几乎不可逆（撤销栈仅 20 步且不跨文档）。弹层因此不用 `window.confirm`，沿用项目既有的「toast + 再次确认」口径。
- AGENTS.md 新增 §6.24 记录四条硬约束（禁止失焦保存 / 分发只一处 / 保存必回 `applySourceChange` / 换文档必须放弃），并把 13 处「复述历史」的段落压成结论式短句、删掉与表格重复的实测段：整篇 64640 → 65481 → 最终 65219 字节，回到 65536 注入上限以内（原先超限会被静默截断）。同时修正 §6.8 的「9 个功能域子函数」计数与「88/95 事件数必须一致」这条已失效的断言。

## [v1.1.25] - 2026-11-13
### 新增
- **阅读体验六项优化：会话恢复、侧栏跟手、大纲跟随、目录展开持久化、侧栏可拖宽、阅读宽度、一键深色**
- 新增：刷新或重开页面后自动回到上次读的文档与滚动位置（`restoreLastSessionDocument()`）；带 `?open=` 的显式链接优先于它，文件已不在工作区时清掉记忆，避免每次刷新都白找。最多记 40 篇。
- 新增：切换文档时文件树自动跟随（`revealActiveFileInTree()`）—— 只在该项超出可视区域时滚动，已在视野内就不动，免得把用户手滚到的位置拽走。
- 新增：大纲跟随阅读位置（`updateOutlineActive()` + `OUTLINE_ACTIVE_OFFSET=96`）。`css/style.css` 里的 `.outline-item.active` 早就存在但从未被赋值，读完一节完全看不出自己在哪；现在滚动正文即高亮当前章节，并把该项滚进大纲面板视野。
- 新增：文件树展开状态持久化（`markdown-viewer-expanded-folders`），刷新后目录仍是展开的；此前展开态只存在内存 `state.expandedFolders`。
- 新增：侧栏可拖宽 —— 右侧新增 5px 拖拽条，范围 200–560px，双击恢复 300px，宽度记入 `markdown-viewer-sidebar-width` 并按启动顺序恢复。
- 新增：⚙ 设置抽屉里的「阅读宽度」（760 / 900 / 1100 / 1400 / 占满窗口）。它只改 `--md-reading-width`，导出的 HTML / PDF 不受影响（导出仍走 PDF 版式与阅读器字号两套既有规则）。
- 新增：工具栏 🌙/☀️ 一键深色（`toggleDarkMode()`），一步切换整个应用的深浅界面，不必再进主题抽屉。
- 优化：主题抽屉里那个开关的文案从「使用深色文档背景」改为「深色界面（工具栏 / 侧栏 / 正文背景一起变深）」—— `applyTheme()` 本来就是切整个应用的 `data-app-theme`，旧文案让人以为只管文档背景。
- 优化：侧栏宽度与正文宽度改用 CSS 变量（`--sidebar-width` / `--md-reading-width`）驱动，改设置立即重绘，不必重新渲染整篇文档。
- 说明：两个宽度都显式判空 —— `Number('')` 与 `Number(null)` 都是 `0`，否则「没设置过」会被当成「占满窗口」或夹到下限。
- 说明：新增 AGENTS.md §6.23，记录三个 localStorage 键、启动恢复顺序（`restoreDefaultDirectory → openRequestedFileFromUrl → restoreLastSessionDocument`）与三个 CSS 变量的约束。
- 说明：纯逻辑验收脚本覆盖 45 条断言（坏数据夹取、落盘读回、`?open=` 优先、大纲判定线等），并做了变异反向验证确认断言真的会失败。

## [v1.1.24] - 2026-10-27
### 新增
- **「链接在新窗口打开」拆成两个独立开关（用户要求）**：设置抽屉里现在是「外部链接在新窗口打开」（`http` / `https` / `mailto` / `tel`，沿用原开关）与「工作区文档链接在新窗口打开」（工作区内的文档链接与 `#标题` 锚点）。两个都打开 = **所有链接都在新窗口打开**；默认都关闭，升级后行为与之前完全一致。
  内部文档链接不能像外部链接那样 `window.open(href)`：应用是纯前端单页阅读器，**没有文件级 URL**，直接开 `href` 只会得到一张空白欢迎页。做法是打开 `index.html?open=<工作区相对路径>#<锚点>`，新标签页启动时先 `restoreDefaultDirectory()` 恢复工作区，再按这个参数打开目标文档并 `scrollToAnchor()`。新增三个 IIFE 顶层函数：`openInternalLinkNewTab`（构造 URL 并开新标签页）、`readStartupOpenRequest`（解码 `?open=` 与锚点）、`openRequestedFileFromUrl`（恢复工作区后打开目标并跳锚点）。
  因此新开关有一个硬前提：**当前文件夹必须是「默认目录」**（新标签页要靠目录句柄或缓存快照自己恢复工作区）。临时用「打开文件夹」选的目录在新标签页里并不存在 —— 此时继续在应用内跳转，并只提示一次原因，绝不打开一张空白新窗口；`window.open` 被拦截时同样回落应用内，不会「点了没反应」。新窗口里找不到目标文档时会明确 toast 点名是哪个文件，而不是静默停在欢迎页。
  仍是**点击时判定**（不给 `<a>` 写 `target="_blank"`）：改开关立刻生效、不必重渲染整篇文档，导出的 HTML 也不受影响。外部链接按住 Ctrl / ⌘ / Shift 时继续交回浏览器原生语义；内部链接开关打开时一律新窗口，原窗口的阅读位置保持不变（含纯页内锚点：在新标签页打开同一份文档并定位到该标题）。
  实测：从 `src/60-ui-init.js` 抠出函数在 Node 桩环境**真实执行**，辅助函数 29 项断言 + 点击判定矩阵 22 项断言全部通过（开关组合 × 内外链 × 是否默认目录 × 弹窗拦截 × 纯锚点 × 修饰键）；`node --check` / `--diff` / `scope_check` 通过，`--checkall` 对 v1.1.23 基线零丢失（7 行有意改写已登记 `KNOWN_FIXED`）。

## [v1.1.23] - 2026-10-24
### 优化
- ****全文搜索结果改为按目录归类（用户要求）**。以前是平铺的文件组，目录只作为文件名右侧的小字标注，文件一多就完全看不出结构。现在把结果整理成「目录树 → 文件 → 命中行」的嵌套结构，与左侧文件树的观感一致。实现拆成纯函数 buildSearchDirTree()（按 path 的目录前缀建树，同级目录按名称排序、文件保持结果原序）与 countSearchDirHits()（递归统计子树命中数，显示在目录头上，收起时也能看出这一支有多少结果）；renderSearchResults() 改为递归渲染。三个设计决定：① 目录默认【展开】——用户要的是归类而不是把结果藏起来，所以状态存的是【收起的目录】（state.searchCollapsedDirs，Set 为空即全部展开，新搜索天然复位）；文件组沿用原来的 searchExpandedFiles（存展开，默认收起），两者方向相反。② 根目录不画头，直接铺开子目录与文件（工作区根下通常就有文件）。③ 目录节点 path 统一带结尾斜杠，它就是收起状态的 key。目录头可点击收起/展开（只改 display 与箭头并写回 state，因为结果是整块重建 innerHTML 的）。实测：buildSearchDirTree 嵌套层级/排序/命中汇总 11 项断言全部通过；无头 Edge 真实渲染确认 a/→a/b/ 两级嵌套、命中数 3 与 2 正确、根层 root.md 不下沉、文件命中行仍默认折叠；收起状态 4 种组合（a/ 收起、全展开、a/ 与 a/b/ 均收起、文件展开保持）全部正确。**

## [v1.1.22] - 2026-10-21
### 修复
- **跨文档锚点跳转失败：只打开文档、不跳到具体标题（用户报告）**
  根因：标题 id 由 `slugify()` 生成，它会删掉标题里的标点（`## 四、Kubernetes 安装` → `四kubernetes-安装`），而笔记里跨文档引用的 fragment 常是**照标题原文手写**的（`#四、Kubernetes-安装`）。两者字面不等 → `getElementById` 落空，而 `scrollToAnchor` 查不到就**静默不动**（不报错、不提示），表现为「文档打开了、停在页首」。审计 notes 库全部 649 条内部锚点：30 条不命中，其中 5 条**仅差标点**、25 条是目标文件或标题已被改名。
  新增 `findAnchorElement()` / `anchorLooseKey()`（`src/21-core-anchor.js`），`scrollToAnchor` 改为三级解析：① 精确 id → ② 同一 `slugify` 归一后再查 id → ③ 逐个标题比「宽容键」（只留字母/数字/汉字，丢掉标点、空格、连字符与大小写）；fragment 的百分号编码形式也一并尝试。
  **没有改 `slugify()`**：id 是全站契约（大纲 `data-target`、导出 HTML 的锚点、历史书签都依赖它），改生成规则会一次性打断全部既有链接 —— 容忍差异只发生在**查找侧**。匹配不到时返回 `null`，宁可「没反应」也不把读者送到错误的标题。
  页内锚点（`#xxx`）同步受益：原先 `if (!pathPart) return;` 一律交回浏览器，而浏览器只认精确 id；现在精确命中仍交回浏览器（行为不变），只有「精确查不到、但宽容匹配得到」时才由阅读器接管滚动。
  验证：桩 DOM 上真实执行从 `js/app.js` 抽取的函数，13 项断言全部通过（用户的 `#四、Kubernetes-安装`、百分号编码、精确 id 不受影响、不存在的锚点返回 `null`、其余 4 条「仅标点差异」的历史链接全部命中）；`node --check` / `--checkall` / `scope_check` 均通过。

## [v1.1.21] - 2026-10-20
### 新增
- **右键「插入」改为行级（仅列表项与普通段落），代码块与引用块仍按整块对待**
  以前插入一律按「顶层块」的上下边界，导致普通段落里想插到中间某一行只能插到整段前后。
  现在新增纯函数 `resolveInsertAnchor()`（`src/31-core-block.js`）统一决策，四条规则：

  | 落点所在 | 行为 |
  |---|---|
  | 普通段落 | **行级**：插到落点那一行之前 / 之后 |
  | 列表项 | **行级**：插到该项之前 / 该项整棵子树之后（无子项时等同行级） |
  | 围栏代码块（含围栏行） | **整块**：吸附到块首 / 块末+1，绝不插进内部 |
  | 引用块（注释块） | **整块**：同上，绝不插进内部 |

  为什么列表项的「下方」取「子树末行 + 1」而不是 `itemLine + 1`：渲染器把嵌套内容放在 `<li>` 内部，
  且 `li` 的 `data-source-end` 覆盖整棵子树。若插到 `itemLine + 1`，新内容会夹在列表项与它的子项之间，
  子项缩进还在、但中间多了一段非列表内容，结构就散了。

  为什么代码块 / 引用块必须整块：插进内部会变成代码或引用的一部分；插入围栏代码块更会把原代码块
  从中间截断（新围栏被当成结束围栏）。为此新增 `nearestWholeBlockAncestor()` 从落点宿主向上找
  `PRE` / `BLOCKQUOTE` —— 因为引用块里的段落由渲染器递归生成、**自带** `data-source-line`，
  只看宿主自己会把它误判成普通段落。预览线也随之区分：行级用落点那一行的矩形，整块用块边界矩形。

  实测：`resolveInsertAnchor` 14 种落点场景全部符合预期；`nearestWholeBlockAncestor` 7 种 DOM 位置全部正确；
  端到端插入后源码结构校验（围栏成对、列表子树完整）5 种场景全部通过。

### 修复
- **右键编辑列表项时，它下面的子项（含代码块、引用块）会从屏幕上消失（用户报告）**
  根因：`startEditTextElement` 用 `el.innerHTML = ''` 清空整个 `<li>`，而渲染器把嵌套内容放在
  `<li>` **内部**（`builtinParseList` 写的是 `'<li …>' + inner + nestedHtml + '</li>'`），
  于是子列表 / 代码块 / 引用块被一起抹掉。
  源码层面其实没丢（列表项只编辑自己那一行，`endLine = sourceLine`，子树的行原样保留），
  所以只需保住 DOM：新增 `NESTED_BLOCK_TAGS` 白名单，`LI` 分支改为**只移除本项自己的行内内容**
  （文本节点 + `strong`/`em`/`del`/`code`/`img`/`input`/`a`/`font`/`br`），
  保留 `P`/`UL`/`OL`/`PRE`/`BLOCKQUOTE`/`TABLE`/`HR`/`H1`–`H6` 这些嵌套块级子元素，再把 textarea 插到最前。
  实测（无头 Edge）：子列表 / 代码块 / 引用块全部保留，行内 `strong` 与本项文字被正确移除，
  textarea 是唯一且第一个子节点。

## [v1.1.20] - 2026-10-20
### 修复
- ****导出的图片使用原始文件大小，而不是页面上显示的尺寸（用户报告）**。导出文档里的 img 只有 max-width:100%、没有固定宽度，最终尺寸由导出文档自身的容器宽度决定 —— 于是阅读器把图压小时（窗口未最大化 / 侧栏展开），导出后图又按原始像素铺开。修复：inlineImagesForExport() 在 cloneNode 之后调新增的 freezeRenderedImageWidths()，按活的 container 量 getBoundingClientRect().width 并写成内联 style.width；HTML 与 PDF 两个导出都走这个函数，一处改动两边生效。只写 width 不写 height（高度交给 CSS 的 height:auto，写死高度会在容器变窄、宽度被 max-width 压住时把图压扁）；跳过未加载 / 损坏 / display:none 的图（否则会写入 width:0px 让图片消失）；顺手移除 width/height 属性避免与内联 style 打架。max-width:100% 保留，导出容器更窄时仍等比缩小。实测（无头 Edge）：宽容器 + 固定 852px → 852×170 不再撑回 2000px；窄容器 + 固定 852px → 300×60，2000:400 的 5:1 比例保持不变。**

## [v1.1.19] - 2026-10-20
### 新增
- **标题栏齿轮按钮「⚙ 设置」+ 右侧设置抽屉**
  齿轮按钮**只显示图标不带文字**（`class="btn-icon"`，与右侧的 ⟳ / ▲ 同风格，靠 `title` / `aria-label` 说明用途），
  点开后是**从右侧滑入**的设置抽屉。抽屉完全复用主题抽屉那套 class
  （`.theme-drawer` / `.drawer-panel` / `.drawer-mask`），样式、遮罩、滑入动画自动一致，
  所以**没有新增任何 CSS**。两个右侧抽屉**互斥**（打开一个会先关掉另一个）——
  否则两层遮罩叠在一起，视觉上分不清在关哪一个。
  设置项由 `renderSettingsEditor()` 统一回填：它是「设置 → 控件」的唯一出口，
  初始化与两个抽屉打开时都会走它，从根上避免「控件显示 HTML 硬编码默认值」的老问题（见 §6.15 第 6 条）。
  新增设置项只需三处：`index.html` 加控件 → `state.settings` 加默认值并在 `loadSettings()` 解析
  → `renderSettingsEditor()` 加回填。

- **设置项：「链接在新窗口打开」**
  开启后，正文里的**外部链接**（`http` / `https` / `mailto` / `tel`）改用 `window.open(href, '_blank', 'noopener,noreferrer')`
  在新窗口打开；关闭时保持历史行为（当前窗口打开）。**默认关闭**，与升级前完全一致。
  三条设计取舍：
  1. **在点击时判定，而不是渲染时给 `<a>` 写 `target="_blank"`** ——
     改设置立刻生效，不必为一个开关重渲染整篇文档（重渲染要付滚动/闪屏的代价，见 §6.18）；
     并且只影响阅读器，**导出的 HTML 不会被带上 `target`**，产物行为保持原样。
  2. **工作区内部链接不受影响**（`other.md`、`sub/a.md#x` 等仍在应用内跳转），
     `#anchor`、空 href、`data:` / `blob:` 也一律交回浏览器默认行为。
  3. **按住 Ctrl / ⌘ / Shift / Alt 时不拦截**，交回浏览器原生语义 ——
     否则会把用户本来想要的新标签页强行变成 `window.open` 的新窗口。
  另含弹窗被拦截的兜底：`window.open` 返回 falsy 时退化为当前窗口打开，避免「点了没反应」。
  实测 15 种场景（设置开/关 × 内外链 × 修饰键 × data/blob/锚点）判定全部符合预期，
  其中内部链接 4 种组合均保持应用内跳转、未被误伤。

## [v1.1.18] - 2026-10-17
### 新增
- **PDF 主题里新增「右上角水印 logo」开关（用户要求：水印是否添加做成可选项）**
- 位置：**🎨 主题 → 导出 PDF 主题 → 版式**，新增一行复选框「右上角水印 logo」，对应版式字段
  `pdfLayout.watermark`。默认**开**（老 `localStorage` 里没这个键 → `normalizePdfLayout` 取默认，
  升级后水印不会莫名消失）；关掉后导出/两套预览立即同步变化。
- 实现要点：
- `PDF_LAYOUT_DEFS` 新增 `'bool'` 字段类型 —— 编辑器按定义表自动渲染复选框，`normalizePdfLayout` 增加
  bool 校验（认 `true/false`、`'true'/'false'/'on'/'off'`、`1/0`，认不出的值保留默认）。
  以后再加同类开关只需往定义表加一条 `['键', '标签', 'bool']`。
- **唯一开关点**是 `pdfLogoWidthMm()`：关掉时返回 0，于是 `pdfLogoVerticalPlan`、`@page :first`、
  `body` 的 padding-top、logo 节点**一起消失**，版面回到与「从来没有水印」完全一致 ——
  不会残留那条 16mm 的顶部空带（只删 logo 不删 `@page :first` 就会留下空带，这是本次重点确认的）。
- 编辑器读数修正：复选框读 `input.checked` 而不是 `input.value`（后者恒为 `'on'`，会把开关写成永远打开）。
- 样式：新增 `.layout-row-check`（整行用 `<label>` 包住，点文字也能勾选，复选框靠右与其它控件对齐）。
- 验证：
- 纯函数 + DOM 桩：`normalizePdfLayout` 8 种取值场景、开/关两态 CSS/HTML（关态无 `@page :first`、
  无 `.pdf-logo` 规则、无 logo 节点、`body` padding-top 为 0、两种状态正文宽度都仍是 174mm）、
  编辑器渲染含复选框/勾选态正确、`applyPdfLayoutEditor` 取消勾选后 `state.pdfLayout.watermark === false`
  且原有数值夹取不受影响 —— 共 31 条断言全部通过。
- 真渲染（无头 Edge + 解析 PDF 内容流）：开/关两态**首页正文基线都是 35.98mm、页数相同（4/4）**，
  即关掉水印不影响正文；开时 logo 在 `195.00–207.96 × 3.97–16.93mm`，关时**任何页面都没有 logo**、
  首页内容框顶从 3.97mm 回到 20.11mm（`= marginV`，无残留空带）；`marginV=10/marginH=10` 时同样表现正确。
- 顺带修正文档：`AGENTS.md` §7 里「先起 bsk 守护进程」的旧流程已失效（browser-skill 已移除），
  改为内置 `browser_*` 工具的用法，并注明 `bsk` 不要再调用/安装。

## [v1.1.17] - 2026-10-13
### 修复
- ****增删块时把目标块硬拉到视口最顶端，导致滚动条大幅跳动（用户报告，上一版未修完）**。上一版只在 applySourceChange() 里补了「跨渲染保持 scrollTop」，但调用方随后仍调用 scrollToSourceLine()，而它结尾是无条件的 scrollIntoView({ block: 'start' }) —— 该值的语义就是「把目标顶到视口最上沿」，于是插入的新块 / 删除后紧跟的那一块每次都被拉到页面顶端，看起来仍是滚动条乱跳。修复：scrollToSourceLine() 新增 opts.keepInView —— 编辑 / 删除 / 插入 / 缩进四处回定位传 true，先量 getBoundingClientRect()，目标完整落在视口内（上下各留 24px 余量）就一个像素都不动；确实看不见才滚，且用 block: 'nearest'（能少滚就少滚）。搜索结果跳转保持原行为（用户就是要「跳过去」，顶到最上沿是合理的）。代码文件分支（整份代码在一个 pre 里、按行号比例估算）也加了同样的可见性判断。实测 8 种视口位置判定全部符合预期，其中「目标贴视口顶部」正确判为需要滚动、但不再顶到最上沿。**

## [v1.1.16] - 2026-10-13
### 说明
- **AGENTS.md 新增 §6.18，把本版两类 bug 固化成硬约束：(a) 高亮规则里不要用裸 \s —— highlightWithRules 把全部规则拼成一个大正则整体 gim 扫描，\s 含换行符，会跨过行尾吞掉下一行开头，行内语义一律写 [^\S\n]；(b) 凡重建 DOM 之处必须在同一处就地保存/恢复滚动，不要靠调用方事后 setTimeout 补救，否则表现为先跳走、下一帧再拉回的闪屏。**

## [v1.1.15] - 2026-10-13
### 修复
- **conf 代码块串色：除第一行外，其余各行的值全部同色（用户报告）**
  用户样例 `server ntp.aliyun.com iburst` ×3 行，只有第一行的 `server` 着色正常，第 2、3 行的 `server`
  也被染成了「值」色，看起来「所有字符串颜色一样」。
  根因：`js/conf.js` 与 `src/20-core-markdown.js` 内置 fallback 的最后一条「值规则」写作
  `/(?<=\S)\s+[A-Za-z_][A-Za-z0-9_.\/:@-]*/`，而 **`\s` 包含换行符** —— 该规则的 `\s+`
  能跨过行尾匹配到下一行行首，把下一行的关键字（第二个 `server`）一并吞成「值」色。
  实测复现：`"server a\nserver b"` 在这条规则下命中 `" b"` 与 `"\nserver"`，第二个 `server` 落入值色。
  修复：改用 **`[^\S\n]`（水平空白：空格/制表符，不含换行）**，规则不再跨越行边界。
  实测修复后用户样例：`attribute` 3 处（三个 `server` 各一）、值 6 处（`ntp*.aliyun.com` 与 `iburst` 各三），
  三行着色完全一致。
  同步修了两处：`js/conf.js`（独立子配置，运行时实际生效的那份）与
  `src/20-core-markdown.js` 的 `CONF_RULES`（未加载子配置时的内置兜底），两者必须一致。

### 优化
- **编辑/删除后滚动条跳动导致的「闪屏」（用户报告）**
  `renderMarkdown()` 用 `container.innerHTML = rendered` **整体重建**正文 DOM，
  滚动容器 `.content` 的 `scrollTop` 会在重建瞬间被清零；
  而 `applySourceChange()`（所有编辑 / 删除 / 缩进的统一出口）此前**没有保存滚动位置**，
  调用方只能事后用 `setTimeout(function () { scrollToSourceLine(...) })` 补救 ——
  属于「先跳走、下一帧再拉回」，所以闪屏依然可见。
  修复：在 `applySourceChange()` 内部**跨渲染同步**保存并恢复滚动位置
  （复用已有的 `captureContentScroll()` / `restoreContentScroll()`），不经过帧调度，因而无可见跳动。
  另修三处「编辑框内容未变、直接取消」的路径：它们直接调用 `renderMarkdown()`
  而绕过了 `applySourceChange()`，同样会闪一下（`src/31-core-block.js` 两处、`src/30-core-fence.js` 一处）。
  验证：用最小 DOM 桩复刻「renderMarkdown 会把 scrollTop 归零」的副作用，
  断言编辑前后 `scrollTop` 均为 1200；并覆盖 `.content` 缺失、传 `null`、
  文首编辑（scrollTop=0）三个边界，均不抛错、不误跳。
  注：调用方那些 `setTimeout + scrollToSourceLine` **予以保留** —— 它们的作用是把
  新插入 / 刚缩进的那一块滚动到视野内，与「保持原位置」是两件事，不再与滚动清零相冲突。

## [v1.1.14] - 2026-10-06
### 修复
- **`packup.py` 漏打 PDF 水印素材，便携版导出的 PDF 静默没有 logo**
- 根因：`js/app.js` 运行时按相对路径读水印（`PDF_LOGO_SRC = 'hutao-logo-300.jpg'`，
  读不到再回退 `hutao.jpg`），但这两个文件都不在 `packup.py` 的 `ROOT_FILES` 里（只列了 `hutao.ico`）。
  而 `loadPdfLogo` 是**优雅降级**（读不到就不印水印、不报错），所以现象是「便携版导出的 PDF 少了 logo」，
  既不报错也没有日志，很难发现。
- 修复：把 `hutao.jpg`、`hutao-logo-300.jpg` 加进打包清单；同时**新增第三道校验「运行时素材自检」**——
  扫 `index.html` / `app.js` / `js/app.js` / `css/style.css` 里的相对路径素材
  （`.ico/.jpg/.png/.svg/.woff…`），凡是「磁盘上存在、却没进打包清单」的直接报错退出，
  以后换图、加图标、加字体都不会再漏。
  **反向验证过**：临时把 `hutao-logo-300.jpg` 从清单里去掉，脚本如期报错并退出码 1，点名文件。
- 顺带：`ROOT_FILES` 里的 `keepalived.md` 磁盘上并不存在（每次打包只打一句警告），
  已从清单移除；`AGENTS.md` §7 的测试点也一并改正（仓库里只有 `themes/keepalived.theme.json`）。
- 顺带：`all_backup.py` 现在跳过构建产物 `markdown-viewer-portable.zip` ——
  否则每份源码备份都会白白胖 300KB 以上，并随备份一路传下去。
- 新清单的文件分级：`REQUIRED_ROOT`（缺了直接不出包）与 `OPTIONAL_ROOT`（缺了只警告），
  打包成功时打印文件数与体积（本次 37 个文件 / 639.4KB → zip 304.5KB）。
- **便携版 zip 自洽性检查全部通过**（解压后逐项验证）：zip 内 `hutao.ico` 的 SHA-256
  与 `EXPECTED_ICON_HASH` 一致；`index.html` 的 `?v=` 与 `js/app.js` 版本一致；
  根 `app.js` 的 `CONFIG_FILES` 16 项全部在包内（含 `js/app.js` 本身）；
  水印与图标素材齐全；`src/`、`tools/`、`backup/`、`AGENTS.md`、`CHANGELOG.md` 均未混入。

## [v1.1.13] - 2026-09-28
### 优化
- **把 `AGENTS.md` 从 71.4KB 压到 46.8KB（用户要求：注入上限 65536 字节，需压到 50KB 以下）**
- 背景：`AGENTS.md` 整篇注入 AI 上下文，上限 65536 字节；原文件已涨到 **73118 字节**，
  超出后被截断，模型根本看不到尾部章节（§7 之后的测试与发布流程）。
- 做法：**按「只留改代码前必须知道的事」重写**，不再复述历史（逐版本复盘交给本文件）。
- 删掉叙述性的「当年怎么错的」长段，把每条教训压成一句「规则 + 一句为什么」；
- 重复结构表格化（页边距分工、菜单场景矩阵、`marginH`→logo 宽度、量测字段对照）；
- `§2` 项目树从逐文件枚举改为「关键目录 + `js/*.js` 通配 + `src/` 片段一行流」；
  `§2.1` 函数地图从「函数 + 长说明」改为「区域 | 函数名」两列表；
- 合并重复章节：`§6.9b`（overflow 禁忌）并入 `§6.9`；`§9.1/9.1b/9.2–9.5` 合成一张三步清单；
  `§11 版本号位置` 并入 `§9`；`§10` 只保留 5 条禁令。
- **章节编号保持不变**（`§5.1`、`§6.1`–`§6.17`、`§7`、`§9`）—— 别处文档与代码注释都在引用这些编号。
- 结果：**47872 字节 / 653 行**（原 73118 字节 / 1293 行，减少 34.5%），并留出增长空间；
  另在文档顶部加了一条自律说明：新增内容前先删等量旧内容，保持 < 50KB。
- 完整性核对：脚本比对 **205 条关键信息**（函数名、存储 key、CSS 选择器、实测数字如
  `174mm`/`[18mm, 192mm]`/`3.125`/`2.9039`、脚本与开关名、坑位关键词）**零缺失**，章节编号检查全部命中。
- 顺带清掉 `CHANGELOG.md` 里 3 个不可见的 **`U+FEFF`**（零宽字符）：用 PowerShell 管道给
  `append_changelog.py --stdin` 喂多行内容时会被带进 stdin。这条坑已写进 `AGENTS.md` §9
  （改用 `cmd /c "... --stdin < 内容文件"` 或 `-m`）；脚本本身无问题 —— 用 cmd 原生重定向实测写入 0 个 `U+FEFF`。

## [v1.1.12] - 2026-09-24
### 新增
- **文件列表按类型显示图标**：新增 `js/file-icons.js`，为不同文件类型生成内联 SVG 图标 —— 文档形状（圆角矩形 + 右上角卷边）+ 中央语言缩写 + 右下角后缀标签，风格参考「生成Python文件图标」样例。
  - 覆盖 60+ 种后缀：Markdown / Python / JS / TS / HTML / CSS / JSON / YAML / SQL / Shell / Go / Rust / Java / C/C++ / Dockerfile / Nginx / PromQL 等，每类有独立配色。
  - 支持特殊文件名：`Dockerfile`、`Makefile`、`README`、`LICENSE`、`CHANGELOG`（无后缀也能识别）。
  - 纯内联 SVG，无外部图片依赖，离线可用；按后缀缓存，同类文件只生成一次。
  - `file-icons.js` 未加载时自动回退为通用 📄 emoji。
  - 图标接入点在 `src/24-core-files.js` 的 `renderNode`（`buildTree` 渲染链路）。

## [v1.1.11] - 2026-09-24
### 新增
- **「代码块注释是否斜体」变成可选开关（「主题 → 阅读设置」，默认关闭即正体）**
  以前注释的斜体是硬编码在 `themeCss()` 里的一行 `font-style: italic`，用户无法关闭；现在由 `state.settings.commentItalic` 驱动，按它生成 `italic` / `normal`。
  默认正体：斜体只对拉丁字母有明显区分度，中文注释被强制倾斜后反而更难读。设置项按 `parsed.commentItalic === true` 读取 —— 只在显式存过 true 时才开启；老用户 localStorage 里没有该字段，升级后即按新的「正体」默认值处理，不会出现「没开过却还是斜体」。
  `themeCss()` 新增可选第二参数 `opts.commentItalic`：传了就按传的算，不传则回落 `state.settings`。阅读器与导出 HTML 走回落路径；`buildPdfCss()` 显式透传 —— 它带着 PDF 配色调用同一函数，显式传参可避免「谁决定了输出」藏在函数体里。
  开关改动后由 `applySettings()` 重新生成主题样式（该规则写在生成的 CSS 文本里，不是 CSS 变量），所以改完立即生效，无需重开文档或切主题；阅读器 / 导出 HTML / 导出 PDF 三处产物共用同一份 CSS。
  `.hljs-emphasis`（Markdown 的 `*斜体*`）不受影响，仍为斜体 —— 只动了注释那一条规则。

## [v1.1.10] - 2026-09-24
### 优化
- **PDF 水印 logo 移到纸面右上角，不再与一级标题同层**（用户反馈「往上移一点，在整个文件的右上角」）
  - 做法：新增纯函数 `pdfLogoVerticalPlan(layout)`，把**首页**的内容框上边距单独收紧
    （`@page :first { margin-top: firstTop }`），logo 贴着内容框顶就落在纸面角落；
    收紧掉的那一段再由 `body { padding-top }` 补回去 —— 两者之和恒等于 `marginV`，
    所以**首页正文位置一个字都没动**。
  - 默认（A4 / 上下 20mm / 左右 18mm）：`firstTop = 4mm`、`body padding-top = 16mm`、logo 13mm，
    于是 logo 从距纸顶 **20.11mm 上移到 3.97mm**（水平仍是 `195.00–207.96mm`、距纸右缘 2mm），
    与正文留 3mm 间隙；一级标题基线仍在 35.98mm，**不会与 logo 同层**。
  - 上边距下限 3mm：用户的 `marginV` 比「logo + 间隙」还窄时，logo 优先贴到 3mm、
    首页正文让路下移；宽度不足 4mm 时干脆不印（连同 `@page :first` 一起不出，
    版面回到与「从来没有水印」完全一致）。
### 修复
- **查清了 v1.1.04→v1.1.06「logo 被负偏移推出纸外」的真正机制**（本次首次真渲染取证）：
  Chromium 把每一页的内容**裁剪在 `@page` 内容框内** —— 每页内容流里都有
  `… re W* n` 裁剪指令，范围正是内容框；越界的 logo **连绘制指令都没有**。
  而且元素溢出还会触发**整页缩放**（实测内层 CTM 从 `3.125` 掉到 `2.9039`，
  整篇文档被缩小、页数都变了）。
  **结论：内容画不进 `@page` 页边距留白区；要移动 logo 只能改内容框（`@page :first`），
  负偏移永远不要用。**
### 说明
- **本次做了真渲染验证**（前两版仅静态推算）。用无头 Edge 打印本项目
  `buildPdfDocumentHtml()` 生成的真实导出 HTML，再从 PDF 内容流里量测
  （Python 标准库 `zlib` 解析，无第三方依赖）：

  | 变体 | 首页内容框顶 | logo | 首页正文基线 |
  |---|---|---|---|
  | 默认（有 logo） | 3.97mm | `x 195.00–207.96`、`y 3.97–16.93` | 35.98mm |
  | 默认（无 logo） | 3.97mm | — | **35.98mm**（与上一行相同 → 正文未被牵动） |
  | 上下边距 10mm | 2.91mm | `y 2.91–15.87` | 34.92mm |
  | 左右边距 10mm | 11.91mm | 缩到 4.76mm | 35.98mm |
  | 左右边距 0mm | 20.11mm | 不印 | 35.98mm（版面与改动前一致） |

  第 2/3/4 页内容框顶始终是 20.11mm → **`@page :first` 确实只影响首页**。
- 发出 CSS 的不变量也扫了一遍：`marginH` 0→40mm × `marginV` 0→40mm × A4/Letter/A5，
  共 **1353 种组合 / 16121 条断言**全部通过（正文宽度恒等于「纸宽 − 2×marginH」，
  默认仍是 `[18mm, 192mm]` / 174mm；`body` 的 padding-bottom 恒为 0）。
- 改动文件：`src/23-core-parse.js`（新增 `pdfLogoVerticalPlan`，`buildPdfCss` 与
  `buildPdfDocumentHtml` 共用它）、`AGENTS.md` §6.16（改写为「纸面右上角」方案，
  并留下量测方法与两条实测结论）、`CHANGELOG.md`；`js/app.js` 由 `src/` 重新拼接生成
  （未手改），`node --check`、`tools/scope_check.js`、`node tools/split_app.js --diff` 均通过。
- **升级后请按 `Ctrl + F5` 强制刷新**（`index.html` 的 `?v=` 已升到 1.1.10）。

## [v1.1.09] - 2026-09-24
### 改进
- **文本上色改为按「选区位置」精确定位**（用户反馈「似乎无法识别行，而是根据关键字进行定位」）
  - 旧实现只拿**选中的文字内容**在源码里搜，要求「全文唯一命中一处」，否则报
    「无法在源码中唯一确定选中的文字」。于是**同一行里出现两次的同一个词根本没法上色** ——
    用户明明只选了一处，却因为这个词在行里出现了两次而被拒绝。
  - 现在改用**选区在 DOM 里的字符偏移**反推源码位置，位置天然唯一，与文字是否重复无关。
  - 修复前后对照（均已验证）：
    | 场景 | 旧实现 | 新实现 |
    |------|--------|--------|
    | `the cat sat on the mat`，选第二个 the | ✗ 报错 | ✓ 定位到 15 |
    | `the cat sat on the mat`，选第一个 the | ✗ 报错 | ✓ 定位到 0 |
    | `云服务器很贵，云服务器很快`，选第二个 | ✗ 报错 | ✓ 定位到 7 |
    | `这是**加粗**的文字，选中「文字」` | ✗ 报错 | ✓ 定位到 15 |
  - 实现要点：收集块内可见字符并记录「节点 + 偏移」→ 把选区起点/终点换算成字符序号
    → 把源码行逐字映射回下标（跳过 `**`/`__`/`~~`/`*`/`_`、`<font>` 标签、`<br>`）
    → 加上行首偏移得到全文位置。
  - 保留了原来的内容搜索作为**回退**：选区横跨多个块、或表格单元格等特殊结构时，
    位置映射不成立，仍走旧逻辑（调用顺序：先位置、后内容）。
  - 顺带修掉一个终点语义 bug：选区**终点**的偏移指向「最后一个字符之后」，
    超出节点文字长度，旧查法会返回「找不到」，导致整段加粗文字这类选区映射失败。
- **`tools/split_app.js --checkall` 支持 `--baseline` 指定比对基线**
  - 此前基线写死为 `backup/_orig_check/js/app.js`（v1.0.72），项目改了多个版本后，
    历次有意修改都会被报成「找不到」，噪声淹没真问题。
  - 用法：`node tools/split_app.js --checkall --baseline backup/markdown-viewer-v1.1.08.zip`
    （可直接给 zip，无需手工解压）。
### 说明
- 本次改动是纯逻辑，**未做浏览器实测**（按 §7 约定）。验证方式：
  从 `src/30-core-fence.js` 抠出相关函数，用最小 DOM 桩直接跑映射断言，
  覆盖「行内重复词 / 带 markdown 标记 / 已有 `<font>` / 列表项 / 嵌套子节点」共 6 类场景，全部通过。
- 改动文件：`src/30-core-fence.js`（新增定位函数并接入 `locateSelectionInSource`）、
  `tools/split_app.js`（新增 `--baseline`）、`AGENTS.md` 新增 §6.18、`CHANGELOG.md`；
  `js/app.js` 由 `src/` 重新拼接生成（未手改）。
- **升级后请按 `Ctrl + F5` 强制刷新**（`index.html` 的 `?v=` 已升到 1.1.09）。

---

## [v1.1.08] - 2026-09-24
### 修复
- **PDF 页边距：左右两侧对称，抽屉里的即时预览不再「左贴右空」**
  - v1.1.07 已把页边距从「算两遍」改回只算一遍，但当时是把右边距交给
    `body` 的 `padding-right`、左边距仍留给 `@page`。
    `@page` 在屏幕上不生效，于是抽屉里的**即时样式预览**变成文字贴左、右侧留白一块。
  - 现在左右边距统一由 `body { padding: 0 <marginH>mm }` 提供（屏幕与打印都对称），
    `@page` 只保留四值里的上下边距、左右为 `0`；
    上/下边距仍必须留在 `@page`，否则第 2 页起会贴到纸边。
  - 正文左右边界不变，仍是 `[18mm, 192mm]`／宽度 **174mm**（与历史值一致）。
- **PDF 水印 logo：页边距调小时不再压住正文**
  - 根因：logo 宽度写死 13mm，而它只能落在右侧那条留白带里，带宽恰好等于 `marginH`。
    13mm 图 + 2mm 右边距 + 3mm 间隙需要 **18mm** 带宽，因此用户把
    「页边距 左右」调到 15mm 以下时，logo 就会盖住正文首行的右端（`marginH = 0` 时整块压在正文上）。
  - 现在宽度由新增的纯函数 `pdfLogoWidthMm(layout)` 统一决定（= `min(13, marginH − 5)`），
    `buildPdfCss` 与 `buildPdfDocumentHtml` **共用同一个判据**，不会出现「CSS 按一种尺寸排、
    HTML 按另一种插节点」。宽度不足 4mm（认不出）时干脆不印水印，
    与「读不到 logo 文件就不印」一样属优雅降级。
  - 默认 `marginH = 18mm` 时仍是 13mm／间隙 3mm，**默认外观与之前完全一致**；
    实测对应关系：`marginH` 18→13mm、15→10mm、10→5mm、≤8→不印。
### 说明
- 判定标准（已写入 `AGENTS.md` §6.16）：A4 + 18mm 时正文左右边界必须是 `[18mm, 192mm]`、
  宽度 **174mm**；`body` 的 padding 上下必须为 `0`（一旦给 body 加「整页边距」，
  页边距就被算了两遍，v1.1.06 曾因此把正文挤到 138mm）。
- 本次仍**未做渲染实测**（按 §7 约定）。上面的数字来自对 `buildPdfCss` 真实输出做盒模型演算：
  把 `marginH` 从 0 扫到 40mm、`marginV` 取 6 档、A4/Letter/A5 三种纸张共 **738 种组合**，
  逐条断言「正文宽度 = 纸宽 − 2×marginH」「logo 左边缘 ≥ 正文右边界」
  「CSS 出 logo 规则 ⇔ HTML 里真的插了节点」，全部通过。
- 改动文件：`src/23-core-parse.js`（`buildPdfCss` / 新增 `pdfLogoWidthMm`）、`AGENTS.md` §6.16、`CHANGELOG.md`；
  `js/app.js` 由 `src/` 重新拼接生成（未手改），`node --check` 与 `tools/scope_check.js` 均通过。
- **升级后请按 `Ctrl + F5` 强制刷新**（`index.html` 的 `?v=` 已升到 1.1.08）。

## [v1.1.07] - 2026-09-17
### 修复
- **修复导出 PDF 的正文区域被挤窄**（用户反馈「文字边界变窄了」）
  - 根因：v1.1.06 为给右上角 logo 让位，把**整个**页边距同时写进了 `@page` 和 `body padding`
    （`@page { margin: 20mm 18mm }` + `body { padding: 20mm 18mm }`），等于页边距算了两遍
  - 症状：A4 + 20mm/18mm 下正文可用宽度从 **174mm 缩到 138mm**（少 21%），左右各多 18mm、上下各多 20mm 空白
  - 修复：页边距只算一遍，并按方向分工 ——
    上下边距与左边距交给 `@page`（分页时**每页**都要生效）；右边距由
    `@page` 的右侧 `0` + `body` 的 `padding-right = marginH` 共同构成，
    于是正文左右边界回到 `[18mm, 192mm]`（宽度 174mm，与历史值一致）
  - 右侧那条 `body` padding 带继续充当 logo 落点：logo 位于 `[192mm, 208mm]`，
    距纸张右边缘 2mm、与正文留 3mm 间隙，仍然不压正文
  - logo 尺寸/偏移微调：宽 14mm → 13mm，`top: 2mm; right: 0` → `top: 0; right: 2mm`，
    于是它更靠近右上角（此前距纸张上边缘约 42mm，现在与正文顶部对齐即 20mm）
### 说明
- **判定「页边距有没有算两遍」的唯一可靠标准**：A4 + 18mm 时正文左右边界必须是
  `[18mm, 192mm]`、宽度 **174mm**。改完 `buildPdfCss` 请照这个数核对（已写入 `AGENTS.md` §6.16）
- 改动文件：`src/23-core-parse.js`（`buildPdfCss`）、`AGENTS.md` §6.16、`CHANGELOG.md`；
  `js/app.js` 由 `src/` 重新拼接生成（未手改）
- **升级后请按 `Ctrl + F5` 强制刷新**（`index.html` 的 `?v=` 已升到 1.1.07）
- 本次**未做渲染实测**（按 §7 的既有约定）。曾尝试用无头 Edge 渲染「修复前 / 修复后」两份
  长文对比页数，但三份内容完全不同的文档渲出的 PDF 都是 1 页 / Letter / ~75KB（彼此相差 1 字节），
  说明该环境下的渲染并未反映测试内容，**故不采纳为证据、也不据此下结论**。
  上面的数字来自对 `buildPdfCss` 实际输出做盒模型计算（页宽 210mm − 左 18mm − 右 18mm = 174mm）。

## [v1.1.06] - 2026-09-16
### 修复
- **PDF 水印 logo 位置：落在右上留白区，不再压正文**（用户反馈「出现在文字区域了，需要再上一点和右一点」）
  - 根因：`.pdf-logo` 用 `top:0; right:0` 时，定位基准是**正文内容区**，
    所以 logo 压在正文上；而之前试过的**负偏移**又会把 logo 整块推到纸张之外。
  - 修复分两步：
    1. `body` 加上与 `@page` 相同的 `padding`（并在 `buildPdfCss` 里加
       `position: relative; box-sizing: border-box`）——
       这样 body 的 padding-box 边缘正好是「内容区／留白区」的分界线。
    2. `.pdf-logo` 改成 `top: 2mm; right: 0`，logo 就贴在这条分界线上、
       整块落进右侧留白，既不压正文也没出纸。
### 优化
- **水印改用预生成的小图 `hutao-logo-300.jpg`（300×300 / 26KB）**，不再每次拿 1022×1022 原图压缩
  - 原来每次导出都要 fetch 原图（127KB，base64 后 169KB）再在浏览器里 canvas 缩放；
    现在只需读一张 26KB 的小图（base64 约 34KB），**体积降到 1/5**，也省掉了缩放步骤。
  - `loadPdfLogo` 优先读小图；小图缺失时回退到原图 + `downscaleLogoBlob`，仍失败则不印水印。
### 实测记录（本次确实做了渲染验证）
用系统自带 Chromium（`--headless=new --print-to-pdf`）渲染，再做像素级分析。
logo 的精确位置用「带 logo 的图 − 删掉 logo 节点的图」逐像素相减得出：
| `right` | logo 左边缘 | 内容区右边界 | 结果 |
|---------|------------|-------------|------|
| `0` | x=726 | x=726 | ✓ 正好在留白区 |
| `1mm` | x=722 | x=726 | ✗ 压正文 |
| `2mm` | x=719 | x=726 | ✗ 压正文 |
最终实测：logo 13.8mm × 13.8mm，距纸张右边缘 4.2mm、上边缘 2.1mm，
左边缘恰好等于内容区边界 → 完全不压正文。
另用 4 页文档验证：PDF 里只有 **1 个**内嵌 JPEG（logo 只出现一次，未逐页重复）。
### 说明
- **升级后请按 `Ctrl + F5` 强制刷新**（`index.html` 的 `?v=` 已升到 1.1.06），并**重启 `serve.py`**。
- 改动文件：`src/23-core-parse.js`、`tools/split_app.js`（KNOWN_FIXED 白名单）、
  `AGENTS.md` §6.16、`CHANGELOG.md`，新增 `hutao-logo-300.jpg`。

---

## [v1.1.05] - 2026-09-16
### 新增
- **YAML 代码块支持 `<变量>` 占位符高亮**（用户需求）
  - 尖括号内的内容按**变量色**上色，例如 `host: <服务器地址>`、`url: http://<主机>:<端口>/api`、
    列表项 `- <第一项>`、`cmd: cp <源> <目标>` 都生效
  - 尖括号自身仍按符号色，中间内容按变量色 —— 与 bash 的表现完全一致
### 说明
- **「颜色和 bash 一样」的实现方式**：不是抄一份配色，而是**用同一个 `className`**（`variable`）。
  两者都输出 `hljs-variable`，CSS 里统一映射到 `var(--md-variable)`，
  所以以后换主题 / 改配色时，YAML 和 bash 会自动保持一致，不需要在 YAML 侧维护颜色。
- **规则放在 `js/yaml.js`**，与 `js/bash.js` 里的那条完全一致，两处要一起改。
  `js/*.js` 是**独立模块**，由根目录 `app.js` 的 `CONFIG_FILES` 动态加载，
  不属于 `js/app.js` 的拆分范围，所以这次**不需要重新拼接 `js/app.js`**，也没动 `css/style.css`。
- **规则内容限定「不含空白」是有意的**：若允许空白，比较式 `cond: a < b` 这类写法里
  两个尖括号之间的整段文本会被当成变量染色，误伤远大于收益。
- **已知代价**：值里写 XML 片段（`html: <b>粗体</b>`）会把标签名 `b`、`/b` 也染成变量色。
  整段仍可读，且 YAML 里直接内嵌 XML 属少见写法，取舍上可接受。
- 已做的静态验证（**未做浏览器实测**，按既有约定）：
  占位符 / 列表项 / URL 内 / 同名多个占位符 / `$VAR` 共 5 类正常场景全部命中变量色；
  块标量 `key: >`、`key: >-`、`key: |`、合并键 `<<: *default`、比较符 `a < b`、
  注释行 `# ...`、原有属性键共 7 类易误伤场景**均未误匹配**；
  并确认 YAML 与 bash 输出的 `className` 完全一致（都是 `hljs-variable`）。
- **升级后请按 `Ctrl + F5` 强制刷新**（`index.html` 的 `?v=` 已升到 1.1.05）

---

## [v1.1.04] - 2026-09-16
### 新增
- **PDF 第一页右上角加上项目 logo 水印**（用户需求）
  - 用根目录的 `hutao.jpg`（1022×1022），水印显示宽度 **14mm**、等比缩放
  - **只出现在第一页**：用 `position: absolute`（**不是** `fixed` —— fixed 会在每一页重复）。
    绝对定位元素相对「首页内容框」定位，天然只落在第一页
  - 取负的 `top` / `right`（等于 `@page` 的页边距值）把 logo 推进页边距区域，
    所以它落在右上角留白里、**不占正文位置**（绝对定位也脱离文档流，不影响排版）
  - 跟随页面设置自适应：页边距改成别的值，logo 位置也跟着对齐
  - 导出 PDF 与抽屉内的即时预览、弹层真实预览**三处都带水印**，保证「预览 = 导出」
  - 不带底板（按需求选择「原图直接放」），深色主题下也保持 logo 原样
### 优化
- **logo 内联前先缩放到 200×200**：原图 127KB，base64 内联后 169KB，
  而水印只显示 14mm（96dpi 下约 53px）；缩放到 200×200（300dpi 印刷也够清晰）
  后 base64 体积降到约 1/8，每次导出/预览少传约 150KB。
  用 canvas 在浏览器里实时缩放，**不引入任何构建步骤或依赖**，双击 `index.html` 仍然可用
- **水印读不到时不阻断导出**：logo 读取失败（如 `file://` 下 fetch 被浏览器拦截）
  会**优雅降级为不印水印**，而不是让整个导出失败或弹错 —— 导出 PDF 本来就需要本地服务器
- logo 读成功后缓存在内存里，同一次会话内不会重复读取
### 修复
- **`--checkall` 的行匹配窗口过小导致大量误报**
  - 现象：给 PDF 加水印后，拆分校验一次性报出「3236 行在拼接结果中找不到」
  - 根因：匹配窗口写死 60 行。本次新增的 logo 区块超过 60 行，
    基线行落到窗口外后匹配失败、**指针随之错位**，后面每一行都被误报
    （实测 4807 条未匹配里，**4760 条（98%）是错位误报**，真实改动只有 47 行）
  - 修复：① 窗口改为「产物比基线多出的行数 + 200」；
    ② 判定「某行是否真的消失」改为查**整篇产物的集合**，而不是只看窗口内 ——
    这样单行被改写不会连锁污染后续判定
  - **已做反向验证**：故意从 `src/21-core-anchor.js` 删掉一行真实代码后，
    检查器**准确报出且只报出这一行**；还原后恢复通过
- 把本次三处整函数改写登记进 `REWRITTEN_FUNCS`（`exportCurrentPdf`、
  `refreshPdfPreview`、`generatePdfPreview`，因外包一层 `loadPdfLogo` 回调而整体缩进 +2），
  以及 5 条行级 `KNOWN_FIXED`，让 `--checkall` 恢复通过
### 说明
- **需要实测确认**（按既有约定，本次未做浏览器实测）：水印在真实 PDF 里的
  位置与大小、以及深色主题下 logo 的观感。若位置需要微调（更靠内 / 更靠外 / 更大），
  改 `src/23-core-parse.js` 里 `.pdf-logo` 的 `top`/`right`/`width` 即可
- 水印只加在 **PDF 导出**路径上：导出的 HTML（`exportCurrentHtml`）**不含**水印，
  阅读界面也不会显示 —— 它是 PDF 的品牌标记，不是页面内容
- 前端逻辑没有改动任何既有行为，只在三处构建 PDF HTML 的地方多传一个 logo 参数
- 已做的静态验证：
  `buildPdfDocumentHtml` 在「有 logo / 无 logo」两种情形下输出正确（有则插入
  `.pdf-logo` 节点并带 data URL，无则不插入、正文完好）；
  `.pdf-logo` CSS 为 `position: absolute` 且用页边距值做负偏移；
  `downscaleLogoBlob` 5 项断言通过（1022×1022→200×200、400×200→200×100、
  100×500→40×200、120×120 不放大、objectURL 均被释放）；
  `loadPdfLogo` 6 项断言通过（正常 / 命中缓存只读一次 / fetch 失败→null /
  404→null / FileReader 出错→null）；
  `--checkall` 与 `scope_check.js` 通过
- **升级后请按 `Ctrl + F5` 强制刷新**（`index.html` 的 `?v=` 已升到 1.1.04）

---

## [v1.1.03] - 2026-09-16
### 变更
- **PDF 导出引擎：Prince → 系统自带的 Edge / Chrome（去掉右上角 "Prince" 水印）**（用户需求）
  - **背景**：之前用 Prince 把 HTML 转 PDF。Prince 免费「非商业授权」会在输出 PDF 的
    右上角**强制盖一个 `Prince` 水印**。该水印由二进制自己添加，
    **没有任何命令行参数或 CSS 能去掉它**，也不可替换成别的图案 —— 只能购买授权消除。
  - **改动**：`serve.py` 改为调用**无头 Chromium**（Edge / Chrome）打印 PDF。
    - Windows 10/11 自带 Edge，**开箱即用、无需安装任何东西**，且输出**无水印**
    - 自动探测顺序：环境变量 `MD_PDF_BROWSER` → `PATH` → 各平台默认安装位置
      （Windows 下同时查 `Program Files` 与 `Program Files (x86)`，因为 64 位系统上
      Edge 也装在 x86 目录下；macOS / Linux 路径同样覆盖）
    - 新增环境变量 `MD_PDF_BROWSER`：指定浏览器可执行文件路径（绿色版 / 自定义安装）
    - 新增环境变量 `MD_PDF_ENGINE=prince`：**切回 Prince** —— 供已购授权的用户使用
      （Prince 的 paged-media 保真度确实更好，授权版没有水印）
  - **实现要点**（都是 Chromium 与 Prince 的差异，逐条处理过）：
    | 差异 | 处理 |
    |---|---|
    | 复用用户默认 profile 时，若浏览器已开着，请求会被交给已运行实例、**不产出 PDF** | 用 `tempfile.mkdtemp()` 建**独立临时 profile**，`finally` 里 `shutil.rmtree` 清理 |
    | Chromium 常带着无害告警返回非 0 退出码，但 PDF 已生成 | 改为按**产物**判定：文件存在且 `size > 0`（0 字节也算失败，比原来的「仅判断存在」更严） |
    | 默认会印上页眉页脚（文件路径 / 日期 / 页码） | 传 `--no-pdf-header-footer` |
    | Prince 需要 `--css-dpi 96` | 不再传：Chromium 排版本身按 96 CSS px/英寸，与 CSS 的 px 一致 |
    | Prince 需要 `--javascript` | 不再传：导出的 HTML 是自包含的（无 `<script>`，图片已内联为 data: URL） |
    | 临时 profile 目录需要清理 | `finally` 里一并删除，不留残留 |
  - **接口与产物路径不变**：仍是 `POST /api/export-pdf`，仍是用毕即删的临时文件；
    前端（导出、抽屉内真实 PDF 预览）**一行都没改**。
- 环境与文档同步更新：`ENVIRONMENT.md`（去掉「安装 Prince」小节，改为说明浏览器方案与环境变量）、
  `setup-env.ps1`（第 4 步从「检测 Prince」改为「检测 PDF 引擎」，找不到浏览器时给出指引；
  Prince 降级为可选探测）、`AGENTS.md`（新增 PDF 引擎小节，记录上述差异坑）。
### 说明
- **需要实测确认的三点**（按既有约定，本次未做浏览器实测）：
  1. Chromium 是否按 `@page { size: A4; margin: 20mm 18mm }` 正确应用纸张与页边距
  2. 页眉页脚是否已完全关闭（`--no-pdf-header-footer` 在较旧版本上可能不被识别）
  3. `page-break-after: avoid`（标题不跨页）在 Chromium 下的实际效果是否够用
     —— 「标题不落单在页底」这块 Chromium 的实现比 Prince 弱，若观感不佳可后续改用
     `break-inside: avoid` 等替代写法调整
- **本次只改了 `serve.py` 与文档，未改任何前端代码**：`buildPdfCss()` / `buildPdfDocumentHtml()`
  生成的 HTML/CSS 原样不变，所以 PDF 配色与版式设置的行为不受影响。
- 已做的静态验证：`serve.py` 通过 `py_compile`；浏览器探测逻辑在
  「默认 / 环境变量指向不存在路径 / 环境变量指向存在路径」三种情形下行为正确；
  参数拼接断言全通过（含 `--headless=new`、`--no-pdf-header-footer`、独立 profile、
  `file://` URI 生成、含空格路径被正确转义为 `%20`、不再传 `--css-dpi`）；
  `setup-env.ps1` 通过 PowerShell 语法解析。
- **升级后请按 `Ctrl + F5` 强制刷新**（`index.html` 的 `?v=` 已升到 1.1.03）；
  若 `serve.py` 已在运行，**需要重启它**（`Ctrl+C` 后重新 `python serve.py`）才会生效。

---

## [v1.1.02] - 2026-09-16
### 修复
- **图片背景与图片不贴合，像「相框把图片包起来」**（用户报告）
  - v1.1.01 给图片铺底时留了 6px 内边距（当时想法是「圆角/底板要看得出来」），
    实际观感是**四周多出一圈白边、像给图片加了个相框**，不是想要的「只补一层底板」
  - 修复：内边距改为 **0**，圆角改为 **0**，让背景**紧贴图片边缘**
  - 涉及三处：`css/style.css` 的 `padding` / `border-radius`、
    `applySettings()` 写入的 `--md-image-padding`、导出 HTML 的 `img` 规则
  - 只影响「有没有那圈边」，白底与开关逻辑不变
- **右键正文的二级菜单（「⇥ 缩进」「➕ 插入」）不弹出，只看到主菜单出现滚动条**（用户报告）
  - 根因：**v1.1.0 引入的回归**。当时为解决「在文档靠下的位置右键，底部的『删除』
    被窗口下沿裁掉」，给主菜单 `#content-context-menu` 加了
    `max-height: calc(100vh - 16px)` + `overflow-y: auto`。
    但**二级菜单是主菜单的后代节点**（`.context-submenu` 在 `.context-submenu-wrap` 里，
    wrap 又在主菜单内），主菜单一旦成为溢出容器，
    向右绝对定位展开的子菜单就被它**裁剪**掉了 ——
    表现为「子菜单不出现，主菜单反而出现滚动条」。
  - 具体表现：子菜单宽度约 168px，被裁在菜单边框内只剩一条缝，
    于是 `overflow-y: auto` 把这点内容当成纵向溢出，画出了滚动条。
  - 修复：**移除主菜单上的 `max-height` 与 `overflow-y: auto`**。
    「低处右键被遮挡」这个问题本来就由 JS 解决，不依赖 CSS：
    `clampMenuIntoViewport()` 用 `getBoundingClientRect()` 量出菜单**真实高度**后
    整体上移、让底边贴住视口底部（`top = vh - h - margin`），
    根本没有超出视口的机会，所以那条 CSS 兜底是多余且有害的。
  - 教训（已记入 AGENTS §6.9 修订）：**给一个容器加 `overflow` 前，
    必须先确认它的后代里有没有需要「溢出显示」的绝对定位元素**
    （下拉菜单 / 悬浮卡 / tooltip）。本次就是「修一个问题时制造了另一个问题」——
    与 §6.10（复用 `hasBlockTarget` 当删除判据）、§6.13（`closeExportMenu` 被埋进子函数）
    同属一类：**改动一个共享的基础设施时，没有检查它的其他使用者**。
### 说明
- **本次只改 CSS 一行规则（删除），未改任何 JS 逻辑**：
  `clampMenuIntoViewport`、`positionCtxSubmenu`、菜单的 HTML 构建全部保持原样，
  所以「低处右键」与「子菜单左右/上下翻转」两个既有能力都不受影响。
- 关于控制台里的其他信息，**都不是本次问题的原因**，逐条说明如下：

  | 控制台信息 | 判定 |
  |---|---|
  | `chrome-extension://invalid/:1 ... net::ERR_FAILED` | 无关：浏览器扩展自身加载失败，与本项目无关 |
  | `[Markdown Viewer] 离线渲染器已启用 (v1.1.01)` | 正常启动日志 |
  | `[Markdown Viewer] 默认目录已缓存到浏览器` | 正常：默认目录快照缓存成功 |
  | `about:srcdoc:1 Blocked script execution ... allow-scripts` | 无关：PDF 预览的 `<iframe srcdoc>` 沙箱，本项目有意不授予 `allow-scripts` |

  特别说明：**子菜单被裁切不会抛出 JS 异常**（只是不可见），
  所以控制台里并没有与二级菜单相关的错误堆栈。
- **升级后请按 `Ctrl + F5` 强制刷新**：本次改的是 `css/style.css`，
  浏览器缓存旧样式表会看不到修复效果（`index.html` 的 `?v=` 已升到 1.1.02）。
- 未做浏览器实测（遵循既有约定）；已用静态检查断言验证：
  主菜单无 `overflow` / `max-height`、子菜单仍为 `position: absolute` 展开、
  定位参照 `.context-submenu-wrap` 未被污染、图片背景为 0 内边距 0 圆角（完全贴合）、
  图片背景的开关与改色逻辑未受影响。

---

## [v1.1.01] - 2026-09-16
### 新增
- **图片背景色（默认白色，可在设置里改）**（用户需求）
  - 目的：透明 PNG / SVG（截图、流程图、公式图）本身没有底板，
    在暗色主题下与深色页面背景糊在一起，很难看清
  - 默认给**所有正文图片**铺一层白底，图片边缘留 6px 内边距（否则背景紧贴图片、看不出效果）
  - 入口：**主题抽屉 → 阅读设置**，两项：
    | 控件 | 作用 |
    |---|---|
    | ☑ 给图片加背景色 | 总开关，默认开启；关掉后完全恢复改动前的外观 |
    | 图片背景色 | 取色器，默认 `#ffffff`，可改成任意颜色（如米色/浅灰更柔和） |
  - **实现要点**：用 CSS 变量 `--md-image-bg` / `--md-image-padding` 驱动样式表，
    `box-sizing` 保持 `content-box` 并把背景画在 padding 区域，
    所以**图片本身不会被拉伸或变形**，只是多了一圈底板
  - 变量有 `transparent` / `0px` 兜底：即使 JS 没跑，外观也与改动前一致
  - 设置随其他阅读设置一起存进 `localStorage`，刷新后保留
  - **向后兼容**：老版本的设置里没有这两个字段，按「开启 + 白底」处理
    （用 `!== false` 判断而不是 `Boolean()`，所以只有用户显式关过才会是关闭态）
  - **颜色值校验**：只接受合法 CSS 颜色字面量（`#rgb` / `#rrggbb` / `#rrggbbaa` /
    具名色 / `rgb()` / `hsl()`），拒绝含 `;` `{` `}` `url(` 的字符串，避免样式注入
  - 导出 HTML 也带上同样的图片背景（PDF 本身是白底页面，无需处理）
### 修复
- **打开页面时，主题抽屉里的阅读设置控件显示的是 HTML 默认值而非用户存过的值**
  - 根因：`renderSettingsEditor()` 原先只在 `openDrawer()`（打开抽屉）时调用，
    所以页面刚加载那一刻，控件显示的是 `<input>` 里的硬编码默认值；
    用户打开抽屉时它才被纠正 —— 表现为「我刚打开页面时看到的字号/开关和我设的不一致」
  - 修复：`init()` 里 `loadSettings()` + `applySettings()` 之后补一次
    `renderSettingsEditor()`，让控件状态与实际生效的设置始终一致
  - 说明：这只影响控件显示，实际渲染一直用的都是正确值（`applySettings()` 在 init 里就跑过）
### 说明
- 本版本**只新增样式与设置项，未改动任何渲染逻辑**：Markdown 解析、图片路径解析、
  相对路径映射（`state.imageMap`）都保持原样，只是给 `<img>` 加了一层背景底板
- 图片背景对所有正文图片生效（含网络图片与 `data:` 图片），行为统一可预期；
  若某张图本身就是深色底（如深色主题的截图），可在设置里把背景色调成
  与图片底色一致，或直接关掉总开关
- 单元验证：`applySettings` 三种情形（默认白底 / 关闭透明 / 自定义色）
  与 `normalizeCssColor` 10 个用例（合法值通过、含 `;` `{` `}` `url(` 的恶意值全部拒绝）
  共 14 项断言通过；`loadSettings` 向后兼容 5 种情形共 8 项断言通过；
  设置项绑定 + 即时生效 + 持久化 8 项断言通过。**未做浏览器实测**（遵循既有约定）

---

## [v1.1.0] - 2026-09-16
### 新增
- **文档列表标题栏新增「⟳ 重载当前目录」按钮**（用户需求）
  - 位置：左侧「📄 文档列表」标题栏右侧、文件计数旁边
  - 作用：重新读取当前目录内容，刷新左侧文件列表 —— 用于在编辑器 / 终端里
    新增、删除、改名文件后，不重新打开文件夹就能看到最新列表
  - **保留阅读现场**：重载后若当前打开的文档仍存在，会重新读取其内容并
    **保留滚动位置**（`.content` 与 window 两级滚动都恢复），不跳回欢迎页；
    若该文档已被删除 / 改名，才回到欢迎页并**点名说明**是哪个文件不见了
  - 重载期间按钮转圈并禁用，防止连点（重读目录是异步的）
  - 尊重 `prefers-reduced-motion`：系统开启「减少动态效果」时不转圈
  - **三种目录模式的处理**（能力不同，明确区分而不是静默失效）：
    | 当前目录来源 | 重载行为 |
    |---|---|
    | 目录句柄（File System Access） | 真正重读磁盘，能看到外部改动；权限不足时就地重新申请 |
    | 缓存快照模式（file:// 或 Apache/HTTP 下的 `<input webkitdirectory>`） | 浏览器安全限制不允许脚本重读用户选过的目录 → 明确提示原因并引导「打开文件夹」重新选择 |
    | 尚未打开任何目录 | 提示先点「打开文件夹」 |
### 修复
- **「打开默认目录 / 设定默认目录」点击后完全无反应，控制台报 `closeExportMenu is not defined`**（用户报告）
  - 现象：点这两个菜单项，抛 `Uncaught ReferenceError: closeExportMenu is not defined`
    （`app.js:5338` / `app.js:5346`），两个功能都用不了
  - 根因：**v1.1.0 拆分 `bindEvents` 时，把嵌套辅助函数留在了错误的子函数里**
    - 拆分前 `bindEvents` 是单个 1422 行的大函数，`closeExportMenu` 定义在它**内部**
      （基线 L6457，缩进 6），而所有调用点也都在这个函数里 —— 天然可见，所以能用
    - 拆成 7 个功能域子函数后，`closeExportMenu` 被留在了 `bindContentMenuEvents` 内部，
      但 `bindFileOpenEvents` 也调用它 → **函数作用域隔离** → `ReferenceError`
  - 为什么之前没查出来：这个错误**语法完全合法**，`node --check` 查不出来；
    只有运行时点到那个按钮才会暴露。我之前的静态检查只验证了「标识符有声明」，
    没有验证「声明的位置对调用方可见」
  - 修复：把 `closeExportMenu` / `toggleExportMenu` 提到 **IIFE 顶层**（缩进 2），
    并改为在函数内部用 `document.getElementById` 现查元素，
    不再依赖任何子函数作用域里的变量
  - **新增防复发工具 `tools/scope_check.js`**：扫描「嵌套在某子函数内、却被其它顶层函数调用」
    的辅助函数并报错；已集成进 `--checkall`（`node --check` 之后自动运行）。
    该检查器经过反向验证：故意把 `closeExportMenu` 埋回 `bindContentMenuEvents` 时能准确报错（退出码 1）
  - 同类排查：`closeDefaultDirMenu`、`finish`、`autoResize`、`close` 等嵌套函数经核对
    均为「各子函数自带一份」或「仅本函数内调用」，不存在同类问题（唯一真实缺陷就是 `closeExportMenu`）
- **「打开默认目录」失效：句柄未授权时直接放弃，不走缓存兜底**（用户报告）
  - 现象：点「默认目录 ▾ → 📂 打开默认目录」，只弹一句「未获得默认目录访问权限」，目录打不开
  - 根因：`openDefaultDirectoryManually` 里，只要 IndexedDB 里存有目录句柄，
    _queryPermission_ 不为 `granted` 时就 `toast(...)` + `return`，**完全不去尝试缓存快照**
  - 为什么这会让功能「失效」：`file://` 下目录句柄的权限**不跨会话持久化**，
    每次打开页面句柄都在、权限都是 `prompt`；而无用户手势时 `requestPermission` 常被浏览器拒绝，
    于是每次点击都必然走到那个 `return`。可缓存快照里其实存着上次打开的目录内容，能正常浏览
  - 修复：未授权时**不再提前 return**，改为把 `state.dirHandle` 清空（避免后续写盘误用未授权句柄）
    后继续走缓存快照回退；只有「既无可用句柄、又无缓存」时才提示
  - 同类问题：`restoreDefaultDirectory`（启动时自动恢复）有一样的提前 return，
    且「授权成功但目录为空」时也不会回退快照 —— 一并修复
  - 顺带改进：启动时只在**确实存过句柄**（`hadHandle`）时才提示「需要重新授权」，
    从未设置过默认目录的用户不再被打扰
  - 修复后各场景：无句柄有快照 → 从快照打开；句柄授权失败但有快照 → 从快照打开；
    句柄可用 → 优先用句柄（可写回磁盘）；都没有 → 明确提示
- **非 Markdown 文件（.py / .js / .json 等）右键「✏️ 编辑」消失**（用户报告）
  - 现象：在非 Markdown 文件上右键，**整个菜单都不弹**，而是弹出浏览器原生右键菜单
  - 根因：`buildContentCtxMenuHtml(opts)` 里的 `opts.hasBlockTarget` 控制的是
    **「📋 复制 / 🏷️ 更改类型 / ✏️ 编辑」这一整组**，但 v1.0.72 新增「删除」功能时
    把它**误传成了删除的判据** `hasBlockTarget: canDeleteBlock`
  - 而 `canDeleteBlock = hasBlockItems && !isCodeFileBlock && !isCodeFile(path)` 对代码文件恒为 `false`，
    于是 `blockHtml` 整块为空；加上代码文件本来就 `insertMode='none'`、`indentMode='none'`、删除也不提供，
    `hasAny=false` → `showContentCtxMenu` 直接 return，**菜单完全不弹**
  - 修复：把两个判据拆开 —— `hasBlockTarget: hasBlockItems`（复制/更改类型/编辑）
    与新的 `canDelete: canDeleteBlock`（是否允许删除）分别传参
  - 修复后非 Markdown 文件的菜单恢复为「📋 复制 / ✏️ 编辑」，
    与 v1.0.71（最后一个正常版本）**完全一致**，且仍然不提供「更改类型」与「删除」
- **文档靠下位置右键时，菜单底部的「🗑️ 删除」被窗口下沿遮挡**（用户报告）
  - 根因：菜单定位写死了 `top: Math.min(y, window.innerHeight - 120)`。
    这个 `120` 是按**早期只有 3 个菜单项**时估的；后来陆续加了「缩进」二级菜单和「删除」项，
    菜单实际高度涨到约 **200px**，夹取量不够，底部溢出约 80px，
    **最下面的「删除」最先被裁掉**（菜单项越多，被裁的越是最下面那个）
  - 修复：新增 `clampMenuIntoViewport(menu, x, y)`，在菜单插入 DOM **之后**用
    `getBoundingClientRect()` 量真实宽高再定位：下方放不下就整体上移让底边贴住视口；
    菜单比视口还高时夹到顶部边缘（保证上半部分仍可点，而不是整体跑到屏幕外）；
    横向右边放不下则翻到光标左侧（与系统右键菜单一致）
  - CSS 侧加兜底 `#content-context-menu { max-height: calc(100vh - 16px); overflow-y: auto; }`，
    极小窗口下菜单内部可滚动，仍能点到「删除」
  - **注意 CSS 只加在 `#content-context-menu` 上，不能用 `.context-menu` 通配**：
    二级菜单 `.context-submenu` 复用了 `.context-menu` 类名且是 `position:absolute`
    向父级右侧展开的，给通配加 `overflow` 会把二级菜单裁掉
### 优化
- **核心逻辑从「单个 6700 行大文件」拆成 14 个功能片段**（用户需求：所有功能全放在一个 js 里很容易改错）
  - 新增 `src/` 目录，放 14 个功能片段；`js/app.js` 改为由它们**拼接生成**的产物
  - `src/` 分层（按依赖自下而上）：`00-header` → `10-core-util`（工具函数）→ `11-core-theme-def`（主题/版式定义）
    → `12-core-state`（全局状态）→ `20-core-markdown`（渲染器）→ `21-core-anchor` → `22-core-inline-html`
    → `23-core-parse`（解析/导出构建）→ `24-core-files`（索引/搜索/侧边栏）→ `30-core-fence`（编辑/撤销）
    → `31-core-block`（插入/缩进/删除）→ `40-ui-dir` → `50-ui-theme`（主题/PDF 预览）→ `60-ui-init`（初始化/事件）
  - 新增 `tools/split_app.js` 拼接与校验工具（`--bundle` / `--diff` / `--checkall` / `--list`）
- **`bindEvents` 从 1422 行巨石拆成 9 行调度 + 7 个功能域子函数**（本次拆分的重点收益）
  - 拆前是单个 1422 行、最深 **9 层嵌套**、内部零分节标记的函数，改任何一处都要在深层缩进里定位
  - 现按事件域拆为：`bindFileOpenEvents` / `bindThemeDrawerEvents` / `bindSidebarEvents` /
    `bindSidebarMenuEvents` / `bindContentMenuEvents`（637 行→原样搬移）/ `bindContentJumpEvents` / `bindGlobalEvents`
  - `bindEvents` 本身只剩 7 行调用，读代码时先看调度表即可知道每个功能绑定在哪个函数里
  - 拆分后最大函数从 1422 行降到 **639 行**
### 说明
- **版本号升到 1.1.0**（次版本号进位）：本次是源码组织方式的结构性调整，`js/app.js` 的形态从
  「手写单文件」变为「由 `src/` 拼接生成」，对后续所有开发方式都有影响，故按大版本更新
- **为什么不把模块做成相互独立的 IIFE**：实测 `js/app.js` 里涉及顶层函数的调用点有 **838 处**
  （`toast` 110 次、`escapeHtml` 55 次…）。独立 IIFE 意味着这些裸调用全要改成 `MD.xxx(...)`，回归风险远超收益。
  改成「片段 + 拼接」后**函数体一个字都不用动**
- **仍然是无构建、双击 `index.html` 即可用**：产物是单文件 `js/app.js`，`index.html` 仍只加载一个核心脚本，
  不需要 npm / Node / 网络。拼接只是开发期的整理手段，不是运行时构建
- **`index.html` 的加载方式完全没变**：仍然只有 `<script src="app.js?v=1.1.0">`，没有新增任何 `<script>` 标签
- **本次是纯「搬家」，零逻辑改动**，可用 `node tools/split_app.js --checkall` 复核：
  拼接结果与拆分前的原始文件**逐行一致（6200 个非空行）**
- **`update_version.py` 已适配**：版本字符串的真实来源变为 `src/60-ui-init.js`，
  脚本改完片段会**自动重新拼接**并校验版本号一致，无需手工操作
- **本次未做浏览器实测**（沿用既有约定：只有明确要求才实测）。已完成的静态验证：
  ① 拼接结果与拆分前原始文件逐行一致；② `node --check` 语法通过；
  ③ 发布前自检（事件回调裸标识符全部已声明）通过；
  ④ 桩环境下整份模块可加载执行，`init` / `bindEvents` 均为函数；
  ⑤ **等价性对照：拆分前后 `addEventListener` 均为 88 处、匿名函数均为 95 个**（完全一致）；
  ⑥ `bindEvents` 与 7 个子函数在桩环境下逐个执行无异常
  ⑦ 右键菜单定位：新建的 `clampMenuIntoViewport` 单测覆盖 9 种位置组合
  （底部 / 底部偏上 / 正中 / 右侧贴边 / 右下角 / 左上角 / 菜单高于视口 / 窄窗口），
  断言菜单完整落在视口内；并验证 CSS 的 `max-height` 与 JS 用受限高度计算位置能正确配合
  ⑧ 右键菜单内容：按 5 种场景（Markdown 正文块 / 围栏代码块 / 表格 / **非 Markdown 文件** / 空白处）
  断言菜单项组合共 18 项，重点确认「非 Markdown 文件」有「复制 + 编辑」且无「更改类型 / 删除」
  ⑨ 默认目录：在桩环境下真实执行 `openDefaultDirectoryManually` / `restoreDefaultDirectory`，
  覆盖「无句柄有快照 / 句柄已授权 / 授权抛异常 / 授权被拒 / 授权成功但目录为空 / 从未设置过」
  共 16 项断言，重点确认**句柄不可用时都能回退到缓存快照**
  ⑩ **作用域检查**（`tools/scope_check.js`，已集成进 `--checkall`）：
  扫描「嵌套在某子函数内、却被其它顶层函数调用」的辅助函数 ——
  这类问题语法合法、`node --check` 查不出来，只在运行时点到按钮才抛 ReferenceError。
  检查器本身经过反向验证（故意埋回缺陷能报错）
  ⑪ **真实加载 `js/app.js` 并触发按钮点击**：在桩 DOM 环境下加载完整脚本，
  依次点击「📂 打开默认目录」「📌 设定默认目录」「导出 ▾」，
  断言全程无异常抛出（直接复现用户报的错误场景）
  ⑫ 重载当前目录：覆盖三种模式（有句柄重读磁盘 / 缓存模式明确提示 / 未打开目录），
  以及 `applyDirectoryReload` 的三种结果（文档仍在→保留滚动位置、文档已删→回欢迎页并点名、
  重载前未打开文档→只刷新列表），并验证按钮「转圈 + 禁用 → 完成后恢复」的完整生命周期
- **升级后请按 `Ctrl + F5` 强制刷新**：否则可能仍加载旧的 `app.js` 缓存

---

## [v1.0.72] - 2026-09-16
### 新增
- **右键菜单新增「🗑 删除」**（红色危险项，单独用分隔线隔开、放在菜单最下方）
### 新增
- **右键删除块**：正文右键菜单新增「🗑️ 删除」（红色危险项，单独用分隔线隔开，放在菜单最下方）
  - 删除范围是**该块在源码里的完整行**；删嵌套列表的父项会**连同子项一起删除**
  - 空白处右键不提供删除（没有块可删）；整份代码文件也不提供（会清空整个文件）
### 修复
- **修复「编辑时清空一行导致列表断裂」**（用户报告）：把某一行内容删光后，上下列表不再连续
  - 根因：`finish()` 里 `newValue.split('\n')` 对空串会得到 `['']`，**仍占一行**，
    于是「内容删光」写回的是**空行**而不是删行；
    而渲染器 `builtinParseList` 只把「后面那行缩进更深」的空行当作列表内部，
    **同级列表项之间的空行会终止列表**：`- a` / 空行 / `- c` 会渲染成 **2 个 `<ul>`**
  - 修复：清空一行时**整行一起删除**，不再留下阻断列表的空行
  - **引用块例外**：它的 `>` 前缀在编辑框里是隐藏的，空行靠前缀维持引用结构，
    整块删掉会连引用一起没了，仍按原逻辑写回前缀行
### 优化
- **删除时连带处理「列表项之间的空行」**（两个入口共用判据 `deleteSourceLines`）：
  只要空行两侧都仍是列表项，就跟着一起删，保证删完上下列表仍是同一个列表
- **绝不吃「段落之间的空行」**（实测反例）：`AAA` / 空行 / `BBB` 去掉空行会变成 `AAA\nBBB`
  ——**两段粘成同一段**（出现 `<br>`），所以只在「空行另一侧仍是列表项」时才吃
- 删除后自动滚动到删除位置，保持视野不丢；toast 会说明是否连带了空行
### 说明
- 右键删除**不弹二次确认**：依靠现有撤销栈（上限 20）完整还原，与「缩进 / 插入」的直接执行风格一致
- **本次不改渲染器**：`builtinParseList` 的空行规则是标准 Markdown 行为，改它会影响所有文档，
  只在**写入侧**保证不产生破坏列表的空行
- **未改动**：代码块编辑框与引用块的清空语义（仅普通文本块 / 列表项 / 标题的清空行行为变更）
- 验证（脱浏览器 Node 实测，本轮 65 项全通过）：静态自检两条逐项通过（扫描 750 个已声明标识符）、
  列表连续性与「绝不粘连」两组对立不变量（均用真实 `builtinMarkdown` 渲染后数 `<ul>` / `<br>` 验证）、
  编辑清空行分支与引用块例外、右键 `deleteBlock` 端到端（含删到为空）、菜单结构与置灰口径
- 未做浏览器实测（按既定约定，仅在明确要求时进行）：右键菜单点击与编辑框清空属浏览器交互，本次仅做代码与结构层验证

## [v1.0.71] - 2026-09-16
### 新增
- **图片预览改为“当前页面内放大查看”**：单击正文里的图片不再新开浏览器标签页，
  而是弹出全屏遮罩层（`#image-lightbox`）居中放大显示
  - 三种关闭方式：**点遮罩空白处 / 按 `Esc` / 点右上角 `✕`**；点图片本身不会关闭
  - 超宽 / 超长图按视口等比约束（`max-width/max-height: 100%`），不会被裁掉；放大期间 `body` 加 `lightbox-open` 锁背景滚动，避免滚轮穿透到正文
  - 关闭时会 `removeAttribute('src')` 断开引用，不让大图继续挂在 DOM 上
  - `src` 直接复用 `renderMarkdown` 已经过 `resolveImageSrc` 解析的结果，
    相对路径 / `blob:` / `data:` / `http(s):` 图片行为一致
### 优化
- **`file://` 模式下图片终于能看了**：之前直接双击 `index.html` 打开时，点图会提示
  「`file://` 模式下无法在新标签页打开图片（浏览器安全限制）」——
  因为浏览器**只禁止「顶层导航」到本地文件**，不禁止页面内 `<img>` 加载本地图片。
  改成页面内弹层后，`file://` 下点图也能正常放大预览
- **顺手删掉一套临时 blob URL 管理**：原来 `data:` 图片要先 `fetch` 转 `blob` 才能在顶层打开，
  还要用 `setTimeout` 延时 `revokeObjectURL` 回收；改成弹层后 `data:` 可直接作为 `<img src>`，这段逻辑整体删除
- **`Esc` 只关最上面那一层**：`Esc` 处理里「真实 PDF 预览弹层」优先并 `return`，
  两层同时打开时不会一下全部关掉
### 说明
- **范围边界（有意为之）**：本次只做「点击放大 + 关闭」，**不做**缩放（滚轮 / 按钮）、
  **不做**上一张 / 下一张切换、**不显示** alt 标题，也**不保留**「在新标签页打开原图」入口
- **被 `<a>` 包裹的图片仍优先跟随链接**（保持现状，与 GFM / GitHub 一致）
- **为什么必须幂等**：`✕` 的 click 会冒泡到遮罩，`Esc` / 点遮罩 / 点 `✕` 可能重复触发同一个关闭函数，
  `closeImageLightbox` 开头判 `box.hidden` 直接返回保证幂等
- **为什么点遮罩要判 `event.target === lightbox`**：不判的话点图片本身也会关掉，无法细看
- **上一版教训已内化为发布前自检**：本次新增 `openImageLightbox` / `closeImageLightbox` 两个函数及其绑定，
  已按 v1.0.70 新增的两条静态自检逐条校验（事件回调裸标识符已声明 / 裸调用标识符已声明），
  避免再出现 v1.0.69 那种「未定义标识符中断后续所有绑定」的事故
- 验证（脱浏览器 Node 实测，本轮共 46 项全通过）：静态自检两条全项通过（扫描 736 个已声明标识符）、
  `#image-lightbox` / `#image-lightbox-img` / `#image-lightbox-close` 结构与初始 `hidden`、CSS 七项选择器与大括号配平，
  行为模拟（打开 / 点遮罩关 / 点 `✕` 关 / 幂等重复关 / 点图不关 / 空 `src` 不弹层），
  以及图片渲染管线与 bash 高亮的回归共 9 项
- 未做浏览器实测（按既定约定，仅在明确要求时进行）：遮罩层的真实鼠标交互与视觉呈现属浏览器行为，本次仅做代码与结构层验证

## [v1.0.70] - 2026-09-17
### 修复
- **修复 v1.0.69 的严重回归：侧边栏文件/文件夹点不开、导出按钮点不了**（v1.0.69 请勿使用）
  - 根因：v1.0.69 里 `bindEvents()` 引用了**从未定义**的 `openPdfPreviewModal`。
    把未定义标识符当回调传给 `addEventListener` 会在**绑定阶段**抛 `ReferenceError`，
    于是该行之后的所有绑定全部中断：侧边栏文件点击 / 文件夹展开（L5659）、侧边栏右键菜单（L5745）、
    导出菜单（L6309）、导出 PDF（L6349）——正是用户看到的三个症状；
    「打开文件 / 打开文件夹」两个按钮的绑定在该行之前，本身未受影响
  - 补上 `openPdfPreviewModal()`（打开弹层并立即生成一次预览）
  - 教训：`node --check` 只查语法，**查不出未定义标识符**。已补两条静态自检并纳入发布前检查：
    ① 所有 `addEventListener` / `setTimeout` / `setInterval` 的**裸标识符回调必须已声明**；
    ② 所有**裸调用**的标识符必须已声明（排除字符串/注释/CSS 内的误报）
### 说明
- 本次改动已在真实浏览器（Chrome + serve.py）复核：控制台**无任何未捕获错误**，
  导出菜单可正常展开、侧边栏文件夹可展开、PDF 面板 11 项版式与字体下拉正常渲染、
  实时样式预览 iframe 正常渲染示例文档
- 已发布的 v1.0.69 备份包含坏代码，仅作历史保留；请以 v1.0.70 为准

## [v1.0.69] - 2026-09-17
### 新增
- **导出 PDF 有了独立的版式配置，与阅读器字号彻底分开**：此前 `exportCurrentPdf()` 直接复用
  `state.settings.textSize / codeSize / inlineCodeSize`，改 PDF 会牵动阅读器、反之亦然
  - 新增 `state.pdfLayout`（`PDF_LAYOUT_DEFS` / `PDF_LAYOUT_DEFAULTS`），11 项：正文字号、
    代码块字号、行内代码字号、正文行高、代码行高、标题缩放比例、纸张（A4/Letter/A5）、
    页边距上下 / 左右（mm）、正文字体、代码字体
  - 默认值刻意等于历史硬编码值（16 / 13.5 / 12 / 1.6 / 1.45 / A4 / 20mm·18mm / 缩放 1），
    所以**什么都不改时导出的关键声明与以前完全一致**（已有单元测试逐条断言）
  - 存储：新 key `markdown-viewer-pdf-layout`；配色那份旧 key 与旧结构原样保留，**老数据零迁移**
- **两套 PDF 预览**：
  - 抽屉内**即时样式预览**：随改随见、离线可用，按真实 px 满宽渲染；改字号/配色只重建 CSS 包装，
    不重跑图片内联（正文 HTML 有缓存，正文重渲染时自动作废）
  - **真实 PDF 预览**：调 `serve.py` + prince 生成真 PDF，用 iframe 内嵌，含**真实分页与页边距**；
    可「重新生成」，关闭或替换时回收 blob URL
  - 两者与导出**共用同一份 `buildPdfCss()` / `buildPdfDocumentHtml()`**，从结构上杜绝预览与导出走偏
- 字体族提供预设下拉（正文：系统默认 / 微软雅黑 / 宋体；代码：monospace / Consolas / Cascadia Mono）
### 变更
- 「导出/导入 PDF 配色」「恢复 PDF 默认色」改为 PDF **主题**（配色 + 版式），导出文件名
  `markdown-pdf-colors.json` → `markdown-pdf-theme.json`；**旧文件仍可导入**，且只覆盖颜色、不动版式
- 主主题导入若带 `pdfLayout` 也会一并恢复
### 说明
- 安全性：字体族只允许白名单 key，数值一律经 `normalizePdfLayout()` 夹取——这些值会拼进导出 HTML 的
  `<style>`，允许任意字符串就等于留下一个 `</style>` 逃逸口（注入）。已加测试：注入串被拒且不会进入 CSS
- 即时预览的 iframe 带 `sandbox="allow-same-origin"`（同源可用图片，但禁止执行脚本）；
  真实 PDF 预览的 iframe **不加** sandbox，否则 Chrome 内置 PDF 查看器会被禁掉
- 抽屉内容区仅约 384px，即时预览不做纸张/分页模拟（缩放会让字号失去参考意义），
  页边距与真实分页由真实 PDF 预览负责，面板里有文字说明
- **`exportCurrentHtml()`（导出 HTML）仍使用阅读器字号，未改动**——它是另一个产物，属有意为之
- 新增版式/预览相关函数已在 `AGENTS.md` §2.1 登记，硬约束写入 §5.1

## [v1.0.68] - 2026-09-17
### 修复
- 修复右键「插入」相对**代码块**时插进代码块内部的问题：此前插入点取「落点所在行 + 1」，
  而右键落在代码块上时落点行本身就是代码内容行，于是插入的内容直接变成**代码的一部分**
  （插入文本块会静默改坏代码）；若插入的是**围栏代码块**，新围栏的开启行会被外层当成代码内容，
  外层的结束围栏转而开启一个新块并一路吞到文末 —— 也就是「代码块被截断」
  - 实测复现：`# 标题 / \`\`\`bash / echo old / \`\`\` / 结尾`，在代码内容行上「下方插入代码块」，
    旧行为解析成 `bash 内容="echo old\n\`\`\`json\n{}"` + 一个未闭合块 `"\n结尾"`
  - 新增 `fenceBlockAtLine()`：落点若落在围栏代码块范围内（含起止围栏行本身），`computeMenuInsertCtx`
    改为**吸附到该代码块的上下边界**（上方 = 开围栏行，下方 = 结束围栏的后一行）
  - 围栏配对**从文件头顺序扫描**（开围栏 → 其后第一个「裸围栏」为结束围栏，与渲染器一致）；
    反向找「最近的围栏行」会把结束围栏之后的正文误判成在代码块内。覆盖顶层 / 列表内 / 引用块内三类嵌套
  - 吸附后不再把鼠标落点的 `rect` 传给预览线，改按块边界画，避免预览线与实际插入点不一致
  - 修复后同一场景解析为 `bash "echo old"` + `json "{}"` 两个完好闭合的代码块，原代码内容零改动
### 说明
- 空白处右键的插入路径本来就按块边界定位（`resolveBlankInsertContext` → `makeInsertContext`），不受此问题影响，未改动
- 判据与踩坑说明已写入 `AGENTS.md` §6.5

## [v1.0.67] - 2026-09-16
### 优化
- **「缩进一级」不可用时的提示改成可操作的建议**：置灰时的 `title` 从「插入点上方不是列表项，缩进不会变成子级」
  改为「插入点上方不是列表项，缩进不会产生子级；**请改用列表项下方的「下方插入」**」——
  只说「不可用」用户仍不知道下一步该怎么办，直接给出可行做法，与 §6.4「宁可显示并解释，也不要让功能消失」同一原则
### 说明
- 仅改提示文案，逻辑与 v1.0.66 一致；未做浏览器实测（`title` 悬停属浏览器行为，仅做代码审查）

## [v1.0.66] - 2026-09-16
### 修复
- **修复「右键看不到缩进功能」**：上一版把「缩进」二级菜单的显示条件写成了「两个方向至少有一个可用」，
  结果在**最常用的场景**下菜单里根本没有缩进入口——在正文下面插入 `- 文本` 后会形成一个**新的单行列表**，
  它既没有上一项可挂靠（右移无意义）、又没有前导空格（左移无意义），于是整个入口被判为「不显示」
  - 现在只要这个块**本身可以缩进**就渲染「⇥ 缩进」（仍然排除标题与整份代码文件），
    方向能不能用只体现在按钮置灰上；置灰项带 `title` 写明原因（「上方不是列表项，缩进后不会变成子级」/「已经在最左：这一行前面没有空格可减」），悬停即可看懂，不会再出现「找不到功能」
  - 教训已写进 `AGENTS.md` §6.4：**宁可显示一个带置灰项的入口，也不要让功能消失**
### 新增
- **插入时即可决定是否缩进**：插入文本块 / 代码块的编辑框下方新增「⇧ 缩进一级（成为上一项的子内容）」勾选项，
  勾上就相当于插入后立即右移一级，省去「先插入、再右键缩进」两步
  - 判据是「插入点上方那一行是否属于某个列表项」（新增 `listItemContainingLine`，靠 `li` 的
    `data-source-line` ~ `data-source-end` 范围判断）：是列表项才可勾选，否则置灰并写明原因
  - 为什么必须这样判：**缩进的本质是被列表项的嵌套收集逻辑吸收**，上方是普通段落时缩进是惰性的
    （`正文\n  新项` 与 `正文\n新项` 渲染完全一样），上方是围栏代码块时 2 个空格会落进**代码内容**里（等于改坏源码）
  - 由此补上了右键菜单做不到的一件事：**单行列表的新项也能一次性缩进成子级**（右键菜单此时右移是灰的）
  - 空行不参与缩进（避免留下行尾空白）；补空行的判断仍按未缩进的内容算，两者互不干扰
  - 确认后提示语带上「（已缩进一级）」，一眼能看出这次插入是否缩进了
### 说明
- **修复的是显示条件，不是事件绑定**：调试脚本用真实渲染器 + 迷你 DOM 复现了 11 种右键目标，
  确认「列表第 2/3 项、列表后的段落、列表后的引用块」原本就能出现，「列表第 1 项、单行列表、段落后插入的列表项、正文段落、代码块」原本不出现，与用户看到的现象一致
- 验证（脱浏览器 Node 实测，本轮共 81 项全通过）：菜单在「两个方向都不可用」时仍渲染且置灰项带 title、
  `indentMode='none'` 仍不渲染、可用方向不置灰；`listItemContainingLine` 的 9 种行位置判定；
  勾选「缩进一级」后**真实渲染**成上一项子级（列表项 / 文本 / 代码块 / 引用块四种）、代码内容未被加空格、
  多行内容里的空行不加缩进；以及上一版功能（补空行判据、缩进构造、真实渲染、菜单顺序）38 项回归全通过
- 未做浏览器实测（按既定约定，仅在明确要求时进行）：菜单与编辑框的 DOM 事件绑定属浏览器行为，本次仅做代码审查，未经浏览器验证

## [v1.0.65] - 2026-09-16
### 新增
- **正文右键「缩进」二级菜单**：新增「⇥ 缩进 ▸」，内含「⬅️ 左移」「➡️ 右移」，每次移动**一个层级 = 2 个空格**
  - 配合插入功能使用：先插入 `- 文本` / 代码块 / `> 引用块`（默认与前文平级），右键它选「右移」即成为上一项的子内容
  - **按整棵子树移动**：列表项连同它下面的子项、续行一起平移。只缩进标记那一行会让子项掉出来变成同级（已实测确认）
  - 可缩进的块：列表项（含任务列表）、段落、代码块围栏、引用块、表格
  - **标题不提供缩进**：标题正则 `^(#{1,6})` 锚定行首，加缩进会把 `<h1>` 静默降级成 `<p>  # 标题</p>`；整份代码文件（`.py` / `.js`…）也不提供，缩进会改坏源码本身的缩进
  - **不可用的方向置灰**：置顶列表首项没有可挂靠的上一项，「右移」置灰；已在最左时「左移」置灰——这两处缩进后源码变了、渲染却毫无变化，置灰避免「点了没反应」
  - 引用块里的列表把空格加在 `> ` 之后（`> - b` → `>   - b` 才会嵌套），引用块自身则加在 `>` 之前（`> quote` → `  > quote`）；按「祖先引用块层数」精确区分，两种情况都能正确升降级
### 优化
- **插入不再无脑补空行**：补空行的判据从「插在块边界就补」改为「**插入内容会与相邻行粘成同一个 `<p>` 才补**」
  - 修复：在列表中间插入 `- 新项` 时，原来前后各补一个空行，会把一个列表拆成**三个独立 `<ul>`**，新项既接不上原列表也没法再缩进成子级；现在两侧都不补，新项直接接进原列表
  - 插入代码块（围栏）、`> 引用块` 同理不再补空行——它们本来自成一块，紧贴邻行也不会粘连
  - 插入**纯文本**且紧贴段落时仍补空行，否则会被并进上一段（渲染成 `<p>上一行<br>新内容</p>`）；插在段落**内部**一律不补（否则把该段拆成三段，此行为不变）
- **两个二级菜单可共存**：正文菜单的二级菜单绑定从「只绑第一个」改为遍历全部，「缩进」与「插入」同一时刻只展开一个，右侧空间不足时各自都能向左翻转
- 菜单项新增禁用态样式：置灰项不再响应 hover 高亮，视觉上就能看出不可点
### 说明
- **给 `<li>` 补 `data-source-end`**：`builtinParseList` 现在把列表项整棵子树的末行写进 `data-source-end`（循环退出时 `i` 已是下一项首行，故取 `i - 1`）。原先仅凭 `data-source-line` 推不出末行，`computeBlockEndLine` 的通用分支遇到嵌套子列表会提前收尾（`- a / - a1 / - a11` 会算成只占 1 行），缩进按子树平移就会少算。全项目只有 `getBlockRange` 读该属性，`startEditTextElement` 对 `LI` 是硬编码单行、不受影响
- **判定「上一级能否接住」时跳过插入编辑框**：`.insert-wrapper` 会被临时插进 `#markdown-body` 顶在锚点块旁边，直接看 `previousElementSibling` 会把「前面是列表」误判成「前面不是列表」，导致右移被错误置灰（`previousBlockSibling` 负责跳过）
- **层级宽度说明**：层级固定按 2 个空格一步。文档若用 4 空格缩进，左移需要点两次才真的升一级（与常见编辑器 outdent 行为一致）
- 验证（脱浏览器 Node 实测，共 195 项全通过）：从 `js/app.js` 缩进锚定提取真实函数运行，含 `computeInsertPadding` 新语义表、插入后**真实渲染**的块结构（列表仍为 1 个 `<ul>`、纯文本不与上段合并）、`buildIndentedLines` 左移右移幂等性与空行/CRLF 处理、引用块 0/1/2 层的空格落点、各种块右移后**真实渲染**成上一项子级、`computeIndentAvailability` 假 DOM 的 12 种可用性组合、菜单 HTML 结构与置灰/顺序、以及全语言高亮规则「捕获组数 = 规则条数」的硬校验
- 未做浏览器实测（按既定约定，仅在明确要求时进行）：二级菜单的 DOM 事件绑定与鼠标交互属浏览器行为，本次仅做代码审查，未经浏览器验证

## [v1.0.64] - 2026-09-14
### 修复
- **修复 XML 标签左右尖括号不同色**：上一版把 `<Name` 整体按 `tag` 上色、却把收尾的 `>` 按 `symbol` 上色，结果同一个标签「`<` 是绿的、`>` 是蓝的」（默认主题 `tag=#116329`、`symbol=#0550ae`），看起来一个标签被拆成两截
  - 现在尖括号统一 `tag` 色：`<` / `</` / `>` / `/>` 四者同色，左右对称
  - 标签名改用 `name` 色（`hljs-name`，各主题本就定义了该颜色，此前没有任何规则用到它），比尖括号更醒目；含命名空间前缀与连字符（`<xsl:template`、`<my-tag`）
  - 顺带把「开头的 `<`」收紧为 `<\/?(?=[A-Za-z_])`：只给真的开了标签的 `<` 上色，正文里孤立的 `<`（严格 XML 里本该写成 `&lt;`）不再被误染
### 说明
- 改用 `name` 类前已确认**所有主题都定义了该颜色**：内置 7 个主题经 `completeTheme` 合并 `BASE_COLORS` 后有合法 `name` 值，`themes/` 下 5 个主题文件也都显式写了 `name`（PDF 配色用 `pdfColors` 容器，同样含 `name`）。否则 `themeCss` 会输出 `--md-name: undefined`，颜色声明失效、标签名会退回继承色
- 验证（脱浏览器）：20 项全通过，含分组对齐不变量、用示例 XML 逐行核对真实渲染结果（12 个标签名均为 `name`、24 处尖括号均为 `tag`、无 `symbol` 残留、文本不上色）、左右尖括号对称、注释/CDATA/声明优先级未被破坏、往返无损

## [v1.0.63] - 2026-09-14
### 新增
- **XML 代码块高亮**（`js/xml.js`）：` ```xml ` 代码块现可分色显示
  - 着色范围：注释 `<!-- -->`、`<?xml ?>` 声明与 `<? ?>` 处理指令、`<!DOCTYPE>` / `<!ENTITY>` 等声明、`<![CDATA[]]>`、标签名（含 `</` 闭合、命名空间前缀 `xsl:`、连字符 `my-tag`）、属性名、属性值（单双引号）、实体引用（`&amp;` / `&#38;` / `&#x26;`）、`>` 与自闭合 `/>`
- **XML 家族围栏名共用同一套规则**：`xml` / `xhtml` / `xsl` / `xslt` / `xsd` / `svg` / `plist` / `rss` / `atom` / `csproj` / `xaml` / `wsdl` / `dtd`。刻意**不**收录 `html`——HTML 语法更松（属性可无引号、有自闭合空元素），套 XML 规则会串色
- **可直接打开 `.xml` / `.xsl` / `.xslt` / `.xsd` 文件**：加入 `EXT_LANG_MAP` 后这类文件会出现在文档列表里，按 XML 规则高亮显示（仍走代码文件渲染路径，不做 Markdown 解析）
- **XML 自动识别**：未标注语言的围栏若以 `<?xml` 声明开头、或整段就是成套标签结构，会自动按 XML 高亮
- 新增语言候选：`CODE_LANG_SUGGESTIONS` 加入 `xml`，插入代码块时语言输入框会给出候选
### 修复
- **修复 `add_language.py` 生成的 fallback 语法错误**：新语言在 `sql: [],` 之后插入时没有带尾逗号，会写出
  ```js
      sql: [],
      xml: []
      dockerfile: []      // ← 上一行缺逗号，JS 直接语法报错
  ```
  现在统一插入带逗号的行（对象字面量允许尾逗号，故对「插入到最后一项」的情形同样合法），两种插入路径都已用脚本实测生成的 JS 能通过 `node --check`
### 优化
- **`.svg` 保持按图片处理**，未加入 `EXT_LANG_MAP`：`isSupportedFile()` 判断先于 `isImageFile()`，若把 `.svg` 登记为代码文件，Markdown 里引用的 SVG 图片会被当代码打开、图片不再显示（已加测试锁住该行为）
- `AGENTS.md` §4.1 补充写高亮规则的**三条硬约束**：不许有捕获组、规则顺序即优先级（如 XML 注释必须排在标签规则之前，否则开头的 `<` 会先被标签规则吃掉）、不要写能匹配空串的规则
### 说明
- 只用已有主题类名（`comment` / `string` / `meta` / `tag` / `attribute` / `literal` / `symbol`），**没有新增颜色项**，因此无需改 `COLOR_DEFS` / `BASE_COLORS` / `themeCss`，所有主题下均直接生效
- 规则里特意处理了两个易误染的场景：正文英文撇号（`<msg>don't</msg>`）不会被凑成一对引号把中间大段正文染成字符串；属性值要求前置 `=`，正文普通单词不会被整片染成属性色
- 验证（脱浏览器，从源码抽取真实 `highlightWithRules` + 真实规则文件）：30 项全通过，含**分组对齐不变量**（组合正则捕获组数 === 规则条数）、各类记号着色、防误染、往返无损（去标签还原后与原文逐字一致）、无灾难性回溯、3000 行 XML 49ms；另有集成用例 20 项覆盖扩展名识别、图片不误伤、语言分派、自动识别

## [v1.0.62] - 2026-09-14
### 新增
- **右键「插入」支持按「行」定位**：以前只能在某个块的**上方 / 下方**插入，导致插在段落中间时必须靠空行把段落切成独立块；现在右键落在正文的哪一行，插入点就是那一行
  - 「上方插入」= 该行之上，「下方插入」= 该行之下；多行段落内部也能精确插入（例：3 行段落里在第 2 行下方插入）
  - 位置预览线画在**那一行**的上下沿，而不是整块的边界；长行折行时覆盖整行，不会画在折行中间
  - 定位链：`caretRangeFromPoint`（Firefox 回退 `caretPositionFromPoint`）→ 向上找最近的 `data-source-line` 宿主 → 段落按「光标前的 `<br>` 数」得行偏移。取到的是**最内层**宿主，所以引用块内的段落、列表项、表格单元格都能精确到自身那一行
  - 标题 / 列表项 / 表格单元格本身即单行宿主，偏移为 0；围栏代码块内部按代码行计算偏移
- **引用块（`>` 块）编辑时隐藏 `>` 前缀**：右键编辑引用块，编辑框里只显示引用内容（与代码块编辑框隐藏 \`\`\` 同理），保存时再把前缀**原样加回**，源文件不会被写坏
  - **缩进保留在内容里**：前缀只吃一个可选空格，`>   缩进文本` 剥出 `  缩进文本`，加回后逐字节还原，缩进不会被吞
  - 嵌套引用 `> > inner` 只剥一层，内层 `>` 作为内容保留（与渲染器只剥一层再递归解析的行为一致）
  - 空行只写 `>` 本身（去掉行尾空白），避免空行截断引用块使其后的行掉出引用块
### 优化
- **正文单行编辑的编辑框高度跟随内容**：单行内容就是一行高，输入换行即增高、删回即缩回（原来 `.inline-editor` 有 `min-height:80px` 下限，单行段落也会撑成一大块）
- **删掉编辑框右侧滚动条**：`.inline-editor` / `.code-editor` 高度已由 JS 按 `scrollHeight` 精确控制，出现滚动条会吃掉一行高度，故统一 `overflow:hidden`
- **去掉编辑框右下角的手动拖拽把手**（`resize:none`）：代码块编辑框每次输入都会按内容重设高度，用户拖出来的高度下一次输入就被覆盖，是个死控件
- 插入时的空行规则抽成纯函数 `computeInsertPadding(insideBlock, at, lines)`
### 修复
- 修复「插在段落内部会把该段拆成三段」：插入点在块**内部**时不再自动补前后空行（补空行是 Markdown 分隔块所必需，但插在段落中间会把一段切成三段、每段都被独立渲染）。想让插入内容独立成块时，在编辑框里自己留一个空行即可
- 修复段落内插入的行被并进相邻段落：行偏移越界时**夹到该块自身的行范围**（`clampLineOffset`）。段落里的 `<br>` 既可能是源码换行、也可能来自允许的内联标签 `<br>`，计数因此可能偏大；夹取后退化成贴块边界（旧行为），绝不会把内容插进相邻块
### 说明
- `insideBlock=false` 时的新空行公式与改动前**逐点等价**（已用测试对全文每个 `at` 逐一比对），因此按块边界插入的旧行为完全不变
- 无法解析落点（浏览器不支持 caret 定位、落点不在 `#markdown-body` 内等）时返回 `null`，插入随即**回退到按块边界**的旧逻辑，不会插错位置
- 段落中间无法在「可视行之间」插入一个块级编辑框（DOM 上插不进去），因此编辑框仍挂在锚点块的前 / 后，精确落点由**悬停预览线**表达
- 「多级标题偶发卡顿且只显示最大标题」本轮未复现：用真实渲染函数跑用户给的例子，`## 附录` 与 `### Java 和 Go 语言生成的文件` 两个标题都正常渲染；1000 个标题渲染 4.0 ms、输出 1002 个不丢；3602 行文档 11 ms。故判断不在渲染管线内，待复现后单独跟进
- 「一键环境安装脚本」本轮未做（当前环境可用，用户确认暂不需要）

## [v1.0.61] - 2026-09-14
### 优化
- 正文右键菜单改版：**右键正文块的四个插入项收进「插入」二级菜单**，菜单不再被四项插入刷满
  - 新顺序：`📋 复制` / `🏷️ 更改类型`（仅围栏代码块）/ `✏️ 编辑` → 分隔线 → `➕ 插入 ▸`，即**「插入」固定在「编辑」下方**
  - 「插入」子菜单含四个原选项：上方插入文本块 / 下方插入文本块 / 上方插入代码块 / 下方插入代码块，行为与位置计算完全不变
  - 展开方式：**鼠标移到「插入」上即展开**（`▸` 旋转为 `▾`），也可以点击展开；`aria-haspopup` / `aria-expanded` 同步更新
  - 子菜单默认在主菜单**右侧**展开；右侧空间不足自动**翻到左侧**，下方空间不足自动**向上对齐**，避免被窗口裁掉
- **右键空白处仍保持平铺**（不套二级菜单）：那里只有两个插入项、没有「复制 / 编辑」可挂，套上二级菜单只是白白多一次点击
### 修复
- 修复二级菜单的**指针穿越间隙导致点不中**的问题：触发项与子菜单之间留了 2px 间距，指针从触发项移向子菜单时会经过这段「既不在 wrap 内、也不在子菜单内」的空隙，立刻上报 `mouseleave` 会把子菜单关掉、鼠标根本追不上
  - 改为**延迟 260ms 收起**，并在重新进入 wrap（含子菜单）时取消；「划过→点击」也不会再把刚展开的子菜单 toggle 关掉（点击只负责展开，收起交给指针移开与 Esc，与系统右键菜单一致）
  - 菜单整体隐藏时清掉这个定时器，避免它访问已脱离文档的节点
### 说明
- 子菜单复用 `.context-menu` 的配色 / 圆角 / 阴影，但**必须覆盖它的 `position:fixed`** 为 `absolute`：`fixed` 不受父级定位影响，不覆盖会相对视口定位、跑到离菜单很远的地方
- 翻转逻辑**两个分支都显式写全** `left/right`、`top/bottom`：只写「翻转后」的值会残留上一次的内联样式，窗口缩放后再打开就会错位
- 菜单结构生成抽成纯函数 `buildContentCtxMenuHtml(opts)`（放在 `=== CTX_MENU_BEGIN/END ===` 标记间），脱离浏览器即可验证结构；`opts.insertMode` 取 `block`（块级四项 → 二级菜单）/ `blank`（空白处平铺）/ `none`（代码文件不提供插入）
- 点击菜单里非「插入」区域会收起已展开的子菜单，避免主菜单还开着、子菜单却悬在半空；子菜单在 wrap 内，因此外层「点击菜单外部才关闭」的判定不受影响
- 插入位置解析、悬停预览线、写回磁盘、撤销等既有行为**均未改动**；代码 / 配置文件仍不提供插入项

## [v1.0.60] - 2026-09-14
### 修复
- 修复**全文搜索搜不到标题**的问题：此前搜索只覆盖正文，标题行即使包含关键词也不会出现在结果里
  - 根因：逐行扫描时，标题行被识别出来压入「所属标题」栈后**立刻 `continue`**，标题自身永远走不到下面的关键词匹配那一行，因此标题在结构上就不可能成为命中项
  - 现在标题行会同时**参与命中判定**：既作为面包屑来源，也作为搜索结果的一行；只出现在标题里的关键词（例如 `### 安装步骤`）现在能正常搜到
  - 标题命中时其 `breadcrumbs` 仍按「含自身」的栈计算，这是正确的——跳转到该行后，这个标题就是它所在的章节
- 顺手修掉一处相邻缺陷：**引用块内围栏（`> ```bash`）里的 `#` 行被误判成标题**，污染面包屑。围栏跟踪原用 `startsWith('```')`，缩进围栏靠 `trim()` 恰好能兼容，但引用块内的围栏 trim 后仍以 `>` 开头、会被漏掉；改为复用已有的 `matchFenceLine()`（它专门处理缩进与引用前缀），与渲染器的围栏判定对齐
### 新增
- 标题命中在结果里**有明确标识**：整行左侧蓝色竖线 + 「标题 Hn」小标签 + 换成 🏷️ 图标（正文命中仍是 📑），因为同一关键词常常**标题和正文各命中一次**，只靠行号难以区分
- 结果总数下方**标出其中的标题命中数**（如 `8 条结果（含 2 条标题）`），让「标题也参与搜索」一眼可见
- 搜索范围下拉与输入框占位文案改为「全文（含标题）」/「搜索全文（含标题）...」，避免用户仍以为只能搜正文
### 优化
- 全文搜索的行扫描抽成**纯函数 `collectLineMatches(lines, keyword, limit)`**（放在 `=== SEARCH_SCAN_BEGIN/END ===` 标记之间）：只依赖入参、不碰文件系统和 DOM，可脱离浏览器直接测试；并新增 `limit` 提前退出，命中 1000 条上限时不再白扫剩余的行
- 纯函数对空关键词不做隐式拦截（`includes('')` 恒真会「每行都命中」），空查询仍由调用方 `performContentSearch` 在入口拦掉，保持函数行为直白可测
### 说明
- 行为保持不变的既有约定：结果按文件分组折叠、默认收起、展开状态存在 `state.searchExpandedFiles`、1000 条上限与 `N+ 条结果` 截断提示、点击空白标题行只折叠不跳转
- 点击标题命中会**跳转并定位到该标题本身**（标题同样带 `data-source-line`，`scrollToSourceLine` 取「不晚于目标行的最近块」正好命中它）
- 大小写不敏感、命中片段 `trim`、`<mark>` 高亮、面包屑 HTML 转义等原有行为均未改变

## [v1.0.59] - 2026-09-12
### 修复
- 修复 Bash 代码块里 **root 提示符 `[root@docker ~]# brctl show` 被误判为注释**、导致 `#` 之后半行整段变灰的问题
  - 根因：注释规则是 `/#[^\n]*/`，**任意位置**的 `#` 都起注释；而 shell 里 `#` 只有作为「词首」才开始注释，`~]#` 中的 `#` 是提示符的一部分，不该起注释
  - 改为 `/(?<!\S)#[^\n]*/`（零宽后顾，等价于「行首，或左侧只有空白」）：`# 注释`、`    # 缩进注释`、`#!/bin/bash`、`echo hi # 行尾注释` 仍是注释；`~]# cmd`、`x=1#y`、`http://a.com/x#frag` 不再被当成注释
  - 用零宽后顾而不是 `(?:^|\s)#` 或 `^\s*#`，是为了**不吞掉前导空白**：否则缩进的 `#` 会把前面几个空格一起染成注释色
- 同一规则同步到 `js/dockerfile.js`（该配置声明「保留 Bash 的注释…规则」，`RUN` 行内同样是 shell 语义），以及 `js/app.js` 里的 `BASH_RULES` 兜底副本（避免 `js/bash.js` 加载失败时旧行为复活）
### 说明
- `shell` / `sh` / `zsh` / `ksh` / `console` / `terminal` 共用 Bash 规则，本次一并生效
- **Python 未改动**：Python 里 `x=1#注释` 本身就是注释，规则写「任意位置」是对的
- **INI / CONF / Keepalived / YAML / nginx / apache 未改动**：这些配置格式中 `#` 在行内即可起注释，按各自语法保持原样
- 高亮引擎按「最左匹配」工作，字符串内的 `#`（`echo "a#b"`、`echo '#hashtag'`）仍先被字符串规则吃掉，不受影响
- 规则 pattern 内不得使用捕获组（会打乱引擎 `m[i+1]` 的规则归类），本次用到的零宽后顾不产生捕获组
- 顺手在 `AI_DEVELOPMENT.md` §7 记录：**默认不做浏览器实测，仅用户明确要求时才做**；且用浏览器工具前必须先启动 `bsk-up.bat` 守护进程，否则会卡死

## [v1.0.58] - 2026-09-12
### 新增
- 正文支持**右键插入文本块 / 代码块**（新增「方案一」交互）：
  - **右键正文块**（段落、标题、列表、表格、引用、Markdown 代码块）→ 菜单顶部给出「⬆️ 上方插入文本块 / ⬇️ 下方插入代码块」等四项，在**当前块的上方或下方**插入
  - **右键空白处**（正文留白、块与块之间的空隙、文末下方）→ 菜单给出「➕ 在此处插入文本块 / 在此处插入代码块」，按点击的纵坐标算出**当前位置**（落在某块上半 → 插到它前面，下半 → 插到它后面，低于所有块 → 追加到文末）
  - **悬停菜单项即预览插入位置**（只划过、不点击）：在目标位置画一条蓝色指示线并带「将在此处插入」标签，不修改源码、不改变滚动位置
  - 插入后走既有 `applySourceChange()`，因此**直接写回磁盘**、可用「↩︎ 撤销改动」撤销，与右键编辑行为完全一致
- 插入的编辑框**从一行起步、随内容动态增缩**：初始高度恰好一行，输入到第二行自动增高，删回一行自动缩回（高度由 `scrollHeight` 精确控制，`overflow:hidden` 避免滚动条吃掉一行）
- 代码块插入带**语言输入框**（`datalist` 提示候选语言），语言会记忆为下次插入的默认值；留空则为不带语言标记的围栏
### 修复
- 补齐渲染块的**块末行号** `data-source-end`：此前只有块首行 `data-source-line`，无法判断块在源码中的结束位置，插入定位会把「插入到列表 / 表格下方」算到该块中间
  - 覆盖 `<pre>`（含结束围栏行）、`<h1>`~`<h6>`、`<p>`、`<blockquote>`、`<table>`、`<ul>` / `<ol>`、`<hr>`
- 补齐 `<hr>` 的 `data-source-line`：分隔线此前没有任何行号属性，右键它无法定位插入点
### 说明
- 插入时会**按需补空行**：Markdown 靠空行分隔块，紧贴邻行插入会被并进相邻段落 / 列表，因此仅在新块与相邻非空行之间补一个空行，已有空行时不重复添加
- 插入的行**沿用原文件行尾**：CRLF 文件的插入行同样带 `\r`，不会写出混合行尾
- 代码 / 配置文件（`.py`、`.js`、`.json`、`.txt` 等）**不提供插入项**：这类文件整份按纯文本渲染，写入 Markdown 围栏会破坏源码；其右键菜单仍只有「复制 / 编辑」，空白处右键则保留浏览器原生菜单（不会拦掉却什么都不显示）
- 「上 / 下插入」以**顶层块**为基准（`#markdown-body` 的直接子元素）：右键列表项或表格单元格时，按整个列表 / 表格计算行号，避免只按该行算出「插到列表中间」
- 每次插入仅改动新块自身的行，不影响文档其余部分；同一时刻只允许一个插入编辑框，已有编辑框时会先确认它再提示重新选择位置（避免静默丢弃已输入内容）
- `Esc` 或「✕ 取消」放弃插入（源码不变），`Ctrl + Enter` 或「✓ 插入」确认；点击编辑框外部即确认

## [v1.0.57] - 2026-09-11
### 优化
- 全文搜索结果改为**按文件分组折叠**：原先每条命中都要重复显示一遍文件路径，命中一多侧边栏就被路径刷屏
  - 文件名作为组标题，**右侧小三角 `▸`（收起）/ `▾`（展开）**提示可以展开；标题行另显示所在目录前缀（用于区分不同目录下的同名文件）与该文件的命中条数
  - 默认全部收起，点击标题行展开 / 收起；点击具体命中行仍是跳转到该文件对应源码行，**标题行不触发跳转**
  - 组内命中行不再重复文件路径，只保留「📑 所属标题 + `L行号` + 关键词片段」，并用左侧缩进 + 竖线体现层级
  - 展开状态按文件路径存在 `state.searchExpandedFiles`：继续改关键词、跳转、打开文件都会整块重渲染结果，靠该状态恢复展开，**不会塌回去**；切换「搜索范围」时重置为全部收起
  - 分组 key 用完整 `path` 而非文件名，避免不同目录下的同名文件被并成一组
  - 渲染全部沿用主题变量（`--muted` / `--sidebar-hover` / `--sidebar-border` / `--app-fg`），深色与浅色主题自动适配
### 说明
- 命中 0 条时仍显示「未找到匹配内容」；侧边栏总数（`N 条结果` / 截断时 `N+ 条结果`）与 1000 条上限行为均不变
- 本次为纯前端视图改动：不写磁盘、不动 Markdown 渲染管线、不改对外接口

## [v1.0.56] - 2026-09-11
### 修复
- 修复右键「更改类型」有时提示「无法定位到代码块」的问题：**引用块内的代码块**（形如 `> ```bash`，列表 / 嵌套列表里还会带缩进，如 `  > ```bash`、`     > ```bash`）此前完全无法定位
  - 根因：渲染时写入的 `data-source-line` 是准确的，但定位逻辑只把「行首（允许空白）紧跟三个反引号」的行当作围栏行，而这类围栏行以 `>` 开头，于是被判定为「不是围栏行」
  - 新增统一围栏解析 `matchFenceLine()` / `isFenceClose()` / `stripFencePrefix()`：同时识别缩进与引用前缀（`>`、`> >`），并按原前缀还原代码块正文；`findCodeBlockForOldCode()`、`resolveSourceLine()` 的 PRE 分支、`resolveCodeFenceLine()` 均改用它
  - 「更改类型」改写围栏行时**原样保留缩进与引用前缀**（此前只会保留缩进），否则会把引用块内的围栏写出引用块、破坏文档结构；同时保留 Windows 文件的 CRLF 行尾
- 修复同一根因导致的**静默改错位置**（比报错更危险）：模糊兜底定位时 `code.includes('')` 恒为真，任意围栏行（含**结束围栏**）都会通过判定，于是「更改类型」会把别的代码块、甚至某段代码的结束围栏当成目标改写
  - 现在兜底结果必须通过「完整闭合 + 正文相符」校验（`fenceBlockMatches()`），空块一律显式判等；宁可提示无法定位，也不写到别处
  - 结束围栏的查找也限定在同属一个引用块内（`findFenceClose()`），不再跨出引用块误配对
- 右键「编辑」代码块同步受益：此前引用块内的代码块同样报「无法定位到代码块」；且保存时新内容会沿用原前缀写回（空行保留引用标记），否则空行会截断引用块、后续代码行会掉出引用块

## [v1.0.55] - 2026-09-10
### 修复
- 修复右键编辑时视图跳到文档最下方的问题：`textarea.focus()` 会让浏览器把「聚焦的编辑框 + 默认在末尾的光标」一起滚动进可视区，长文档中导致突然跳到底部
  - 新增 `focusEditorAtStart()`：`focus({ preventScroll: true })` + 光标移到开头 + 编辑框内部滚回顶部
  - 新增 `captureContentScroll()` / `restoreContentScroll()`：替换 DOM 前记录 `.content` 滚动位置，替换后恢复，保证编辑框高度变化不会带动视图
  - 覆盖全部 4 个编辑器：正文段落/标题/列表/引用、Markdown 围栏代码块、代码/配置文件、表格
- 「更改类型」弹窗输入框同步使用 `preventScroll` 聚焦（固定浮层不应滚动页面）

## [v1.0.54] - 2026-09-10
### 新增
- 支持打开代码 / 配置文件并按对应语法高亮显示（不做 Markdown 解析，源码原样呈现）：
  - `.txt` → 纯文本；`.py` → Python；`.sh` / `.bash` / `.zsh` / `.ksh` → Bash
  - `.js` → JavaScript；`.json` → JSON；`.yaml` / `.yml` → YAML
  - `.ini` → INI；`.conf` → CONF；`.sql` → SQL；`.promql` → PromQL
  - `Dockerfile` / `Containerfile`（无扩展名，按文件名识别）→ Dockerfile
- 新增 `EXT_LANG_MAP` / `FILENAME_LANG_MAP` 映射表与 `getFileLang()` / `isSupportedFile()`；打开文件选择器与拖拽提示同步扩展
- 代码文件支持右键编辑（编辑框即整份文件，保存后整文件写回）与撤销
### 变更（重要）
- **`.txt` 行为变更**：由「按 Markdown 渲染」改为「按 text 代码块显示纯文本」；`.txt` 中的 `#`、表格、`<img>`、`![]()` 等 Markdown 语法不再解析（`**强调**` 仍按 text 规则高亮）
- 代码文件**不支持**「选中文字上色」（避免向 `.py` / `.json` 注入 `<font color>` 破坏源码，会给出提示）
- 代码文件的右键菜单**不显示**「更改类型」（该操作会写入 ` ``` ` 围栏而破坏文件）
### 修复 / 说明
- 代码文件走独立渲染路径 `renderCodeContent()`，**不经 Markdown 管线**，因此代码中的 `<img>` / `<font>` / `<br>` 字面量不会被当作 HTML 吞掉或改写（此前若是直接复用 Markdown 渲染会损坏源码）
- 代码文件块带 `data-code-file="1"` 标记，用于和 Markdown 围栏代码块区分
- 全文搜索命中代码文件时，按行号比例近似滚动定位（`pre-wrap` 折行时为估算值，已记录为已知限制）
- `.md` / `.markdown` / `.mdown` / `.mkd` 渲染行为完全不变

## [v1.0.53] - 2026-09-10
### 优化
- `serve.py` 加载性能大幅提升（实测首屏 161.9ms → 13.8ms，二次加载 → 3.8ms；传输量 249.4KB → 72.5KB / 0KB）：
  - 改用 **HTTP/1.1 + keep-alive**（原为 Python 默认的 HTTP/1.0，每次响应后断开，19 个资源要建 19 次连接）
  - **gzip 压缩**文本资源（app.js 182.7KB → 44.0KB），按扩展名与 `Accept-Encoding` 判断并缓存压缩结果；二进制不压缩
  - **条件缓存（Last-Modified / 304）**：`Cache-Control` 由 `no-store` 改为 `no-cache`，刷新时未改动文件不再重传，同时改代码后刷新仍能拿到新版
  - 单线程 `TCPServer` 改为**多线程**，导出 PDF 等慢请求不再阻塞资源加载
  - 全部基于 Python 标准库，**不引入任何第三方依赖**（无需 venv / pip）
### 说明
- 经评估**未采用 HTTP/2**：localhost 延迟≈0 时多路复用收益极小，且 HTTP/2 强制 TLS 会带来自签证书告警；上述 HTTP/1.1 优化已覆盖瓶颈且零依赖
- 正常关闭连接（`Connection: close`）与 `HEAD` 请求均正确处理；`favicon.ico` 返回 204 且不再带 `Content-Length`（避免 keep-alive 下客户端等待）

## [v1.0.52] - 2026-09-10
### 新增
- 新增 Dockerfile 代码块高亮（`js/dockerfile.js`，基于 Bash 规则扩展）：`FROM` / `RUN` / `LABEL` / `CMD` / `COPY` / `ENV` / `WORKDIR` / `EXPOSE` / `ARG` / `VOLUME` / `HEALTHCHECK` / `ONBUILD` / `STOPSIGNAL` / `SHELL` / `ENTRYPOINT` / `ADD` / `USER` / `MAINTAINER` 等指令高亮，大小写均可；多阶段构建的 `AS` 也识别
- 兼容 ` ```dockerfile ` / ` ```docker ` / ` ```Dockerfile ` / ` ```DockerFile ` / ` ```Containerfile ` 等写法；无语言围栏时也能按 `FROM` + Dockerfile 指令自动识别
- `RUN` / `CMD` 行内的 shell 命令、长短选项、`$变量`、注释、字符串继续沿用 Bash 规则高亮
### 修复
- 修复 `add_language.py` 向 `js/app.js` fallback 插入语言时，若 last 一项没有逗号会生成语法错误（缺少逗号）的问题，现自动补逗号

## [v1.0.51] - 2026-09-09
### 修复
- 代码围栏语言名支持带空格写法（如 ` ```Plain Text `、` ```plain text `），此前这类围栏不被识别为代码块、会当普通段落渲染；现兼容 `Plain Text` / `PlainText` / `text/plain` 等写法并统一按 text 高亮，语言别名（js/py/sh/yml 等）也一并归一化
- 修复「更改类型」读取带空格语言名时被截断的问题（` ```Plain Text ` 此前只显示 `Plain`）
- 修复高亮器在无匹配规则时可能因零长度匹配陷入死循环的隐患
### 优化
- `highlightCode` 统一走语言归一化，任何调用路径传入带空格/别名语言都能正确高亮

## [v1.0.50] - 2026-09-09
### 新增
- 全文搜索升级为行级结果：命中行显示所属文件、行号、上级标题面包屑与关键词高亮片段
- 点击搜索结果自动打开对应文件并滚动到命中行，目标块短暂高亮闪烁提示
### 优化
- 搜索框与搜索范围选择从顶部工具栏移入左侧边栏顶端（文档列表/大纲页签之上）

## [v1.0.49] - 2026-09-08
### 优化
- 「打开文件夹」不再自动把目录设为默认目录，改为独立菜单「默认目录 ▾」：「打开默认目录」与「设定默认目录」；只有显式设定默认目录后，该目录的编辑才会持久化到浏览器缓存（兼容模式）

## [v1.0.48] - 2026-09-08
### 新增
- 右键代码块新增「🏷️ 更改类型」菜单：弹出语言选择浮层（可下拉选择常见语言或自由输入，清空即移除语言标记），一键改写代码块围栏语言类型并保存

## [v1.0.46] - 2026-09-08
### 优化
- 打开文件夹 / 进入默认目录（含启动自动恢复与快照恢复）后不再自动打开第一个文档，回到欢迎界面由用户点击左侧文件打开；单文件打开与文件拖入仍自动打开

## [v1.0.45] - 2026-09-08
### 修复
- 修复表格编辑只能改最后两行的问题：`builtinMarkdown` 渲染表格时表头单元格 `data-source-line` 计算错误（在 `i += 2` 及收集表体行后才取值），导致编辑定位到表体末尾；现在表头行号在递增前记录，编辑可正确覆盖整个表格
- 附带修复表格**表头**单元格选中文字着色/定位的同类偏移问题

## [v1.0.44] - 2026-09-08
### 新增
- 新增表格编辑功能：右键点击表格任意单元格，通过正文菜单「编辑」即可编辑整个表格的 Markdown 源码（等宽编辑框，内容增减自动伸缩，失焦/ESC 保存），改动自动写回磁盘或缓存

## [v1.0.43] - 2026-09-03
### 优化
- 代码块编辑框改进：编辑框高度与被编辑代码块一致（不再是固定 200px），随内容增减自动伸缩；编辑框字号跟随代码块字号设置（`--md-code-size`）

## [v1.0.42] - 2026-09-03
### 新增
- 新增精致浅色 PDF 配色方案（pdf-light，`themes/pdf-light.json` 可导入）：深蓝标题、清爽灰调、高对比正文的文档级配色 + 协调的 GitHub-Light 系代码语法色，并设为 PDF 导出的默认浅色

## [v1.0.41] - 2026-09-03
### 修复
- 修复导出 HTML / PDF 中图片缺失的问题：导出前将 blob 和相对路径图片内联为 data URL，使导出的文档在任何位置都能正常显示图片
### 新增
- 主题导出/导入功能现在包含 PDF 配色（`pdfColors`），导出的主题 JSON 含 PDF 配色数据，导入时自动恢复
- PDF 主题面板新增「导出 PDF 配色」和「导入 PDF 配色」按钮，可单独导出/导入 PDF 配色 JSON

## [v1.0.40] - 2026-09-03
### 新增
- PDF 导出主题新增「代码块语法配色」配置：关键字、字符串、注释、数字等 40 余项代码语法高亮色可单独配置（与文档级颜色分区展示），导出 PDF 时使用该配色而非应用主题色

## [v1.0.39] - 2026-09-03
### 优化
- 重写 `ENVIRONMENT.md` 环境说明：只保留部署所需环境（浏览器、Python 3.6+、Prince），移除开发脚本相关说明；新增 PDF 导出功能的环境要求（`serve.py` + Prince）与部署态目录结构

## [v1.0.38] - 2026-09-03
### 新增
- 主题菜单新增模式切换：「代码块配色」与「导出PDF配色」。导出 PDF 配色可单独配置页面背景、正文、标题、链接、代码块等 11 项颜色，PDF 导出时使用该配色（原为写死的浅色值）；配色自动保存并记忆上次选择的模式

## [v1.0.37] - 2026-08-29
### 修复
- 修复 `start.bat` 中文乱码导致 CMD 报错的问题：移除所有中文字符和 `chcp 65001`，改用纯英文提示，避免 Windows CMD 默认 GBK 编码解析 UTF-8 批处理文件时的兼容性问题

## [v1.0.36] - 2026-08-29
### 修复
- 修复 `start.bat` 启动后不自动打开浏览器的问题：现在会自动在默认浏览器中打开 `http://localhost:8000`，并显示清晰的服务器状态提示；未安装 Python 时给出友好提示并直接打开 index.html

## [v1.0.35] - 2026-08-29
### 优化
- PDF 导出移除代码块和表格的跨页限制（`page-break-inside: avoid`），允许长代码块和大表格自然换页，避免内容被截断或溢出页面

## [v1.0.34] - 2026-08-29
### 优化
- 将「导出 HTML」和「导出 PDF」两个按钮合并为「📤 导出 ▾」下拉菜单，节省工具栏空间
- 在 `file://` 协议下点击「导出 PDF」时给出友好提示，引导用户通过 `python serve.py` 启动本地服务器

## [v1.0.33] - 2026-08-29
### 新增
- 工具栏新增「📑 导出 PDF」按钮，通过 `serve.py` 后端调用 prince 将当前文档转换为 PDF 文件（白色背景、A4 页面），代码块和标题自动避免跨页断裂；需通过 `python serve.py` 启动本地服务器使用

## [v1.0.32] - 2026-08-29
### 修复
- 修复导出 HTML 中 `**加粗**` 文字颜色不正确的问题：统一使用主题「加粗」颜色变量 `--md-strong`，修正此前误用 `--md-emph`（未定义）导致的颜色偏差；同步修正应用内 `.hljs-strong` 和 text 代码块强调色的变量引用

## [v1.0.31] - 2026-08-29
### 新增
- 工具栏新增「📄 导出 HTML」按钮，可将当前文档的渲染内容（含主题配色、代码高亮、字号设置）导出为独立 HTML 文件，离线可用

## [v1.0.30] - 2026-08-29
### 修复
- 修复代码块高亮中 `className: 'function'` 规则不生效的问题：主题 CSS 缺少 `.hljs-function` 类规则，已补上（`.hljs-function { color: var(--md-function); }`）

## [v1.0.29] - 2026-08-27
### 优化
- 正文加粗（`**文字**` / `<b>`）现在同时**加粗 + 显示主题「加粗」颜色**，强调内容更醒目；各主题「加粗」默认色改为红系强调色，并可在主题编辑器中单独调整

## [v1.0.28] - 2026-08-27
### 优化
- 点击「⟳ 刷新」按钮重新加载当前文件时保留当前滚动位置（不再跳回顶部）；切换文件仍滚动到顶部

## [v1.0.27] - 2026-08-27
### 修复
- 清理 `js/app.js` 文件尾部残留的错误条目（此前 `add_language.py` 把 fallback 追加到了文件末尾），将 apache/nginx/promql/sql 的 fallback 条目归位到 `getSyntaxRules` 对象内
- 修复 `add_language.py` 的 fallback 写入逻辑：改为插入 fallback 对象内部，不再往文件末尾追加

## [v1.0.26] - 2026-08-27
### 修复
- 修复 PromQL 代码块指标名 / 标签名渲染不正常：规则改用主题支持的标准类名（`variable` 指标、`attribute` 标签），并优化 `=` 符号、排除 `==` 比较符误判、补充 `pql` 标识
- 修复 `file://` 下点击图片 / 本地链接触发浏览器 "Unsafe attempt to load URL" 报错：拦截并给出友好提示

## [v1.0.25] - 2026-08-27
### 优化
- 改进 YAML 高亮规则：属性键支持 `- ` 开头的列表项（如 Prometheus 配置的 `- job_name:`、`- static_configs:`、`- targets:`），键名正确识别为属性色

## [v1.0.24] - 2026-08-27
### 优化
- `text` / `txt` 代码块 `**强调**` 改为使用**独立的「强调」主题颜色项**（连同 `**` 符号一起着色），可在主题编辑器「强调」项中自定义颜色，不再依赖「加粗」项

## [v1.0.23] - 2026-08-25
### 新增
- `text` / `txt` 代码块新增 `**强调**` 渲染：用 `**...**` 包裹的文字显示为**加粗 + 颜色**（颜色跟随主题「加粗」项，可在主题编辑器自定义）

## [v1.0.22] - 2026-08-25
### 优化
- 文件树子目录默认收起，层级多时更易查找；点击目录可展开/收起，且展开状态在重渲染（打开文件、搜索等）后保持；自动展开当前打开文件所在的目录链

## [v1.0.21] - 2026-08-25
### 优化
- 使用「默认目录」按钮（或原生选择器 / 拖入文件夹）打开目录成功后，自动保存一份目录快照；下次启动即使权限未持久化（如 file://），也能直接从缓存自动打开默认目录，无需每次重新授权（写回磁盘时再点「默认目录」按钮授权即可）

## [v1.0.20] - 2026-08-25
### 优化
- 更新欢迎界面：按当前功能重写特性列表（默认目录、编辑写回、文字着色、图片放大、全文搜索等），并优化列表排版

## [v1.0.19] - 2026-08-23
### 修复
- 修复「默认目录」自动打开失效且打开到错误目录的问题：保存过默认目录句柄时不再用旧浏览器快照顶替（快照可能来自完全不同的目录）；启动时尝试重新授权，未授权时提示点击「默认目录」按钮，只有从未保存过句柄时才从快照恢复
- 修复 `add_language.py` 在 `js/yaml.js` 锚点路径下写入缺少 `js/` 前缀的错误条目（`'xxx.js'` → `'js/xxx.js'`）
- `add_language.py` 不再为缺失的语言自动创建默认模板：`js/<语言>.js` 不存在时报错「语言不存在」并提示先创建规则文件

## [v1.0.18] - 2026-08-23
### 修复
- 修复 `file://` 直接打开页面时「打开文件夹」被过早降级为兼容模式的问题：移除 `isFileProtocol()` 提前放弃逻辑，`file://` 下也先尝试原生目录选择器（存储的默认目录句柄能读写即证明 API 可用），只有浏览器不支持或选中系统目录时才回退兼容模式

## [v1.0.17] - 2026-08-23
### 修复
- 修复 `file://` 直接打开页面时的 CORS 报错（`fetch` 校验图标被浏览器拦截）：`file://` 协议下跳过 SHA-256 fetch 校验，仅用 `<img>` 验证图标存在
### 优化
- 加载失败的图片显示虚线边框与提示（而非裂图），鼠标悬停可查看无法加载的路径

## [v1.0.16] - 2026-08-23
### 修复
- 修复保存提示与实际写入结果不一致的问题：提示语不再依据模式标记（`dirReadOnly`）猜测，改为按真实写入结果提示「已写回磁盘 / 已写入浏览器缓存 / 仅内存」，避免误报"仅写入缓存"
- 打开文件夹时明确提示当前写入模式（可编辑写回磁盘 / 兼容模式仅缓存），避免误解

## [v1.0.15] - 2026-08-23
### 修复
- 修复编辑内容（如手动添加 `<>` 标签）导致无法写回磁盘的问题：渲染失败不再阻断保存，写入路径按「单文件句柄 → 目录句柄 → 浏览器缓存」优先级重排，确保有真实写权限时一定写回磁盘
### 优化
- 拖入文件夹时优先通过 `getAsFileSystemHandle`（Chrome/Edge 122+）获取真实可写句柄，拖入目录也可直接编辑写回磁盘；不支持时自动回退兼容模式

## [v1.0.14] - 2026-08-23
### 修复
- 修复重复对同一段文字上色导致 `<font>` 标签无限嵌套叠加的问题（再次着色时直接替换已有颜色，不再套层）
### 新增
- 新增「🚫 取消颜色」按钮：选中已着色文字后一键移除其 `<font>` 标签（含嵌套全部层），恢复为普通正文

## [v1.0.13] - 2026-08-23
### 新增
- 新增 `update_version.py` 版本号更新脚本：自动同步修改 `index.html` 与 `js/app.js` 中的版本号，用法已写入 `AI_DEVELOPMENT.md` §9.1

## [v1.0.12] - 2026-08-23
### 新增
- 建立更新日志规范：新增 `CHANGELOG.md`，并将「每次更新必须写更新日志」写入 `AI_DEVELOPMENT.md` 开发流程

## [v1.0.11] - 2026-08-23
### 优化
- 「文字颜色」按钮更名为「文本上色」，颜色块内嵌到按钮内部：点击按钮应用当前颜色，点击色块打开 RGB 色盘修改颜色

## [v1.0.10] - 2026-08-23
### 修复
- 修复部分着色文本右键编辑时编辑框为空的问题（`<font>` 标签打断文本连续性导致源码行定位失败，可能误命中空行）
### 优化
- 着色交互：点按钮直接应用当前色盘颜色（无需每次重新选色），并自动记忆上次使用的颜色

## [v1.0.9] - 2026-08-23
### 新增
- 选中文字着色功能：在源文件中插入 `<font color='...'></font>` 标签改变选中文字颜色（代码块除外）
- 顶部工具栏 RGB 色盘用于选取颜色

## [v1.0.8] - 2026-08-23
### 新增
- 支持 `<font color='red'></font>` 标签改变正文文字颜色（段落、标题、列表、表格、引用等，代码块除外）
- 支持 `<br>` 在正文中换行
- 单击图片可在浏览器新标签页放大查看

## [v1.0.7] - 2026-08-22
### 修复
- 「下载 / 文档」等系统目录受浏览器限制无法通过原生选择器打开时，自动降级到兼容模式并给出提示
- 修复目录句柄可获取但无法读取条目时产生未处理异常的问题

## [v1.0.6] - 2026-08-22
### 新增
- 「打开文件」升级为可写模式（`showOpenFilePicker`）：单个文件编辑后可原地保存回磁盘

## [v1.0.5] - 2026-08-22
### 修复
- 移除单个文件无法写回时自动下载修改后文件的行为，改为仅提示（修改保留在内存）

## [v1.0.4] - 2026-08-22
### 新增
- Apache / HTTP 环境下「默认目录」功能：将文件夹内容缓存到浏览器（IndexedDB），「默认目录」按钮可从缓存恢复
### 修复
- 编辑弹窗表单字段补全 id/name 与 label 关联（消除浏览器表单字段警告）
### 优化
- 目录 / 缓存模式下编辑可保存到浏览器缓存；无法写回时给出明确提示

## [v1.0.3] - 2026-08-22
### 说明
- 本会话起点版本（此前的版本未记录更新日志）
