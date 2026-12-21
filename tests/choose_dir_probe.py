#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""v1.1.47 「选择工作区目录」服务端探针：**只收集事实，不做判定**。

被 tests/choose_dir_selfcheck.js 调用（node 侧负责断言 / REVERSE 取反）：

    python tests/choose_dir_probe.py      # → 一行 JSON: {"checks":[{"name","actual","expected"}...]}

为什么要单独一个文件而不是 `python -c "..."`：探针里全是 Windows 路径与 `\\u` 转义，
经 bash heredoc / PowerShell 管道传递时反斜杠会被传输层改写（实测踩过），
写成文件再执行才可靠。

这里验证的是**能脱离真实对话框测**的那部分：闸门判定、token 一次性、argv 构造、
输出解析、编码解码、以及 monkeypatch 掉 subprocess.run 之后的选取/取消/超时/忙碌/锁释放。
真实弹窗行为由用户态手测（见 AGENTS.md §6.27）。
"""
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import serve  # noqa: E402  (main guard 保证 import 不会起服务)

CHECKS = []


def chk(name, actual, expected):
    CHECKS.append({'name': name, 'actual': actual, 'expected': expected})


# ---------------------------------------------------------------- 闸门判定
L_LOOPBACK = [
    ('127.0.0.1', True),
    ('127.0.0.5', False),                       # 只认字面 127.0.0.1（宁可严一点）
    ('::1', True),
    ('::ffff:127.0.0.1', True),
    ('192.168.1.5', False),
    ('10.0.0.1', False),
    ('', False),
]
for addr, want in L_LOOPBACK:
    chk('loopback_ok(' + addr + ')', serve._loopback_ok(addr), want)

L_HOST = [
    (('127.0.0.1:8000', 8000), True),
    (('localhost:8000', 8000), True),
    (('[::1]:8000', 8000), True),
    (('127.0.0.1', 8000), True),
    (('127.0.0.1:9000', 8000), False),          # 别的本机服务：端口不符就不是同源
    (('evil.example.com:8000', 8000), False),
    (('127.0.0.1.nip.io:8000', 8000), False),   # 域名解析到回环也不行（只认字面量）
    ((None, 8000), False),
    (('', 8000), False),
]
for (value, port), want in L_HOST:
    chk('host_is_loopback(' + str(value) + ')', serve._host_is_loopback(value, port), want)

L_ORIGIN = [
    (('http://127.0.0.1:8000', 8000), True),
    (('http://localhost:8000', 8000), True),
    (('http://127.0.0.1:9000', 8000), False),
    (('http://evil.example.com', 8000), False),
    (('null', 8000), False),                    # 沙箱 iframe 的 Origin: null
    ((None, 8000), False),
]
for (value, port), want in L_ORIGIN:
    chk('origin_is_self(' + str(value) + ')', serve._origin_is_self(value, port), want)

# ---------------------------------------------------------------- 一次性 token
t = serve.new_dir_token()
chk('token 是字符串', isinstance(t, str), True)
chk('token 长度足够（secrets.token_urlsafe(18)）', len(t) >= 20, True)
chk('token 第一次消费成功', serve.consume_dir_token(t), True)
chk('token 第二次消费失败（一次性）', serve.consume_dir_token(t), False)
chk('空 token 被拒', serve.consume_dir_token(''), False)
chk('None token 被拒', serve.consume_dir_token(None), False)
chk('伪造 token 被拒', serve.consume_dir_token('a' * 43), False)

# ---------------------------------------------------------------- argv 构造
win_argv, win_why = serve.chooser_argv('win32', 'D:\\笔记\\sub')
chk('win32 无不可用原因', win_why, '')
chk('win32 用 powershell.exe', win_argv[0], 'powershell.exe')
chk('win32 带 -NoProfile', '-NoProfile' in win_argv, True)
chk('win32 带 -NonInteractive', '-NonInteractive' in win_argv, True)
chk('win32 带 -STA（没有它 WinForms 会抛 ThreadStateException）', '-STA' in win_argv, True)
win_script = serve._windows_chooser_script('D:\\笔记\\sub')
chk('win 脚本加载 System.Windows.Forms',
    'Add-Type -AssemblyName System.Windows.Forms' in win_script, True)
chk('win 脚本用 FolderBrowserDialog', 'FolderBrowserDialog' in win_script, True)
chk('win 脚本开「新建文件夹」按钮', 'ShowNewFolderButton = $true' in win_script, True)
chk('win 脚本强制 UTF-8 输出（中文路径不乱码）',
    '[System.Text.Encoding]::UTF8' in win_script, True)
chk('win 脚本从当前/上次目录起步', 'SelectedPath = ' in win_script, True)
chk('win 脚本输出 Result= 行', 'Result=' in win_script, True)
chk('win 空初值时退到「我的电脑」', 'MyComputer' in serve._windows_chooser_script(''), True)
chk('win 脚本不含 shell 拼接（-File / cmd /c）',
    ('cmd /c' in win_script) or ('-File ' in win_script), False)

mac_argv, mac_why = serve.chooser_argv('darwin', '/Users/me/notes')
mac_script = mac_argv[-1]
chk('darwin 无不可用原因', mac_why, '')
chk('darwin 用 osascript', mac_argv[0], 'osascript')
chk('darwin 用 choose folder', 'choose folder' in mac_script, True)
chk('darwin 返回 POSIX path', 'POSIX path of' in mac_script, True)
chk('darwin 取消(-128) 当作「没选」而不是报错', '-128' in mac_script, True)

orig_which = serve.shutil.which
try:
    serve.shutil.which = lambda name: None
    linux_argv, linux_why = serve.chooser_argv('linux', '/home/me')
    chk('linux 缺 zenity → no-zenity（前端退回手输）', linux_why, 'no-zenity')
    chk('linux 缺 zenity 时没有 argv', linux_argv, [])
    serve.shutil.which = lambda name: '/usr/bin/zenity'
    linux_argv, linux_why = serve.chooser_argv('linux', '/home/me')
finally:
    serve.shutil.which = orig_which
chk('linux 有 zenity 时无不可用原因', linux_why, '')
chk('linux 用 --file-selection', '--file-selection' in linux_argv, True)
chk('linux 用 --directory（只选目录）', '--directory' in linux_argv, True)

free_argv, free_why = serve.chooser_argv('freebsd12', '')
chk('未知平台 → unsupported-platform', free_why, 'unsupported-platform')
chk('未知平台没有 argv', free_argv, [])

# ---------------------------------------------------------------- 输出解析
chk('win 选中', serve.parse_chooser_output('win32', 'Result=D:\\notes\r\n', '', 0),
    {'ok': True, 'path': 'D:\\notes', 'reason': 'picked'})
chk('win 取消（Result= 空）', serve.parse_chooser_output('win32', 'Result=\r\n', '', 0),
    {'ok': False, 'path': '', 'reason': 'cancelled'})
chk('win 带无关键也不影响（判产物不判退出码）',
    serve.parse_chooser_output('win32', 'Info=hi\r\nResult=D:\\a b\r\n', '', 1),
    {'ok': True, 'path': 'D:\\a b', 'reason': 'picked'})
chk('win 显式 Error=', serve.parse_chooser_output('win32', 'Error=boom\r\n', '', 0),
    {'ok': False, 'path': '', 'reason': 'failed', 'error': 'boom'})
chk('win 无输出 → failed 且有原因',
    serve.parse_chooser_output('win32', '', 'warn only\r\n', 0),
    {'ok': False, 'path': '', 'reason': 'failed', 'error': 'warn only'})
chk('mac 选中', serve.parse_chooser_output('darwin', '/Users/me/notes\n', '', 0),
    {'ok': True, 'path': '/Users/me/notes', 'reason': 'picked'})
chk('mac 取消（无输出 rc=1）', serve.parse_chooser_output('darwin', '', '', 1),
    {'ok': False, 'path': '', 'reason': 'cancelled'})
chk('linux 选中', serve.parse_chooser_output('linux', '/home/me\n', '', 0),
    {'ok': True, 'path': '/home/me', 'reason': 'picked'})
chk('linux 无显示 → failed',
    serve.parse_chooser_output('linux', '', 'cannot open display: \n', 2),
    {'ok': False, 'path': '', 'reason': 'failed', 'error': 'cannot open display:'})

# ---------------------------------------------------------------- 编码解码
chk('UTF-8 输出', serve._decode_process_output('D:\\笔记'.encode('utf-8')), 'D:\\笔记')
chk('GBK 输出（中文 Windows 控制台）',
    serve._decode_process_output(b'D:\\\xb1\xca\xbc\xc7'), 'D:\\笔记')
chk('空输出不炸', serve._decode_process_output(b''), '')
chk('None 输出不炸', serve._decode_process_output(None), '')

# ---------------------------------------------------------------- choose_directory（monkeypatch subprocess.run）


class _FakeProc(object):
    def __init__(self, stdout, stderr, returncode):
        self.stdout = stdout
        self.stderr = stderr
        self.returncode = returncode


_orig_run = subprocess.run


def _patch_run(fn):
    def wrapper(*a, **kw):
        return fn(*a, **kw)
    subprocess.run = wrapper


def _restore_run():
    subprocess.run = _orig_run


try:
    _patch_run(lambda argv, **kw: _FakeProc('Result=D:\\notes\r\n'.encode('utf-8'), b'', 0))
    chk('choose_directory 选中', serve.choose_directory('', platform='win32')['reason'], 'picked')

    _patch_run(lambda argv, **kw: _FakeProc('Result=D:\\notes\r\n'.encode('utf-8'), b'', 0))
    chk('choose_directory 返回路径', serve.choose_directory('', platform='win32')['path'], 'D:\\notes')

    _patch_run(lambda argv, **kw: _FakeProc('Result=\r\n'.encode('utf-8'), b'', 0))
    chk('choose_directory 取消', serve.choose_directory('', platform='win32'),
        {'ok': False, 'path': '', 'reason': 'cancelled'})

    def _boom(argv, **kw):
        raise subprocess.TimeoutExpired(argv, 1)
    _patch_run(_boom)
    chk('choose_directory 超时 → timeout（不挂线程）',
        serve.choose_directory('', platform='win32'), {'ok': False, 'path': '', 'reason': 'timeout'})

    def _missing(argv, **kw):
        raise FileNotFoundError(argv[0])
    _patch_run(_missing)
    chk('choose_directory 可执行文件缺失 → failed',
        serve.choose_directory('', platform='win32')['reason'], 'failed')

    def _oserr(argv, **kw):
        raise OSError('no display')
    _patch_run(_oserr)
    chk('choose_directory OSError → failed 且带原因',
        serve.choose_directory('', platform='win32')['error'], 'no display')

    # 忙碌：锁被占着时必须立刻返回 busy，而不是排队卡住
    serve._dir_choice_lock.acquire()
    try:
        chk('占用中 → busy', serve.choose_directory('', platform='win32')['reason'], 'busy')
    finally:
        serve._dir_choice_lock.release()

    # 锁必须被释放（否则第二次点击永远 busy）
    _patch_run(lambda argv, **kw: _FakeProc('Result=D:\\a\r\n'.encode('utf-8'), b'', 0))
    serve.choose_directory('', platform='win32')
    chk('取完一次后锁已释放', serve._dir_choice_lock.acquire(blocking=False), True)
    serve._dir_choice_lock.release()

    # 超时路径也必须释放锁
    _patch_run(_boom)
    serve.choose_directory('', platform='win32')
    chk('超时后锁已释放', serve._dir_choice_lock.acquire(blocking=False), True)
    serve._dir_choice_lock.release()
finally:
    _restore_run()

# 不可用平台不碰子进程
chk('unsupported-platform 直接返回',
    serve.choose_directory('', platform='freebsd12'), {'ok': False, 'path': '', 'reason': 'unsupported-platform'})

# 超时时间可配（默认 180s，够用户慢慢点，又不会永久挂住线程）
chk('默认超时 180s', serve.DIR_CHOOSE_TIMEOUT, 180)

# ---------------------------------------------------------------- 结构约束
chk('import 即不是服务（存在 main 函数）', callable(getattr(serve, 'main', None)), True)
chk('一次只允许一个对话框（有专用锁）', hasattr(serve, '_dir_choice_lock'), True)

print(json.dumps({'checks': CHECKS}, ensure_ascii=False))
