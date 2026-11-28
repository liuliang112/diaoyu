#!/usr/bin/env python3
"""GrabCut 抠图：把 flux 生成的神话生物（灰底+右下角水印）抠成透明 PNG。
只保留生物主体，去掉灰底、地面阴影和 pollinations 水印。
"""
import cv2
import numpy as np
from PIL import Image
from pathlib import Path

SRC = Path("/Users/liuliang/diaoyu/generated-images/redo3")
DST = Path("/Users/liuliang/diaoyu/public/res/textures/creatures")


def cutout(src: Path, dst: Path, out_size=1024):
    im = cv2.imread(str(src))
    if im is None:
        print("missing", src)
        return
    h, w = im.shape[:2]
    # 工作分辨率控制在 640 内，GrabCut 更快更稳
    scale = 640 / max(h, w)
    if scale < 1:
        im = cv2.resize(im, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    h, w = im.shape[:2]

    mask = np.zeros((h, w), np.uint8)
    # 初值：外圈 12% 一定是背景
    margin = int(min(h, w) * 0.11)
    mask[:] = cv2.GC_BGD
    mask[margin:h-margin, margin:w-margin] = cv2.GC_PR_BGD
    # 中央大块设为可能前景
    cy0, cy1 = int(h * 0.12), int(h * 0.88)
    cx0, cx1 = int(w * 0.10), int(w * 0.90)
    mask[cy0:cy1, cx0:cx1] = cv2.GC_PR_FGD

    bgd = np.zeros((1, 65), np.float64)
    fgd = np.zeros((1, 65), np.float64)
    cv2.grabCut(im, mask, None, bgd, fgd, 6, cv2.GC_INIT_WITH_MASK)
    alpha = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)

    # 只保留中央最大连通域，去掉右下角水印/孤立阴影
    n, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 0).astype(np.uint8), 8)
    if n > 1:
        # 选面积最大的非背景连通域
        best = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
        alpha = np.where(labels == best, 255, 0).astype(np.uint8)

    # 轻度羽化边缘
    alpha = cv2.GaussianBlur(alpha, (3, 3), 0)

    rgba = cv2.cvtColor(im, cv2.COLOR_BGR2RGBA)
    rgba[:, :, 3] = alpha
    pil = Image.fromarray(rgba)
    bbox = pil.getchannel("A").getbbox()
    if not bbox:
        print("empty cutout", src)
        return
    pil = pil.crop(bbox)

    # 统一缩放到正方形画布，留 6% 边距
    iw, ih = pil.size
    side = int(out_size * 0.88)
    s = min(side / iw, side / ih)
    pil = pil.resize((max(1, int(iw * s)), max(1, int(ih * s))), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (out_size, out_size), (0, 0, 0, 0))
    canvas.paste(pil, ((out_size - pil.width) // 2, (out_size - pil.height) // 2), pil)
    dst.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(dst)
    print("saved", dst.name, "bbox", bbox, "->", pil.size)


if __name__ == "__main__":
    jobs = [
        ("sample_coralkirin.jpg", "coralkirin_new.png"),
    ]
    for a, b in jobs:
        cutout(SRC / a, DST / b)
