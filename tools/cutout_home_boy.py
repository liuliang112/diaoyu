"""
从 AI 生成图抠出「首页同款 Q 版男孩 + 完整木船」透明前景。
背景是生成的棋盘格（近白 255 与浅灰 223 交替），用 flood fill 从四角去掉。
输出 public/res/textures/bg/angler.png，供首页参考/水面共用前景。
"""
import cv2
import numpy as np
from PIL import Image

SRC = "generated-images/Using_the_reference_image_s_ex_2026-11-23T11-58-02.png"
OUT = "public/res/textures/bg/angler.png"

img = cv2.imread(SRC)
H, W = img.shape[:2]
f = img.astype(np.int16)

# 棋盘格两色：纯白 ~255 与浅灰 ~223，都是低饱和高亮的浅色。
# 判定背景：亮度高、饱和低（棋盘格），用 HSV 更稳。
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
# 低饱和 + 高亮度 = 棋盘格/白底
bg_seed = ((hsv[:, :, 1] < 26) & (hsv[:, :, 2] > 205)).astype(np.uint8)

# 从四角 flood fill，只连通边缘的浅色区域，避免误删船内的浅色木板高光
flood = np.zeros((H, W), np.uint8)
for seed in [(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1),
             (W // 2, 0), (W // 2, H - 1), (0, H // 2), (W - 1, H // 2)]:
    if bg_seed[seed[1], seed[0]]:
        cv2.floodFill(bg_seed, None, seed, 2)

# bg_seed: 0=非浅色(前景), 1=浅色但不连通边缘(船内高光), 2=连通边缘的棋盘格背景
bg = (bg_seed == 2).astype(np.uint8)
fg = 1 - bg

# 形态学：闭运算填小缝，取最大连通域（男孩+船一整块）
k = np.ones((5, 5), np.uint8)
fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, k, iterations=1)
n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, 8)
if n > 1:
    idx = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    fg = (labels == idx).astype(np.uint8)

# 填内部小孔（船舱暗部若被误判）
holes = fg.copy()
cv2.floodFill(holes, None, (0, 0), 1)
fg = np.where(holes == 0, 1, fg).astype(np.uint8)

alpha = cv2.GaussianBlur(fg * 255, (3, 3), 0.6).astype(np.uint8)
rgba = cv2.cvtColor(img, cv2.COLOR_BGR2RGBA)  # RGBA 顺序
rgba[:, :, 3] = alpha

ys, xs = np.where(alpha > 8)
x0, x1 = max(0, xs.min() - 3), min(W, xs.max() + 4)
y0, y1 = max(0, ys.min() - 3), min(H, ys.max() + 4)
rgba = rgba[y0:y1, x0:x1]
cv2.imwrite(OUT, cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA))
print("saved", OUT, "size", (x1 - x0, y1 - y0), "bbox", (x0, y0, x1, y1))

# 检查图：品红底
pim = Image.fromarray(rgba)
for color, name in [((255, 0, 255, 255), "/tmp/home_boy_magenta.png"),
                    ((40, 130, 175, 255), "/tmp/home_boy_blue.png")]:
    c = Image.new("RGBA", pim.size, color)
    c.alpha_composite(pim)
    c.convert("RGB").save(name)
print("检查图已输出")
