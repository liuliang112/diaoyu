"""
用 OpenCV GrabCut 从原落日图精确抠出草帽男孩+木船。
目标：保留原图精致水彩画风（与首页同一个角色），彻底去掉草帽后面的青绿水面残影。
依赖：opencv-python-headless、numpy、PIL
"""
import cv2
import numpy as np
from PIL import Image

SRC = "public/res/textures/bg/bg_sunset.jpg"
OUT = "public/res/textures/bg/angler.png"

img_bgr = cv2.imread(SRC)
H, W = img_bgr.shape[:2]

# 人物+船整体 bbox（原图坐标）。人物在左下，船贴底边和左边。
# 先用稍大的矩形包住，GrabCut 在矩形内学习前景/背景 GMM。
rect = (0, 700, 540, H - 700)  # x, y, w, h

mask = np.zeros((H, W), np.uint8)  # 初始全 GC_BGD
bgd = np.zeros((1, 65), np.float64)
fgd = np.zeros((1, 65), np.float64)

cv2.grabCut(img_bgr, mask, rect, bgd, fgd, 8, cv2.GC_INIT_WITH_RECT)

# 前景 = GC_FGD(1) 或 GC_PR_FGD(3)
fg = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 1, 0).astype(np.uint8)

# 只保留与"人物核心种子"连通的最大连通域，去掉零散水面块
n, labels, stats, cents = cv2.connectedComponentsWithStats(fg, 8)
if n > 1:
    # 种子点：人物身体中部（原图约 x=170,y=950）
    sy, sx = 950, 170
    seed_label = labels[sy, sx]
    if seed_label == 0:
        # 退化时取面积最大且非背景的连通域
        areas = stats[1:, cv2.CC_STAT_AREA]
        seed_label = 1 + int(np.argmax(areas))
    keep = np.zeros_like(fg)
    keep[labels == seed_label] = 1
    fg = keep

# 形态学：轻微闭运算填补针孔，开运算去掉细碎噪声
k = np.ones((3, 3), np.uint8)
fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, k, iterations=1)
fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, k, iterations=1)

# 羽化边缘（抗锯齿）
alpha = cv2.GaussianBlur(fg * 255, (3, 3), 0.6).astype(np.uint8)

rgba = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGBA)
rgba[:, :, 3] = alpha

# 裁到有效框
ys, xs = np.where(alpha > 8)
x0, x1 = max(0, xs.min() - 4), min(W, xs.max() + 5)
y0, y1 = max(0, ys.min() - 4), min(H, ys.max() + 5)
rgba = rgba[y0:y1, x0:x1]

Image.fromarray(rgba).save(OUT)
print("saved", OUT, "size", (x1 - x0, y1 - y0), "bbox", (x0, y0, x1, y1))

# 合成检查图（品红背景）
pil = Image.fromarray(rgba)
bg = Image.new("RGBA", pil.size, (255, 0, 255, 255))
bg.alpha_composite(pil)
bg.convert("RGB").save("/tmp/angler_grabcut_check.png")
# 蓝绿背景
bg2 = Image.new("RGBA", pil.size, (40, 120, 160, 255))
bg2.alpha_composite(pil)
bg2.convert("RGB").save("/tmp/angler_grabcut_check2.png")
