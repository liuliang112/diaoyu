"""
由水平尾巴的 swim_humpback.png 生成 512x512 的图鉴静态图 humpback.png
及其模糊版 humpback_blur.png，保证图鉴与场景里的座头鲸姿态一致（尾巴水平）。
"""
import cv2
import numpy as np
from PIL import Image, ImageFilter

SRC = "generated-images/Recreate_this_exact_same_hand__2026-11-23T13-55-56.png"
OUT = "public/res/textures/creatures/humpback.png"
OUT_BLUR = "public/res/textures/creatures/humpback_blur.png"
SIZE = 512

img = cv2.imread(SRC)
H, W = img.shape[:2]
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
bg_seed = ((hsv[:, :, 1] < 30) & (hsv[:, :, 2] > 200)).astype(np.uint8)
for seed in [(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1),
             (W // 2, 0), (W // 2, H - 1), (0, H // 2), (W - 1, H // 2)]:
    if bg_seed[seed[1], seed[0]]:
        cv2.floodFill(bg_seed, None, seed, 2)

fg = (bg_seed != 2).astype(np.uint8)
fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8), iterations=1)
n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, 8)
idx = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
fg = (labels == idx).astype(np.uint8)
holes = fg.copy()
cv2.floodFill(holes, None, (0, 0), 1)
fg = np.where(holes == 0, 1, fg).astype(np.uint8)

alpha = cv2.GaussianBlur(fg * 255, (3, 3), 0.6).astype(np.uint8)
rgba = cv2.cvtColor(img, cv2.COLOR_BGR2RGBA)
rgba[:, :, 3] = alpha
ys, xs = np.where(alpha > 8)
crop = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]

# 等比放进 512 方图
ch, cw = crop.shape[:2]
scale = min((SIZE - 16) / cw, (SIZE - 16) / ch)
nw, nh = int(cw * scale), int(ch * scale)
resized = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_AREA)
canvas = np.zeros((SIZE, SIZE, 4), np.uint8)
ox, oy = (SIZE - nw) // 2, (SIZE - nh) // 2
canvas[oy:oy + nh, ox:ox + nw] = resized

cv2.imwrite(OUT, cv2.cvtColor(canvas, cv2.COLOR_RGBA2BGRA))

# 模糊版：对 RGB 高斯模糊，alpha 同比例羽化（原 blur 图用于选中态背景）
pim = Image.fromarray(canvas)
blurred = pim.filter(ImageFilter.GaussianBlur(6))
blurred.save(OUT_BLUR)
print("saved", OUT, OUT_BLUR, "crop", (cw, ch), "scaled", (nw, nh))
