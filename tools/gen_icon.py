#!/usr/bin/env python3
"""从 assets/hutao.jpg 重新生成 assets/hutao.ico（多尺寸 PNG 帧）。

为什么需要这个脚本（v1.1.47）：
    旧 hutao.ico 只有**一个 48×48 的 BMP 帧**（7358 B），来源是 1022×1022 原图的
    **最近邻**缩放 —— 等于把细节抽点扔掉，20px（标题栏）/96px（2× DPI 欢迎页）全靠
    浏览器现场缩放，边缘全是锯齿。改成多尺寸 PNG 帧后，浏览器按显示尺寸挑最接近的
    帧，不再从 48px 放大。

生成规则（TASKLIST v1.1.47「二、图标清晰度改良」）：
    · 唯一来源是 assets/hutao.jpg（1022×1022，未压过的原图）；
      不要用 assets/hutao-logo-300.jpg（PDF 水印用的 300px 小图，细节更少，二次降质）；
    · 每个尺寸**独立**从原图 LANCZOS 缩放（绝不「先缩 48 再放大」，那还是抽点）；
    · 背景保持不透明（原图 RGB，无 alpha，不需要抠图）；
    · 48×48 帧必须存在（老环境与部分工具只认它）；
    · PNG 帧 + optimize，总体积控制在 ≤45KB（6 帧实测约 44KB）。

用法：
    python tools/gen_icon.py            # 生成（覆盖 assets/hutao.ico）后自校验
    python tools/gen_icon.py --verify   # 只校验现有 ico，不覆盖

依赖：Pillow —— **只是开发期依赖**。运行时仍然零依赖（浏览器直接读 ico），
`serve.py` 也仍然只用标准库；本脚本与 Pillow 都不入便携包（packup.py 不收录 tools/）。
"""
import argparse
import os
import struct
import sys

# Windows 控制台默认 cp936 时 ✓ / ✗ 会抛 UnicodeEncodeError（比乱码更糟：生成中断）。
# 与 packup.py 同口径：显式把输出流切成 UTF-8，无法编码时降级成替换字符。
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

SIZES = (16, 24, 32, 48, 64, 128)
MIN_REQUIRED = (16, 32, 48)   # TASKLIST：至少要有这三个

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(BASE, 'assets', 'hutao.jpg')
OUT = os.path.join(BASE, 'assets', 'hutao.ico')


def load_pillow():
    try:
        from PIL import Image
    except ImportError:
        print('错误：需要 Pillow（仅开发期依赖）。安装：pip install Pillow')
        sys.exit(2)
    return Image


def make_frames(Image):
    """按 SIZES 逐个从原图 LANCZOS 缩放，返回 RGBA 帧列表。"""
    src = Image.open(SRC)
    frames = []
    for size in SIZES:
        frame = src.resize((size, size), Image.LANCZOS).convert('RGBA')
        frames.append(frame)
    return src, frames


def write_ico(frames):
    # Pillow 的 ICO 写盘：以某个帧为基准 save，其余通过 append_images 传入；
    # **只有尺寸与 sizes 里某档精确相等的帧才会被直接用**，否则它会自己从基准图再缩一遍
    #（那就又变成抽点缩放，正是我们要避免的）。另外 PNG 帧要求 RGBA/P，所以上面统一转了 RGBA。
    last = frames[-1]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    last.save(OUT, format='ICO', append_images=frames[:-1],
              sizes=[(s, s) for s in SIZES])


def parse_ico(path):
    """手工解析 ICO 目录（Pillow 的读端没有 n_frames / seek，只有 info['sizes']）。

    返回 [(width, height, bpp, 'PNG'|'BMP', bytes)]，顺便拿到每帧的原始字节。
    """
    with open(path, 'rb') as f:
        data = f.read()
    reserved, image_type, count = struct.unpack('<HHH', data[:6])
    if reserved != 0 or image_type != 1:
        raise ValueError('不是 ICO 文件（reserved=%d type=%d）' % (reserved, image_type))
    entries = []
    pos = 6
    for _ in range(count):
        w, h, colors, res2, planes, bpp, size, offset = struct.unpack('<BBBBHHII', data[pos:pos + 16])
        pos += 16
        # 目录里 0 表示 256
        w = w or 256
        h = h or 256
        blob = data[offset:offset + size]
        kind = 'PNG' if blob[:4] == b'\x89PNG' else 'BMP'
        entries.append((w, h, bpp, kind, blob))
    return entries


