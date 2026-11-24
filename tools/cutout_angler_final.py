"""
从原图 bg_sunset.jpg 精确抠出草帽男孩+木船（与首页同一角色、同一水彩画风）。

结合两种方法的优点：
  - GrabCut：草帽弧线、人物边缘精确，能去掉草帽后方的青绿水面残影；
    但船与水面颜色接近，船周围会混入水面。
  - 精确多边形：限定「人物+船」外轮廓，能裁掉 GrabCut 混入的船周水面。
最终 alpha = GrabCut 前景 ∩ 精确多边形，再羽化。

只用原图像素，人物一个像素不改 —— 画风与首页 100% 一致。
依赖：opencv-python-headless、numpy、PIL
"""
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = "public/res/textures/bg/bg_sunset.jpg"
OUT = "public/res/textures/bg/angler.png"

img_bgr = cv2.imread(SRC)
H, W = img_bgr.shape[:2]
img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)

# ---- 1) 精确多边形外轮廓（定义前景候选区域）----
POLY = [
    (170, 726),
    (245, 740), (280, 765),
    (258, 800), (240, 825),
    (246, 858), (238, 878),
    (205, 892),
    (222, 902), (214, 928),
    (250, 938), (290, 945), (312, 953),
    (365, 935), (420, 898),
    (440, 858), (463, 862), (449, 925),
    (462, 980), (440, 1045), (415, 1100),
    (395, 1133), (0, 1133),
    (0, 995), (70, 966),
    (100, 1002), (120, 945),
    (140, 905), (110, 882),
    (75, 886), (58, 872), (64, 815), (95, 760),
]
poly_img = Image.new("L", (W, H), 0)
ImageDraw.Draw(poly_img).polygon(POLY, fill=255)
poly = (np.asarray(poly_img) > 0).astype(np.uint8)

# ---- 2) GrabCut mask 模式：多边形外=确定背景，多边形内=可能前景 ----
# mask: 0=GC_BGD, 2=GC_PR_BGD, 3=GC_PR_FGD, 1=GC_FGD
gc_mask = np.full((H, W), cv2.GC_BGD, np.uint8)
gc_mask[poly > 0] = cv2.GC_PR_FGD
# 明确前景种子（人物核心，确保不被当成背景）：帽子、脸、衣服、手、船体
for (cx, cy) in [(160, 780), (200, 850), (170, 960), (290, 950), (300, 1030), (200, 1080)]:
    cv2.circle(gc_mask, (cx, cy), 14, cv2.GC_FGD, -1)
bgd = np.zeros((1, 65), np.float64)
fgd = np.zeros((1, 65), np.float64)
cv2.grabCut(img_bgr, gc_mask, None, bgd, fgd, 8, cv2.GC_INIT_WITH_MASK)
fg = np.where((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 1, 0).astype(np.uint8)

# 只保留与人物身体种子连通的最大连通域，去掉零散水面碎块
n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, 8)
if n > 1:
    seed = labels[950, 170]
    if seed == 0:
        seed = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    keep = np.zeros_like(fg)
    keep[labels == seed] = 1
    fg = keep

# ---- 3) 多边形硬约束 + 形态学 + 羽化 ----
final = (fg & poly).astype(np.uint8)
k = np.ones((3, 3), np.uint8)
final = cv2.morphologyEx(final, cv2.MORPH_CLOSE, k, iterations=1)
alpha = cv2.GaussianBlur(final * 255, (3, 3), 0.6)

rgba = np.dstack([img_rgb, alpha.astype(np.uint8)])

ys, xs = np.where(alpha > 8)
x0, x1 = max(0, xs.min() - 4), min(W, xs.max() + 5)
y0, y1 = max(0, ys.min() - 4), min(H, ys.max() + 5)
rgba = rgba[y0:y1, x0:x1]
Image.fromarray(rgba).save(OUT)

# 锚点（原图坐标）：手握点、脸中心
hand_x, hand_y = 300, 952
face_x, face_y = 196, 846
print("saved", OUT, "size", (x1 - x0, y1 - y0), "bbox", (x0, y0, x1, y1))
print("hand_norm=(%.3f,%.3f)" % ((hand_x - x0) / (x1 - x0), (hand_y - y0) / (y1 - y0)))
print("face_norm=(%.3f,%.3f)" % ((face_x - x0) / (x1 - x0), (face_y - y0) / (y1 - y0)))

pil = Image.fromarray(rgba)
for name, color in [("check", (255, 0, 255, 255)), ("check2", (40, 120, 160, 255))]:
    bg = Image.new("RGBA", pil.size, color)
    bg.alpha_composite(pil)
    bg.convert("RGB").save("/tmp/angler_final_%s.png" % name)
