#!/usr/bin/env python3
"""本地静态服务器：在项目目录下运行 python serve.py [port]

性能优化（全部基于 Python 标准库，无任何第三方依赖）：
    1. HTTP/1.1 + keep-alive —— 一次连接复用加载所有资源，不再每个文件新建 TCP 连接
    2. 条件缓存（Last-Modified / 304）—— 刷新时未改动的文件不再重传，同时保留改代码后生效的能力
    3. gzip 压缩（按 Accept-Encoding）—— 文本资源体积约降 70%
    4. 多线程处理 —— 并发请求互不阻塞

支持 PDF 导出 API：
    POST /api/export-pdf   body=HTML内容  → 返回 application/pdf

支持「选工作区根路径」API（v1.1.47，BUG.md BUG-02，**只对 127.0.0.1 开放**）：
    GET  /api/session-token → 一次性随机 token（页面启动时取，只给同源页面）
    POST /api/choose-dir    → 弹**系统原生文件夹对话框**，返回 JSON {"ok":…, "path":…}
    浏览器拿不到所选目录的系统绝对路径（FileSystemDirectoryHandle 只有 name），
    所以由服务器进程在自己的桌面会话里弹原生对话框：Windows 用 PowerShell + WinForms，
    macOS 用 osascript，Linux 用 zenity。任何一步不满足（非回环来源、token 不对、
    没有桌面、超时、用户取消）都返回**结构化原因**，前端据此静默退回「手动填写」。

PDF 引擎：
    默认用系统自带的 Chromium 内核浏览器（Edge / Chrome）以无头模式生成 PDF，
    无需安装任何第三方软件，且**输出无水印**。
    （原先用 Prince，但其免费「非商业授权」会在每页右上角盖 "Prince" 水印，
      该水印由二进制强制添加，没有参数或 CSS 能去掉，只能靠购买授权。
      如已购买 Prince 授权，可用环境变量 MD_PDF_ENGINE=prince 切回去。）
"""
import gzip
import http.server
import json
import os
import re
import secrets
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
from email.utils import parsedate_to_datetime
from pathlib import Path

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE_DIR)

# ---------- PDF 引擎探测 ----------

# Chromium 内核浏览器在 PATH 上的常见命令名（按优先级）
_CHROMIUM_CMDS = (
    'msedge', 'microsoft-edge', 'google-chrome', 'google-chrome-stable',
    'chrome', 'chromium', 'chromium-browser',
)


def find_chromium():
    """查找可用的 Chromium 内核浏览器，返回可执行文件路径；找不到返回 None。

    顺序：环境变量覆盖 → PATH → 各平台默认安装位置。
    环境变量 MD_PDF_BROWSER 可指定任意路径（如绿色版 / 自定义安装位置）。
    """
    override = os.environ.get('MD_PDF_BROWSER', '').strip()
    if override:
        return override if os.path.exists(override) else None

    for name in _CHROMIUM_CMDS:
        found = shutil.which(name)
        if found:
            return found

    if sys.platform == 'win32':
        # 注意：64 位 Windows 上 Edge 也装在 Program Files (x86) 下，两个都要查
        roots = (
            os.environ.get('ProgramFiles(x86)'),
            os.environ.get('ProgramFiles'),
            os.environ.get('LOCALAPPDATA'),
        )
        rels = (
            os.path.join('Microsoft', 'Edge', 'Application', 'msedge.exe'),
            os.path.join('Google', 'Chrome', 'Application', 'chrome.exe'),
        )
        for root in roots:
            if not root:
                continue
            for rel in rels:
                candidate = os.path.join(root, rel)
                if os.path.exists(candidate):
                    return candidate
    elif sys.platform == 'darwin':
        for candidate in (
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ):
            if os.path.exists(candidate):
                return candidate
    else:
        for candidate in (
            '/usr/bin/chromium', '/usr/bin/chromium-browser',
            '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
            '/snap/bin/chromium',
        ):
            if os.path.exists(candidate):
                return candidate

    return None


