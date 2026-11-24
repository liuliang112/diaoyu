"""
从原首页设计稿精确裁出 UI 区域，生成带羽化边缘的透明 PNG。
用于让首页改用与水面相同的场景渲染（新背景+新人物），UI 仍保持原设计稿美术。
坐标基于设计稿 1122x1920，与 game.js 的 homePoint 映射一致。
"""
from PIL import Image
import numpy as np

SRC = "public/res/textures/bg/bg_home_design.jpg"
OUT_DIR = "public/res/textures/ui"
im = Image.open(SRC).convert("RGBA")

# 三块 UI 区域 (left, top, right, bottom)，紧贴 UI 外缘，尽量少带背景。
REGIONS = {
    "home_ui_top":    (60, 96, 1070, 286),    # 标题 + 金币卡 + 关卡卡
    "home_ui_right":  (884, 292, 1074, 574),  # 右侧三个圆形入口（图鉴/商店/渔场）
    "home_ui_bottom": (118, 1500, 1050, 1724),# 开始钓鱼主按钮
}

FEATHER = 7  # 边缘羽化像素

for name, box in REGIONS.items():
    crop = im.crop(box)
    w, h = crop.size
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.minimum.reduce([xx, yy, w - 1 - xx, h - 1 - yy]).astype(float)
    alpha = np.clip(d / FEATHER, 0, 1)
    alpha = (alpha * 255).astype(np.uint8)
    crop.putalpha(Image.fromarray(alpha, "L"))
    out = f"{OUT_DIR}/{name}.png"
    crop.save(out)
    print("saved", out, (w, h), "box", box)
