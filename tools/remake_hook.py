"""把 AI 生成的重型鱼钩处理成项目可直接使用的透明贴图。

生成图带棋盘格背景与右下角水印；这里按近中性亮色连通域去掉背景，
裁到钩子实际包围盒后等比缩放成 214x291 的竖版贴图。
锚点（挂线环/钩尖）会随构图一起缩放，game.js 使用 HOOK_EYE / HOOK_TIP 常量。
"""
import cv2
import numpy as np
from PIL import Image

SRC = "/Users/liuliang/diaoyu/generated-images/Redesign_this_fishing_hook_int_2026-11-28T10-15-07.png"
DST = "/Users/liuliang/diaoyu/public/res/textures/item/hook.png"
W, H = 214, 291

src = cv2.imread(SRC, cv2.IMREAD_COLOR)
rgb = cv2.cvtColor(src, cv2.COLOR_BGR2RGB)
mx = rgb.max(axis=2).astype(np.int16)
mn = rgb.min(axis=2).astype(np.int16)
# 棋盘格、透明占位和水印都是近中性亮色；金属高光带暖色/冷色偏差，不会误删。
candidate = ((mx - mn) < 26) & (mx > 178)
n, labels, stats, _ = cv2.connectedComponentsWithStats(candidate.astype(np.uint8), 8)
bg = np.zeros(candidate.shape, dtype=bool)
for i in range(1, n):
    x, y, w, h, area = stats[i]
    touches = x == 0 or y == 0 or x + w == src.shape[1] or y + h == src.shape[0]
    if touches or area > 8000:
        bg |= labels == i

alpha = np.where(bg, 0, 255).astype(np.uint8)
alpha = cv2.erode(alpha, np.ones((3, 3), np.uint8), iterations=1)
alpha = cv2.GaussianBlur(alpha, (3, 3), 0.6)
rgba = np.dstack([rgb, alpha])

# 裁到实际钩子的不透明区域，保留少量留白，再等比缩放到目标竖版。
ys, xs = np.where(alpha > 24)
x0, x1 = max(0, xs.min() - 12), min(src.shape[1], xs.max() + 13)
y0, y1 = max(0, ys.min() - 12), min(src.shape[0], ys.max() + 13)
crop = rgba[y0:y1, x0:x1]
scale = min(W / crop.shape[1], H / crop.shape[0])
nw, nh = round(crop.shape[1] * scale), round(crop.shape[0] * scale)
resized = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_AREA)
out = np.zeros((H, W, 4), dtype=np.uint8)
ox, oy = (W - nw) // 2, (H - nh) // 2
out[oy:oy + nh, ox:ox + nw] = resized
Image.fromarray(out, "RGBA").save(DST)

def project(p):
    return ((p[0] - x0) * scale + ox) / W, ((p[1] - y0) * scale + oy) / H

print("saved", DST)
print("crop", (x0, y0, x1, y1), "scale", round(scale, 4), "offset", (ox, oy))
print("eye", tuple(round(v, 3) for v in project((740, 155))))
print("tip", tuple(round(v, 3) for v in project((350, 450))))