def build_chromium_args(browser, html_path, pdf_path, profile_dir):
    """拼出无头浏览器的打印参数（单独抽出来便于静态校验）。

    关键参数说明：
        --headless=new        无头模式（Chrome 132+ 起 old headless 已移除，new 是唯一实现）
        --user-data-dir=...   **必须**用独立的临时 profile：若复用用户默认 profile，
                              在用户已开着浏览器时会把请求交给已运行实例，导致不产出 PDF
        --no-pdf-header-footer 关掉默认的页眉页脚（否则会印上文件路径/日期/页码）
        --print-to-pdf=...    输出路径
        末尾是待打印页面：用 file:// URI，HTML 内的图片已是 data: URL，自包含无需联网
        不传 --css-dpi：Chromium 排版本身就按 96 CSS px/英寸，与 CSS 的 px 一致
    """
    return [
        browser,
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-sync',
        '--user-data-dir=' + profile_dir,
        '--no-pdf-header-footer',
        '--print-to-pdf=' + pdf_path,
        Path(html_path).as_uri(),
    ]


# ---------- 工作区根路径选择（v1.1.47，BUG.md BUG-02） ----------
# 为什么由服务器来弹对话框：浏览器没有「取得所选目录系统路径」的 API
# （FileSystemDirectoryHandle 只有 name，webkitRelativePath 也只有相对路径），
# 所以只能请**浏览器之外**的进程在自己的桌面会话里弹一次系统原生文件夹对话框。
# 代价是给本地服务器开了一个「能让本机弹窗」的能力，因此三重限制缺一不可：
#   ① 只接受回环来源（client_address 是 127.0.0.1 / ::1）；服务仍绑 '' 会监听所有网卡，
#      但这条接口对局域网来源一律 403；
#   ② 必须带同源页面启动时取的**一次性随机 token**（跨站网页发得出请求、读不到响应，
#      也就取不到 token；token 只用一次，用掉即废）；
#   ③ 自定义请求头 + 校验 Host / Origin —— 让跨站请求连浏览器预检都过不去
#      （自定义头必然触发 CORS 预检，而本服务不回应预检）。
# 另外：对话框可能久开，所以有超时；取消 / 不可用一律返回**结构化原因**而不是抛错，
# 前端据此静默退回「手动填写」 —— 绝不能因为弹窗失败就阻断打开目录（§6.27 同款口径）。
DIR_CHOOSE_TIMEOUT = int(os.environ.get('MD_DIR_CHOOSER_TIMEOUT', '180'))
DIR_CHOOSER_HEADER = 'X-MD-Chooser'
# 一次性 token 的有效期（页面启动取 → 用户点按钮，中间可能有几分钟）
DIR_CHOOSER_TOKEN_TTL = 3600
DIR_CHOOSER_TOKEN_MAX = 32
# 「本机」判据只看对端地址：remote_addr 由 TCP 层决定，伪造不了
LOOPBACK_ADDRS = ('127.0.0.1', '::1', '::ffff:127.0.0.1')

_dir_tokens = {}              # token -> 过期时间戳（单次使用）
_dir_token_lock = threading.Lock()
_dir_choice_lock = threading.Lock()   # 同一时刻只允许一个对话框
# server 保留最近一次选中的目录：下次弹窗从这里起步（跨平台状态，放在 server 上而不是全局）
LAST_DIR_ATTR = '_last_choice_dir'


def _loopback_ok(addr):
    """只允许本机来源。IPv4 映射地址（::ffff:127.0.0.1）也算。"""
    return str(addr or '') in LOOPBACK_ADDRS


