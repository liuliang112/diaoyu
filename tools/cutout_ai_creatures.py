#!/usr/bin/env python3
"""把 AI 生成的白底卡通生物图抠成透明贴图。
针对 ImageGen 的干净白底 + 深蓝粗描边风格：
从四角 flood fill 连通的近白/淡灰像素当背景，深蓝描边自然阻断，
主体内部的白色高光被描边包围不会被误删。
"""
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "generated-images" / "ai_myths"
DST = ROOT / "public" / "res" / "textures" / "creatures"
CANVAS = 512


def near_white(rgb):
    r, g, b = rgb[..., 0].astype(int), rgb[..., 1].astype(int), rgb[..., 2].astype(int)
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    # 背景：纯白 / 淡灰 / 贴纸外圈那层白色描边（连同抗锯齿过渡一起去掉）。
    # 阈值放宽是安全的：flood fill 只从画面边缘连通区出发，主体内部被深蓝描边
    # 包围的白色高光不会被误删。
    return (mn > 224) & ((mx - mn) < 20)


def cutout(src_path, dst_path, art_id):
    im = Image.open(src_path).convert("RGBA")
    rgb = np.array(im)[..., :3]
    h, w = rgb.shape[:2]

    bg = near_white(rgb)
    # 从四条边的近白像素出发做 flood fill，只标记连通到边缘的背景
    seen = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if bg[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and bg[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))

    alpha = np.where(seen, 0, 255).astype(np.uint8)
    # 轻微腐蚀 1px，去掉描边旁残留的白边
    aimg = Image.fromarray(alpha, "L").filter(ImageFilter.MinFilter(3))
    alpha = np.array(aimg)

    # 去掉孤立的小碎块（贴纸外描边的残留碎片）：只保留最大的 2 个连通体
    # （主体 + 可能的紧贴附属），其余面积很小的块设为透明。
    try:
        import cv2
        n, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 0).astype(np.uint8), 8)
        if n > 1:
            areas = stats[1:, cv2.CC_STAT_AREA]
            order = np.argsort(areas)[::-1]
            keep = set((order[:2] + 1).tolist())  # 保留最大两块
            for lab in range(1, n):
                if lab not in keep and areas[lab - 1] < 400:
                    alpha[labels == lab] = 0
    except ImportError:
        pass

    out = np.array(im)
    out[..., 3] = alpha
    cut = Image.fromarray(out, "RGBA")
    bbox = cut.getchannel("A").getbbox()
    if not bbox:
        raise RuntimeError(f"{src_path}: empty cutout")
    cut = cut.crop(bbox)

    # 等比缩放到统一画布，居中，四周留边
    cut.thumbnail((CANVAS - 36, CANVAS - 36), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    canvas.paste(cut, ((CANVAS - cut.width) // 2, (CANVAS - cut.height) // 2), cut)
    canvas.save(dst_path)

    # 灰白剪影：非透明像素压成浅灰，保持轮廓
    sil = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    a = canvas.getchannel("A")
    sil.paste(Image.new("RGBA", (CANVAS, CANVAS), (235, 238, 242, 255)), (0, 0), a)
    sil.save(dst_path.with_name(dst_path.stem + "_blur.png"))

    print(f"{art_id}: {w}x{h} -> {cut.size}, box={bbox}, opaque={int((alpha>0).sum())}")
    return canvas


def main():
    ids = sys.argv[1:]
    if not ids:
        # 默认处理 starchart 样例
        ids = ["starchart"]
    DST.mkdir(parents=True, exist_ok=True)
    for art_id in ids:
        srcs = list(SRC.glob(f"{art_id}/*.png"))
        if not srcs:
            print(f"!! no source for {art_id}", file=sys.stderr)
            continue
        # 取最新生成的一张
        src = max(srcs, key=lambda p: p.stat().st_mtime)
        cutout(src, DST / f"{art_id}.png", art_id)


if __name__ == "__main__":
    main()
