"""从中景楼船原图里抠出船体（深色剪影），倒影交给渲染层生成。

原图是一张带天空/海面的完整场景图，船是深色剪影、背景是暖橙黄昏。
用 GrabCut 分离：rect 框住船体，四角/天空标确定背景，桅杆顶与飞檐标确定前景。
灯笼亮点用原色按亮度叠加回抠出的船体，保留暖光氛围。
"""
import cv2
import numpy as np

SRC = "generated-images/A_single_traditional_Chinese_p_2026-11-23T16-39-36.png"
OUT = "public/res/textures/bg/houseboat.png"

img = cv2.imread(SRC)  # BGR
h, w = img.shape[:2]

# ROI：船体集中在 x 500..1260, y 220..730（原图 1536x1024）
x0, y0, x1, y1 = 470, 200, 1280, 760
roi = img[y0:y1, x0:x1].copy()
rh, rw = roi.shape[:2]

mask = np.zeros((rh, rw), np.uint8)
bgd = np.zeros((1, 65), np.float64)
fgd = np.zeros((1, 65), np.float64)
# 船体在 ROI 内的矩形：x 40..720, y 30..520（桅杆顶到船底，避开下方大面积海面）
rect = (35, 25, 700, 505)
cv2.grabCut(roi, mask, rect, bgd, fgd, 8, cv2.GC_INIT_WITH_RECT)

# sure background：ROI 顶部天空、底部海面、左右边缘
mask[:15, :] = cv2.GC_BGD
mask[rh - 25:, :] = cv2.GC_BGD
mask[:, :12] = cv2.GC_BGD
mask[:, rw - 12:] = cv2.GC_BGD
# 再次迭代收紧
cv2.grabCut(roi, mask, None, bgd, fgd, 5, cv2.GC_INIT_WITH_MASK)

fg = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 1, 0).astype(np.uint8)

# 形态学：去掉孤立噪点、填小洞
kernel = np.ones((3, 3), np.uint8)
fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, kernel, iterations=1)
fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, kernel, iterations=2)

# 只保留最大连通域（船体），去掉零散云块
n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, 8)
if n > 1:
    big = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
    fg = (labels == big).astype(np.uint8)

# alpha：GrabCut 硬边偏锯齿，做轻微羽化
alpha = cv2.GaussianBlur(fg.astype(np.float32), (3, 3), 0.6)

# 颜色：船体原本是深色剪影，保留原色即可（暖光边缘已在原图里）。
# 灯笼高光：在前景内、亮度偏高的暖色像素额外提亮一点，避免抠图后灯笼发闷。
bgr = roi.astype(np.float32)
lum = bgr.max(axis=2)
warm = (bgr[:, :, 2] - bgr[:, :, 0])  # R - B，暖色
lantern = fg * np.clip((lum - 92) / 70, 0, 1) * np.clip(warm / 30, 0, 1)
bgr += lantern[:, :, None] * np.array([6, 22, 40], np.float32)  # BGR：加暖黄
bgr = np.clip(bgr, 0, 255)

rgba = np.dstack([bgr, alpha * 255]).astype(np.uint8)

# 裁到前景 bbox 并留一点边距
ys, xs = np.where(fg > 0)
pad = 6
bx0, bx1 = max(0, xs.min() - pad), min(rw, xs.max() + 1 + pad)
by0, by1 = max(0, ys.min() - pad), min(rh, ys.max() + 1 + pad)
rgba = rgba[by0:by1, bx0:bx1]

cv2.imwrite(OUT, rgba)
print("saved", OUT, rgba.shape, "alpha mean", round(float((rgba[:, :, 3] / 255).mean()), 3))

# 检查图：蓝底 + 黑底
from PIL import Image
chk = Image.new("RGB", (rgba.shape[1] * 2, rgba.shape[0]))
for i, bgc in enumerate([(18, 46, 92), (10, 10, 10)]):
    base = Image.new("RGB", (rgba.shape[1], rgba.shape[0]), bgc)
    pil = Image.fromarray(cv2.cvtColor(rgba, cv2.COLOR_BGRA2RGBA))
    base.paste(pil, (0, 0), pil)
    chk.paste(base, (i * rgba.shape[1], 0))
chk.thumbnail((1100, 700))
chk.save("output/_houseboat_cutout_check.png")
print("saved check")