def _host_is_loopback(value, port=None):
    """Host / Origin 的主机部分必须是回环名（带端口时必须等于本服务端口）。

    头里给的端口是**声明值**，不校验就允许「任意本机服务」把请求伪装成同源
    （DNS rebinding 之外的本机脚本也靠这个绕过）；不校验端口则 127.0.0.1:9999
    的另一个服务也能被当成同源。
    """
    text = str(value or '').strip().lower()
    if not text:
        return False
    host, sep, host_port = text.rpartition(':')
    if not sep:                                   # 没有端口：127.0.0.1 / localhost
        host, host_port = text, ''
    if host.startswith('[') and host.endswith(']'):
        host = host[1:-1]
    elif host.count(':') and not host.startswith('['):
        # 裸 IPv6（::1）会被 rpartition 切坏，这里按整串处理
        if text in ('::1', '[::1]'):
            host, host_port = '::1', ''
        else:
            host, host_port = text, ''
    if host not in ('127.0.0.1', 'localhost', '::1'):
        return False
    if not host_port:
        return True
    if not host_port.isdigit():
        return False
    return port is None or int(host_port) == int(port)


def _origin_is_self(origin, port):
    """Origin 必须是本服务的同源页面（`Origin: null` / 缺失一律拒）。"""
    text = str(origin or '').strip().lower()
    if not text or text == 'null' or '://' not in text:
        return False
    return _host_is_loopback(text.split('://', 1)[1], port)


def new_dir_token():
    """签发一次性 token（页面启动时取）。同时清掉过期项，表不会无限长。"""
    now = time.time()
    with _dir_token_lock:
        for key in [k for k, exp in _dir_tokens.items() if exp <= now]:
            del _dir_tokens[key]
        while len(_dir_tokens) >= DIR_CHOOSER_TOKEN_MAX:
            _dir_tokens.pop(next(iter(_dir_tokens)))
        token = secrets.token_urlsafe(18)
        _dir_tokens[token] = now + DIR_CHOOSER_TOKEN_TTL
        return token


def consume_dir_token(token):
    """校验并**作废** token：同一张票不能用第二次。"""
    text = str(token or '').strip()
    if not text:
        return False
    now = time.time()
    with _dir_token_lock:
        exp = _dir_tokens.pop(text, None)      # pop：无论有效与否都不留在表里
    return exp is not None and exp > now


def _is_timeout_error(err):
    """取消 / 超时 / 起不来 —— 统一判成「未选择」而不是异常。"""
    name = type(err).__name__
    if isinstance(err, subprocess.TimeoutExpired):
        return True
    if name in ('TimeoutError', 'CancelledError', 'KeyboardInterrupt', 'SystemExit'):
        return True
    return 'timeout' in name.lower() or 'cancel' in name.lower()


def _decode_process_output(raw, encodings=('utf-8', 'utf-8-sig', 'gbk', 'cp1252', 'mbcs')):
    """PowerShell 输出在中文 Windows 上可能是 GBK，也可能是 OEM 代码页。

    **不要**用 text=True 让 Python 猜：`subprocess` 默认按 locale 解，控制台代码页
    不是 UTF-8 时 `D:\\笔记` 会直接变乱码甚至抛 UnicodeDecodeError。优先 UTF-8（脚本里
    已设 OutputEncoding），失败再按候选编码逐个试，全失败就忽略坏字节（路径本身就是脏的）。
    """
    if not raw:
        return ''
    for enc in encodings:
        try:
            text = raw.decode(enc)
        except (UnicodeDecodeError, LookupError):
            continue
        # 解出来还带替换符说明这个编码猜错了
        if '\ufffd' not in text:
            return text.strip().strip('\x00').strip()
    return raw.decode('utf-8', 'ignore').strip().strip('\x00').strip()


