#!/usr/bin/env python3
"""生成当前项目快照 zip，版本号取自 js/app.js 中的当前版本。

用法：
    python make_backup.py

会生成：
    backup/markdown-viewer-v<当前版本>.zip
"""
import hashlib
import os
import re
import sys
import zipfile

BASE = os.path.dirname(os.path.abspath(__file__))


def get_current_version():
    app_js = os.path.join(BASE, 'js', 'app.js')
    try:
        with open(app_js, 'r', encoding='utf-8') as f:
            content = f.read()
        m = re.search(r'离线渲染器已启用\s*\(v([^)]+)\)', content)
        if m:
            return m.group(1).strip()
    except OSError:
        pass
    return 'unknown'


VERSION = get_current_version()
BACKUP_DIR = os.path.join(BASE, 'backup')
os.makedirs(BACKUP_DIR, exist_ok=True)
OUTPUT = os.path.join(BACKUP_DIR, f'markdown-viewer-v{VERSION}.zip')

# ---------- 图标哈希校验（保持不变） ----------
# v1.1.47：图标与图片素材集中在 assets/ 目录（见 AGENTS.md §2 项目结构）。
ICON_PATH = os.path.join(BASE, 'assets', 'hutao.ico')
APP_JS_PATH = os.path.join(BASE, 'app.js')

with open(ICON_PATH, 'rb') as f:
    icon_hash = hashlib.sha256(f.read()).hexdigest()

with open(APP_JS_PATH, 'r', encoding='utf-8') as f:
    app_js = f.read()

m = re.search(r"EXPECTED_ICON_HASH\s*=\s*'([^']+)'", app_js)
if not m:
    print('错误：未在 app.js 中找到 EXPECTED_ICON_HASH')
    sys.exit(1)

expected = m.group(1).strip().lower()
if expected == 'replace_with_sha256':
    print('错误：EXPECTED_ICON_HASH 还是占位符，请先运行 python compute_icon_hash.py 并填写。')
    sys.exit(1)

if icon_hash.lower() != expected:
    print('错误：assets/hutao.ico 的哈希与 app.js 中的 EXPECTED_ICON_HASH 不一致。')
    print(f'当前 assets/hutao.ico SHA-256: {icon_hash}')
    print(f'app.js 中配置的哈希:   {expected}')
    sys.exit(1)

print('图标哈希校验通过，开始备份...')

# ---------- 自动收集所有文件（排除 backup 目录与构建产物） ----------
# 构建产物（packup.py 生成的便携版 zip）是「打包出来的东西」，不属于源码快照：
# 留在里面会让每份备份都白胖 300KB 以上，也会随备份一路传下去。
SKIP_ROOT_FILES = {'markdown-viewer-portable.zip', 'BUG.md'}
# v1.1.47 起图标与图片素材集中在 assets/：assets/hutao.ico 是应用图标（哈希校验对象），
# assets/hutao-logo-300.jpg 是 PDF 水印小图，assets/hutao.jpg 是**图标重生成源**
# （tools/gen_icon.py 从它 LANCZOS 缩放出 ICO 各帧）—— 三份都留在源码备份里，
# 否则换机器回滚后就再也生成不出同款图标。便携版那边只排除 assets/hutao.jpg
# （packup.py 的 EXCLUDED_ASSETS 登记的是同一件事：终端用户用不到重生成源）。
# BUG.md 是**本机的临时缺陷清单**（文件头写明「不保存、不上传，修完即删」）：
# 它属于开发过程的便签，不是源码快照的一部分 —— 混进备份会让「回滚到某版本」带上
# 一份别的机器上根本不存在的待办，所以与构建产物同一口径，顶层直接跳过。
# 目录级跳过：__pycache__ 是 CPython 的字节码缓存，机器生成、随 Python 版本变化，
# 任何层级出现都不属于源码快照（运行 .py 脚本或导入本地模块时会自动重建）。
SKIP_DIR_NAMES = {'__pycache__'}
# 目录元数据文件（Windows 的 desktop.ini / Thumbs.db、macOS 的 .DS_Store）同理：
# 是系统在目录里留下的 UI 状态，不是源码，任何层级出现都跳过。
SKIP_FILE_NAMES = {'desktop.ini', 'thumbs.db', '.ds_store'}
files_to_pack = []

for root, dirs, files in os.walk(BASE):
    # 只跳过顶层的 backup 目录，避免递归打包旧备份
    if root == BASE and 'backup' in dirs:
        dirs.remove('backup')   # 不进入 backup 目录

    # 字节码缓存目录剪枝（任意层级）：直接不进入，里面的 .pyc 自然不会被收集
    for dname in list(dirs):
        if dname in SKIP_DIR_NAMES:
            dirs.remove(dname)

    for fname in files:
        full_path = os.path.join(root, fname)
        rel_path = os.path.relpath(full_path, BASE)
        # 额外安全过滤：确保不会意外包含 backup 目录下的文件（理论上不会，因为 dirs 已跳过）
        if rel_path.startswith('backup' + os.sep) or rel_path == 'backup':
            continue
        # 同上，对 __pycache__ 再做一次路径级兜底（防止 dirs 剪枝被跳过时漏网）
        if os.sep + '__pycache__' + os.sep in os.sep + rel_path:
            continue
        if fname.lower() in SKIP_FILE_NAMES:
            print(f'skipped: {rel_path}（目录元数据文件，不入备份）')
            continue
        # 根目录下的构建产物：跳过
        if fname in SKIP_ROOT_FILES and root == BASE:
            print(f'skipped: {rel_path}（构建产物，不入备份）')
            continue
        files_to_pack.append(rel_path)

# 排序以保持输出一致
files_to_pack.sort()

# 如果没有文件，提示退出
if not files_to_pack:
    print('错误：没有找到任何文件可以打包。')
    sys.exit(1)

# ---------- 创建 ZIP ----------
with zipfile.ZipFile(OUTPUT, 'w', zipfile.ZIP_DEFLATED) as zf:
    for rel_path in files_to_pack:
        full_path = os.path.join(BASE, rel_path)
        zf.write(full_path, rel_path)
        print(f'added: {rel_path}')

print(f'\n备份完成: {OUTPUT}')