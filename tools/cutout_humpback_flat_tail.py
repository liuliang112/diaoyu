"""
把 AI 重画的「尾巴水平展开」座头鲸处理成透明素材：
- 从四角 flood fill 去掉棋盘格背景（近白 / 浅灰）
- 取最大连通域，顺带去掉右下角 AI 水印（独立小块）
- 裁剪并缩放到原 swim_humpback.png 的尺寸
输出 public/res/textures/creatures/swim_humpback.png
"""
import cv2
import numpy as np
from PIL import Image

SRC = "generated-images/Recreate_this_exact_same_hand__2026-11-23T13-55-56.png"
OUT = "public/res/textures/creatures/swim_humpback.png"
REF = "public/res/textures/creatures/swim_humpback.png"

ref_w, ref_h = Image.open(REF).size

img = cv2.imread(SRC)
H, W = img.shape[:2]

hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
# 棋盘格：低饱和、高亮度
bg_seed = ((hsv[:, :, 1] < 30) & (hsv[:, :, 2] > 200)).astype(np.uint8)
for seed in [(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1),
             (W // 2, 0), (W // 2, H - 1), (0, H // 2), (W - 1, H // 2)]:
    if bg_seed[seed[1], seed[0]]:
        cv2.floodFill(bg_seed, None, seed, 2)

fg = (bg_seed != 2).astype(np.uint8)
k = np.ones((5, 5), np.uint8)
fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, k, iterations=1)

# 最大连通域 = 鲸鱼本体；水印是分离的小块，会被过滤掉
n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, 8)
idx = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
fg = (labels == idx).astype(np.uint8)

# 填内部小孔
holes = fg.copy()
cv2.floodFill(holes, None, (0, 0), 1)
fg = np.where(holes == 0, 1, fg).astype(np.uint8)

alpha = cv2.GaussianBlur(fg * 255, (3, 3), 0.6).astype(np.uint8)
rgba = cv2.cvtColor(img, cv2.COLOR_BGR2RGBA)
rgba[:, :, 3] = alpha

ys, xs = np.where(alpha > 8)
x0, x1 = max(0, xs.min() - 4), min(W, xs.max() + 5)
y0, y1 = max(0, ys.min() - 4), min(H, ys.max() + 5)
crop = rgba[y0:y1, x0:x1]

# 等比缩放并居中到参考尺寸
ch, cw = crop.shape[:2]
scale = min(ref_w / cw, ref_h / ch)
nw, nh = max(1, int(cw * scale)), max(1, int(ch * scale))
resized = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_AREA)
canvas = np.zeros((ref_h, ref_w, 4), np.uint8)
ox, oy = (ref_w - nw) // 2, (ref_h - nh) // 2
canvas[oy:oy + nh, ox:ox + nw] = resized

cv2.imwrite(OUT, cv2.cvtColor(canvas, cv2.COLOR_RGBA2BGRA))
print("saved", OUT, "size", (ref_w, ref_h), "bbox", (x0, y0, x1, y1),
      "components", n, "largest", int(stats[idx, cv2.CC_STAT_AREA]))

# 检查图：蓝色底、品红底
pim = Image.fromarray(canvas)
for color, name in [((40, 130, 175, 255), "output/humpback_flat_tail_blue.png"),
                    ((255, 0, 255, 255), "output/humpback_flat_tail_magenta.png")]:
    c = Image.new("RGBA", pim.size, color)
    c.alpha_composite(pim)
    c.convert("RGB").save(name)
print("检查图已输出")