def _windows_chooser_script(initial):
    """Windows：PowerShell + WinForms FolderBrowserDialog（系统自带，不引第三方依赖）。

    - `-STA` 不能省：WinForms 对话框在 MTA 线程上会直接失败；
    - `-NoProfile` 不能省：用户 profile 里的任何一行输出都会污染 stdout；
    - stdout 只留一行 `Result=<路径>`（取消时 `Result=` 空值；失败时 `Error=<原因>`）；
    - `SelectedPath` 给上次/当前的目录，用户打开对话框时就已经站在那附近（一次点击完成）。
    """
    initial_py = repr(initial or '')          # Python repr 的引号/转义正好是 PowerShell 单引号串的写法
    return '\n'.join([
        '$ErrorActionPreference = "Stop"',
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        'Add-Type -AssemblyName System.Windows.Forms',
        '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
        '$dialog.Description = "\u9009\u62e9\u5de5\u4f5c\u533a\u6839\u76ee\u5f55"',
        '$dialog.ShowNewFolderButton = $true',
        'if ([string]::IsNullOrEmpty(' + initial_py + ')) {',
        '  $dialog.RootFolder = [System.Environment+SpecialFolder]::MyComputer',
        '} else {',
        '  $dialog.SelectedPath = ' + initial_py,
        '}',
        'try {',
        '  $result = $dialog.ShowDialog()',
        '} catch {',
        '  Write-Output ("Error=" + $_.Exception.Message)',
        '  exit 1',
        '}',
        'if ($result -eq [System.Windows.Forms.DialogResult]::OK) {',
        '  Write-Output ("Result=" + $dialog.SelectedPath)',
        '} else {',
        '  Write-Output "Result="',
        '}',
        'exit 0',
    ])


def _mac_chooser_script(initial):
    """macOS：osascript 的 choose folder 返回 HFS 风格路径（`Macintosh HD:Users:…`），
    必须显式 `as POSIX path of` 转成 `/Users/…`，否则前端拿到的不是系统绝对路径。"""
    default = (initial or '').replace('\\', '\\\\').replace('"', '\\"')
    return ('set defaultDir to "%s"\n'
            'try\n'
            '  if defaultDir is "" then\n'
            '    set target to choose folder with prompt "\u9009\u62e9\u5de5\u4f5c\u533a\u6839\u76ee\u5f55"\n'
            '  else\n'
            '    set target to choose folder with prompt "\u9009\u62e9\u5de5\u4f5c\u533a\u6839\u76ee\u5f55" default location POSIX file defaultDir\n'
            '  end if\n'
            'on error number -128\n'
            '  return ""\n'
            'end try\n'
            'return POSIX path of target\n') % default


def _linux_chooser_script(initial):
    """Linux：zenity（GNOME 及多数发行版自带）。缺了由调用方判「不可用 → 退回手输」。"""
    args = ['zenity', '--file-selection', '--directory', '--title=\u9009\u62e9\u5de5\u4f5c\u533a\u6839\u76ee\u5f55']
    if initial:
        args.append('--filename=' + initial.rstrip('/') + '/')
    return args


def chooser_argv(platform, initial):
    """返回 (argv, 不可用的原因)。**纯函数**：便于在 Node 自测里断言「-STA / POSIX path / zenity」

    三平台都必须：对话框标题写清用途、默认从上次/当前目录起步（用户一次点击就能完成）。
    """
    initial = str(initial or '')
    if platform == 'win32':
        return (['powershell.exe', '-NoProfile', '-NonInteractive', '-STA',
                 '-Command', _windows_chooser_script(initial)], '')
    if platform == 'darwin':
        return (['osascript', '-e', _mac_chooser_script(initial)], '')
    if platform.startswith('linux'):
        if not shutil.which('zenity'):
            # 发行版可能没装 zenity：如实告诉前端「桌面对话框不可用」，前端退回手输
            return ([], 'no-zenity')
        return (_linux_chooser_script(initial), '')
    return ([], 'unsupported-platform')


