#!/usr/bin/env python3
"""从 bg_sunset.jpg 沿真实轮廓抠出「钓鱼人+船」。

用精确多边形描边（不是逐行矩形填充），把草帽两侧、手臂、船舷上方这些
凹陷处的水面挖掉；水彩柔和边缘用羽化处理。人物像素完全保留原图。
"""
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

SRC = "public/res/textures/bg/bg_sunset.jpg"
OUT = "public/res/textures/bg/angler.png"

img = Image.open(SRC).convert("RGB")
W, H = img.size

# 沿人物+船真实外轮廓顺时针描点（原图坐标，取自 50px 网格放大图）。
# 宁可略微贴紧人物，也不把水面带进来——多带水面在全景上会出现明显色块。
POLY = [
    (170, 726),  # 草帽顶
    (245, 740), (280, 765),  # 草帽右上、右端
    (258, 800), (240, 825),  # 草帽右下、头发右上
    (246, 858), (238, 878),  # 脸右（鼻）、脸颊
    (205, 892),              # 下巴
    (222, 902), (214, 928),  # 衣领右、肩
    (250, 938), (290, 945), (312, 953),  # 手臂上缘、手
    (365, 935), (420, 898),  # 船舷上缘（斜线，挖掉上方水面）
    (440, 858), (463, 862), (449, 925),  # 船头竖板（右缘收紧，去掉尖端水面残留）
    (462, 980), (440, 1045), (415, 1100),  # 船身外侧
    (395, 1133), (0, 1133),  # 船底贴底
    (0, 995), (70, 966),  # 船尾、左船舷
    (100, 1002), (120, 945),  # T恤左下角、T恤左肩
    (140, 905), (110, 882),  # 脖子左、头发左
    (75, 886), (58, 872), (64, 815), (95, 760),  # 草帽左下、左端、左缘、左上
]

mask = Image.new("L", (W, H), 0)
d = ImageDraw.Draw(mask)
d.polygon(POLY, fill=255)
# 羽化边缘，抗锯齿
mask = mask.filter(ImageFilter.GaussianBlur(1.4))
alpha = np.asarray(mask)

# 裁到有效内容框
ys, xs = np.where(alpha > 6)
x0, x1 = max(0, xs.min() - 6), min(W, xs.max() + 7)
y0, y1 = max(0, ys.min() - 6), min(H, ys.max() + 7)

rgb = np.asarray(img)[y0:y1, x0:x1]
a = alpha[y0:y1, x0:x1]
out = Image.fromarray(rgb, "RGB").convert("RGBA")
out.putalpha(Image.fromarray(a.astype(np.uint8), "L"))
out.save(OUT)

# 手握点与脸中心在抠图内的归一化位置（供 presentation.js 锚点使用）
hand_x, hand_y = 300, 952
face_x, face_y = 196, 846
print(f"saved {OUT} size={out.size} bbox=({x0},{y0})-({x1},{y1})")
print(f"hand_norm=({(hand_x-x0)/(x1-x0):.3f},{(hand_y-y0)/(y1-y0):.3f})")
print(f"face_norm=({(face_x-x0)/(x1-x0):.3f},{(face_y-y0)/(y1-y0):.3f})")

# 合成到纯色背景供检查
chk = Image.new("RGBA", out.size, (30, 110, 150, 255))
chk.alpha_composite(out)
chk.convert("RGB").save("/tmp/angler_precise_check.png")