def verify(Image):
    """真实读回 ico：断言帧尺寸 / bpp / 格式，并逐帧与「原图独立 LANCZOS」比对。"""
    failures = []

    def ok(cond, name, extra=''):
        print(('  ✓ ' if cond else '  ✗ ') + name + (('  ' + extra) if extra else ''))
        if not cond:
            failures.append(name)

    if not os.path.exists(OUT):
        print('错误：%s 不存在' % OUT)
        return 1

    entries = parse_ico(OUT)
    sizes = [(w, h) for w, h, _, _, _ in entries]
    print('帧清单：')
    saved = 0
    for w, h, bpp, kind, blob in entries:
        saved += len(blob)
        print('  %4d×%-4d %2d bpp  %s  %6d B' % (w, h, bpp, kind, len(blob)))

    ok(len(entries) >= 5, '帧数 ≥5（多尺寸而不是单帧）', '实际 %d 帧' % len(entries))
    for need in MIN_REQUIRED:
        ok((need, need) in sizes, '含 %d×%d 帧' % (need, need))
    ok((48, 48) in sizes, '含 48×48 帧（老环境兜底）')
    ok(all(w == h for w, h in sizes), '所有帧都是正方形')
    ok(all(bpp == 32 for _, _, bpp, _, _ in entries), '所有帧 32bpp')
    ok(all(kind == 'PNG' for _, _, _, kind, _ in entries), '所有帧都是 PNG 帧')
    ok(len(set(sizes)) == len(sizes), '没有重复尺寸的帧')

    # 每帧与「原图独立 LANCZOS」比对：差 ≈0 才说明是独立缩放而不是放大糊出来的。
    # 注意不能拿 Pillow 的 IcoImageFile 直接迭代（它没有 n_frames / seek）：
    # 用 info['sizes'] 里的尺寸逐档 getimage 取帧。
    src = Image.open(SRC).convert('RGB')
    worst = 0.0
    for w, h in sizes:
        ico = Image.open(OUT)
        ico.size = (w, h)          # IcoImageFile 用 size setter 选帧
        got = ico.convert('RGB')
        ref = src.resize((w, h), Image.LANCZOS)
        diff = sum(abs(a - b) for a, b in zip(ref.tobytes(), got.tobytes())) / (w * h * 3)
        worst = max(worst, diff)
        ok(diff < 1.0, '%d×%d 帧 == 原图独立 LANCZOS 缩放' % (w, h),
           '平均通道差 %.2f/255' % diff)
    ok(worst < 1.0, '最差帧平均通道差 <1/255', '%.2f' % worst)

    total = os.path.getsize(OUT)
    ok(total <= 45 * 1024, '体积 ≤45KB', '实际 %.1f KB' % (total / 1024))
    print('\n%s：%s（%.1f KB，%d 帧）' % (
        '通过' if not failures else '失败', OUT, total / 1024, len(entries)))
    return 0 if not failures else 1


def main():
    ap = argparse.ArgumentParser(description='生成 / 校验 assets/hutao.ico（多尺寸 PNG 帧）')
    ap.add_argument('--verify', action='store_true', help='只校验现有 ico，不覆盖')
    args = ap.parse_args()
    Image = load_pillow()

    if not os.path.exists(SRC):
        print('错误：找不到原图 %s' % SRC)
        sys.exit(1)

    if args.verify:
        return verify(Image)

    src, frames = make_frames(Image)
    print('源图：%s（%d×%d）' % (SRC, src.size[0], src.size[1]))
    print('尺寸集：%s（每档独立 LANCZOS 缩放）' % ', '.join(str(s) for s in SIZES))
    write_ico(frames)
    print('已生成：%s（%.1f KB，%d 帧）' % (OUT, os.path.getsize(OUT) / 1024, len(frames)))
    return verify(Image)


if __name__ == '__main__':
    sys.exit(main())