def parse_chooser_output(platform, stdout, stderr, returncode):
    """把对话框进程的输出解析成 {"ok": bool, "path": str, "reason": str}。**纯函数**。

    判**产物**而不是退出码（与 PDF 导出的教训一致：Chromium 常带无害告警返回非 0）：
    Windows 看 `Result=` 行，取消 = 空值（成功语义，不是异常）。
    """
    text = stdout or ''
    if platform == 'win32':
        lines = [ln.strip() for ln in text.replace('\r', '\n').split('\n') if ln.strip()]
        for line in lines:
            if line.startswith('Result='):
                path = line[len('Result='):].strip().strip('"')
                return ({'ok': True, 'path': path, 'reason': 'picked'} if path
                        else {'ok': False, 'path': '', 'reason': 'cancelled'})
        for line in lines:
            if line.startswith('Error='):
                return {'ok': False, 'path': '', 'reason': 'failed', 'error': line[len('Error='):].strip()}
        return {'ok': False, 'path': '', 'reason': 'failed',
                'error': (stderr or '对话框无输出').strip()[:400]}

    # macOS / Linux：成功 = stdout 里恰好一行路径；退出码非 0 且无路径 = 取消或不可用
    path = text.strip()
    if path and returncode == 0:
        return {'ok': True, 'path': path, 'reason': 'picked'}
    if platform == 'darwin' or returncode in (0, 1):
        return {'ok': False, 'path': '', 'reason': 'cancelled'}
    return {'ok': False, 'path': '', 'reason': 'failed',
            'error': (stderr or '').strip()[:400] or ('exit=' + str(returncode))}


def _hidden_subprocess_kwargs():
    """Windows 上不要让对话框进程弹出黑色控制台窗口（打包成 exe 后尤其明显）。"""
    if sys.platform == 'win32':
        return {'creationflags': getattr(subprocess, 'CREATE_NO_WINDOW', 0)}
    return {}


def choose_directory(initial='', platform=None):
    """弹系统原生文件夹对话框，返回 {"ok","path","reason","error"?}。**不抛异常**。

    返回值语义（前端据此决定提示与是否回退手输）：
      picked       选中了某个目录
      cancelled    用户点了取消 / 关掉了对话框（**不改任何已存值**）
      timeout      对话框太久没动（MD_DIR_CHOOSER_TIMEOUT，默认 180s）
      no-zenity    Linux 缺 zenity
      unsupported-platform
      failed       其它失败（error 里带原因）
      busy         已经有一个对话框开着
    """
    platform = platform or sys.platform
    argv, why = chooser_argv(platform, initial)
    if why:
        return {'ok': False, 'path': '', 'reason': why}
    if not _dir_choice_lock.acquire(blocking=False):
        return {'ok': False, 'path': '', 'reason': 'busy'}
    try:
        try:
            proc = subprocess.run(
                argv,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=DIR_CHOOSE_TIMEOUT,
                **_hidden_subprocess_kwargs()
            )
        except subprocess.TimeoutExpired:
            return {'ok': False, 'path': '', 'reason': 'timeout'}
        except FileNotFoundError:
            return {'ok': False, 'path': '', 'reason': 'failed', 'error': argv[0] + ' \u672a\u627e\u5230'}
        except OSError as err:
            return {'ok': False, 'path': '', 'reason': 'failed', 'error': str(err)}
        stdout = _decode_process_output(proc.stdout)
        stderr = _decode_process_output(proc.stderr)
        result = parse_chooser_output(platform, stdout, stderr, proc.returncode)
        return result
    except Exception as err:                     # 兜底：这条链路绝不能把服务打挂
        if _is_timeout_error(err):
            return {'ok': False, 'path': '', 'reason': 'timeout'}
        return {'ok': False, 'path': '', 'reason': 'failed', 'error': str(err)[:400]}
    finally:
        _dir_choice_lock.release()


# 需要 gzip 压缩的文本类扩展名（二进制文件如 png/ico/pdf 不压缩）
COMPRESSIBLE_EXT = {
    '.html', '.htm', '.js', '.mjs', '.css', '.json', '.md', '.markdown',
    '.svg', '.txt', '.xml', '.map'
}
# 小于该长度不压缩：压缩收益低于开销
COMPRESS_MIN_BYTES = 512
# gzip 结果缓存条数上限（按 路径+mtime+大小 命中，文件改动后自动失效）
GZIP_CACHE_MAX = 64

