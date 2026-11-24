#!/usr/bin/env python3
"""
从 bg_sunset.jpg 抠出「钓鱼人 + 小船」为透明 PNG，供水面 360° 环视做固定前景。

纯 numpy + PIL 实现（环境无 cv2/rembg）。原图整体暖色，白衣服与水面反光颜色
极近，颜色分割不可靠；改用「逐行左右边界 + 线性插值」的扫描线蒙版，贴合水彩
柔和轮廓，再做羽化。船底贴到图底，无需精确。
"""
from PIL import Image, ImageFilter
import numpy as np

SRC = "public/res/textures/bg/bg_sunset.jpg"
OUT = "public/res/textures/bg/angler.png"
W, H = 900, 1133

img = Image.open(SRC).convert("RGB")
yy, xx = np.mgrid[0:H, 0:W]

# 扫描线：原图 y -> (左边界, 右边界)。y 从草帽顶到图底；船底贴底。
ROWS = [
    (726, 140, 168),   # 草帽顶
    (735, 118, 205),
    (748, 92, 244),
    (765, 70, 266),    # 草帽最宽
    (790, 60, 270),
    (812, 66, 256),
    (835, 86, 244),    # 草帽下缘
    (858, 104, 238),   # 脸
    (882, 112, 240),
    (905, 118, 252),   # 肩/手开始
    (930, 108, 300),
    (955, 100, 360),   # 手+船舷
    (980, 88, 410),
    (1005, 72, 448),   # 船头右缘
    (1030, 50, 462),
    (1055, 30, 452),
    (1080, 12, 436),
    (1105, 0, 410),
    (1133, 0, 360),    # 船底贴底
]
ys = np.array([r[0] for r in ROWS], dtype=float)
lefts = np.array([r[1] for r in ROWS], dtype=float)
rights = np.array([r[2] for r in ROWS], dtype=float)

mask = np.zeros((H, W), dtype=np.float32)
for y in range(720, H):
    if y <= ys[0]:
        continue
    i = int(np.searchsorted(ys, y, side="right")) - 1
    i = min(i, len(ys) - 2)
    t = (y - ys[i]) / max(1e-6, ys[i + 1] - ys[i])
    l = lefts[i] + (lefts[i + 1] - lefts[i]) * t
    r = rights[i] + (rights[i + 1] - rights[i]) * t
    mask[y, :] = (xx[y] >= l) & (xx[y] <= r)

# 草帽顶用椭圆收口，避免平顶；椭圆中心/半径按原图草帽顶实测收紧。
cap = ((xx - 168) / 66) ** 2 + ((yy - 752) / 24) ** 2 <= 1
mask *= ((yy >= 748) | cap).astype(np.float32)

# 羽化边缘
alpha_img = Image.fromarray((mask * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(1.6))
alpha = np.asarray(alpha_img).astype(np.float32) / 255.0
alpha[alpha < 0.05] = 0

# 裁到外接框
ys2, xs2 = np.where(alpha > 0.02)
x0, x1 = max(0, xs2.min() - 5), min(W, xs2.max() + 6)
y0, y1 = max(0, ys2.min() - 5), min(H, ys2.max() + 6)

out_rgb = np.asarray(img)[y0:y1, x0:x1]
out_a = (alpha[y0:y1, x0:x1] * 255).astype(np.uint8)
out = Image.fromarray(out_rgb, "RGB").convert("RGBA")
out.putalpha(Image.fromarray(out_a, "L"))
out.save(OUT)
print(f"saved {OUT} size={out.size} bbox=({x0},{y0})-({x1},{y1})")