_gzip_cache = {}


def gzip_cached(abs_path, mtime_ns, size, data):
    """返回压缩结果，按 (路径, mtime, 大小) 缓存，避免每次请求重复压缩。"""
    key = (abs_path, mtime_ns, size)
    cached = _gzip_cache.get(key)
    if cached is not None:
        return cached
    packed = gzip.compress(data, 6)
    if len(_gzip_cache) >= GZIP_CACHE_MAX:
        _gzip_cache.clear()
    _gzip_cache[key] = packed
    return packed


class Handler(http.server.SimpleHTTPRequestHandler):
    # HTTP/1.1：启用 keep-alive（默认的 HTTP/1.0 会在每次响应后断开连接）
    protocol_version = 'HTTP/1.1'

    def end_headers(self):
        # no-cache：允许缓存但每次校验。既能在刷新时用 304 省掉传输，
        # 又能保证改动 JS/CSS 后刷新即可拿到新版（no-store 会导致每次都全量重传）
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    # ---------- 静态文件：条件缓存 + gzip ----------
    def serve_static(self):
        """带 Last-Modified 校验与 gzip 的静态响应；不适用时返回 False 交回父类处理。"""
        path = self.translate_path(self.path)
        if not os.path.isfile(path):
            return False
        try:
            st = os.stat(path)
        except OSError:
            return False

        # 条件请求：文件自上次访问未改动 → 304，省掉整个响应体
        ims = self.headers.get('If-Modified-Since')
        if ims:
            try:
                if parsedate_to_datetime(ims).timestamp() >= int(st.st_mtime):
                    self.send_response(304, 'Not Modified')
                    self.send_header('Content-Length', '0')
                    self.end_headers()
                    return True
            except (TypeError, ValueError, OverflowError):
                pass

        try:
            with open(path, 'rb') as f:
                data = f.read()
        except OSError:
            return False

        body = data
        encoding = None
        ext = os.path.splitext(path)[1].lower()
        if (ext in COMPRESSIBLE_EXT
                and len(data) >= COMPRESS_MIN_BYTES
                and 'gzip' in self.headers.get('Accept-Encoding', '').lower()):
            packed = gzip_cached(path, st.st_mtime_ns, st.st_size, data)
            # 压缩后反而更大时（极小/高熵内容）不采用
            if len(packed) < len(data):
                body = packed
                encoding = 'gzip'

        self.send_response(200)
        self.send_header('Content-Type', self.guess_type(path))
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Last-Modified', self.date_time_string(int(st.st_mtime)))
        if encoding:
            self.send_header('Content-Encoding', encoding)
            self.send_header('Vary', 'Accept-Encoding')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)
        return True

    def do_GET(self):
        # 避免 favicon.ico 404 导致浏览器/代理等待
        if self.path == '/favicon.ico':
            # 204 按规范不带实体，也不能带 Content-Length（否则 keep-alive 下客户端会等待）
            self.send_response(204, 'No Content')
            self.end_headers()
            return
        if self.path.split('?', 1)[0] == '/api/session-token':
            self._handle_session_token()
            return
        if not self.serve_static():
            super().do_GET()

    def do_HEAD(self):
        if not self.serve_static():
            super().do_HEAD()

    # ---------- PDF 导出 API ----------
    def do_POST(self):
        route = self.path.split('?', 1)[0]
        if route == '/api/export-pdf':
            self._handle_export_pdf()
        elif route == '/api/choose-dir':
            self._handle_choose_dir()
        else:
            self.send_error(404, 'Not Found')

    # ---------- 工作区根路径选择 API（v1.1.47，BUG.md BUG-02） ----------
    def _local_api_guard(self):
        """本机专用接口的统一闸门：回环来源 → Host → Origin → 自定义头。

        浏览器挡不住「跨站发请求」，只挡「跨站读响应」；所以这里不能只靠 CORS ——
        必须让请求**根本不被受理**。四道检查的顺序按「最便宜、最无法伪造」排在前面：
        remote_addr 由 TCP 层给出（伪造不了），Host / Origin / 自定义头都是头声明值。
        自定义头 X-MD-Chooser 的作用是让跨站请求必须先过 CORS 预检，而本服务不回应
        OPTIONS 预检 —— 等于在浏览器层面就断掉了。
        """
        if not _loopback_ok(self.client_address[0] if self.client_address else ''):
            self.send_json(403, {'ok': False, 'error': 'loopback-only',
                                 'message': '该接口只接受本机（127.0.0.1）请求'})
            return False
        if not _host_is_loopback(self.headers.get('Host', ''), self.server.server_address[1]):
            self.send_json(403, {'ok': False, 'error': 'bad-host',
                                 'message': 'Host 头不是本机地址'})
            return False
        origin = self.headers.get('Origin', '')
        if origin and not _origin_is_self(origin, self.server.server_address[1]):
            self.send_json(403, {'ok': False, 'error': 'bad-origin',
                                 'message': '发起方不是本页面（Origin 校验失败）'})
            return False
        if self.headers.get(DIR_CHOOSER_HEADER, '') != '1':
            self.send_json(403, {'ok': False, 'error': 'missing-header',
                                 'message': '缺少 ' + DIR_CHOOSER_HEADER + ' 请求头'})
            return False
        return True

    def _handle_session_token(self):
        """只给同源页面发 token：跨站页面（Origin 不符）拿不到，拿了也用不了第二次。"""
        if not self._local_api_guard():
            return
        self.send_json(200, {'token': new_dir_token(), 'timeout': DIR_CHOOSE_TIMEOUT})

    def _handle_choose_dir(self):
        """弹系统原生文件夹对话框，把**绝对路径**回给前端。

        前端拿到路径后仍走 saveWorkspaceRoot()（唯一写入口）；本接口只负责「取路径」。
        """
        if not self._local_api_guard():
            return
        # 请求体可能只是 {}，读掉以免 keep-alive 连接里残留字节污染下一个请求
        try:
            length = int(self.headers.get('Content-Length', 0) or 0)
        except ValueError:
            length = 0
        try:
            raw = self.rfile.read(length) if length > 0 else b''
        except OSError:
            raw = b''
        payload = {}
        if raw:
            try:
                payload = json.loads(raw.decode('utf-8', 'ignore')) or {}
            except ValueError:
                payload = {}
        if not isinstance(payload, dict):
            payload = {}
        if not consume_dir_token(payload.get('token')):
            self.send_json(403, {'ok': False, 'reason': 'bad-token',
                                 'message': '会话令牌无效或已用过，请刷新页面后重试'})
            return
        # 没给起点时用「上次选中的目录的父目录」：跨平台状态挂在 server 上（多线程共享）
        initial = str(payload.get('initial') or '')[:1024] or getattr(self.server, LAST_DIR_ATTR, '')
        result = choose_directory(initial)
        if result.get('ok') and result.get('path'):
            setattr(self.server, LAST_DIR_ATTR, os.path.dirname(result['path']) or result['path'])
        self.send_json(200, result)

    def send_json(self, code, payload):
        """发送 JSON 响应。HTTP/1.1 下必须带 Content-Length，否则客户端无法判断响应结束。"""
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_export_pdf(self):
        tmp_html = tmp_pdf = tmp_profile = None
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            html_bytes = self.rfile.read(content_length)
            html_content = html_bytes.decode('utf-8')

            # 写入临时 HTML 文件
            tmp_html = tempfile.NamedTemporaryFile(
                suffix='.html', delete=False, dir=BASE_DIR, mode='w', encoding='utf-8'
            )
            tmp_html.write(html_content)
            tmp_html.close()

            # 输出临时 PDF 文件
            tmp_pdf = tempfile.NamedTemporaryFile(
                suffix='.pdf', delete=False, dir=BASE_DIR
            )
            tmp_pdf.close()

            engine = os.environ.get('MD_PDF_ENGINE', '').strip().lower()

            if engine == 'prince':
                # 兼容路径：已购买 Prince 授权时可用（无授权会带 "Prince" 水印）
                result = subprocess.run(
                    ['prince', '--javascript', '--css-dpi', '96',
                     '-o', tmp_pdf.name, tmp_html.name],
                    capture_output=True, text=True, timeout=60
                )
                err_text = (result.stderr or '').strip()
            else:
                # 默认：Chromium 内核无头浏览器（无水印、无需额外安装）
                browser = find_chromium()
                if not browser:
                    self.send_json(500, {
                        'error': '未找到 Edge / Chrome 浏览器。PDF 导出需要 Chromium 内核浏览器；'
                                 '请安装 Microsoft Edge 或 Google Chrome，'
                                 '或用环境变量 MD_PDF_BROWSER 指定浏览器可执行文件路径。'
                    })
                    return

                tmp_profile = tempfile.mkdtemp(prefix='md-pdf-profile-', dir=BASE_DIR)
                result = subprocess.run(
                    build_chromium_args(browser, tmp_html.name, tmp_pdf.name, tmp_profile),
                    capture_output=True, text=True, timeout=60
                )
                # 浏览器的 stderr 里会有大量与失败无关的告警，只在真正失败时才用
                err_text = (result.stderr or '').strip()

            # 判定成功与否看**产物**而不是退出码：
            # 浏览器有时会带着告警返回非 0，但 PDF 其实已经正常生成
            pdf_ok = os.path.exists(tmp_pdf.name) and os.path.getsize(tmp_pdf.name) > 0
            if not pdf_ok:
                self.send_json(500, {'error': err_text or 'PDF 生成失败：未产出文件'})
                return

            # 读取 PDF 并返回
            with open(tmp_pdf.name, 'rb') as f:
                pdf_data = f.read()

            self.send_response(200)
            self.send_header('Content-Type', 'application/pdf')
            self.send_header('Content-Length', str(len(pdf_data)))
            self.send_header('Content-Disposition', 'attachment; filename="export.pdf"')
            self.end_headers()
            self.wfile.write(pdf_data)

        except FileNotFoundError:
            self.send_json(500, {'error': '未找到浏览器或 prince 命令，请检查安装与环境变量'})
        except subprocess.TimeoutExpired:
            self.send_json(504, {'error': 'PDF 生成超时'})
        except Exception as e:
            self.send_json(500, {'error': str(e)})
        finally:
            # 清理临时文件（HTML / PDF / 浏览器 profile 目录）
            for path in (tmp_html, tmp_pdf):
                if path is None:
                    continue
                try:
                    if os.path.exists(path.name):
                        os.unlink(path.name)
                except OSError:
                    pass
            if tmp_profile:
                shutil.rmtree(tmp_profile, ignore_errors=True)


class ThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    """多线程服务器：单个慢请求（如导出 PDF）不再阻塞其他资源加载。"""
    daemon_threads = True
    allow_reuse_address = True
    # 工作区根路径选择（v1.1.47）的上次目录：放在 server 实例上，多线程共享同一个值
    _last_choice_dir = ''


Handler.extensions_map.update({
    '.md': 'text/markdown',
    '.markdown': 'text/markdown',
})

# 只有直接运行才起服务：`import serve` 必须只是「加载纯函数与处理类」。
# 这不只是整洁问题 —— `DIR_CHOOSER` 那套平台判定与输出解析需要在自测里逐个断言，
# 没有 main guard 时一 import 就把端口占住、测试进程永远不返回（踩过）。
def main(argv=None):
    args = sys.argv[1:] if argv is None else list(argv)
    port = int(args[0]) if args else PORT
    with ThreadingServer(('', port), Handler) as httpd:
        print(f'Serving at http://localhost:{port}  (Ctrl+C to stop)')
        httpd.serve_forever()


if __name__ == '__main__':
    main()
