"""
按真实品种分别抠图：海月水母/冠水母/发光水母。
三张源图都是「暖灰渐变背景 + 冷色发光水母」，右下角有 AI 水印。
用 GrabCut rect 框住主体（避开水印），alpha 用亮度柔化保住半透明伞盖与细触须，
再各自居中缩放到 512×512，并生成 blur 版。
"""
import cv2
import numpy as np
from PIL import Image, ImageFilter
from pathlib import Path

OUT = Path("public/res/textures/creatures")

# rect: (x, y, w, h) —— 框住水母主体且不含右下水印
SPECIES = {
    "jellyfish": ("generated-images/A_single_photorealistic_biolum_2026-11-23T14-51-25.png", (150, 55, 730, 920)),
    "crownjelly": ("generated-images/A_single_photorealistic_biolum_2026-11-23T14-51-40.png", (230, 50, 580, 900)),
    "glowjelly": ("generated-images/A_single_photorealistic_biolum_2026-11-23T14-51-53.png", (210, 80, 620, 910)),
}


def cutout(src, rect, name):
    img = cv2.imread(src)
    H, W = img.shape[:2]
    mask = np.zeros((H, W), np.uint8)
    bgd = np.zeros((1, 65), np.float64)
    fgd = np.zeros((1, 65), np.float64)
    cv2.grabCut(img, mask, rect, bgd, fgd, 8, cv2.GC_INIT_WITH_RECT)
    fg = ((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)).astype(np.uint8)
    # 排除右下水印（rect 已避开，这里兜底）
    fg[int(H * 0.93):, int(W * 0.84):] = 0

    # GrabCut 会把背景光晕也判成前景 → 用颜色联合判定把背景压掉。
    # 背景：暖色低饱和暗色(H≈8-20, V<95)；水母：冷色/粉色/高饱和/高亮。
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    hue, sat, val = hsv[:, :, 0].astype(np.int16), hsv[:, :, 1], hsv[:, :, 2]
    if name == "crownjelly":
        # 冠水母本体是深红/紫红（高饱和红或冷紫），背景暖灰低饱和。
        keep = (sat > 70) | (val > 110)
    else:
        bright = val > 120                                   # 高亮的白伞盖/发光
        cool_or_pink = (hue > 85) | ((hue < 20) & (sat > 120))  # 冷色或高饱和粉红
        keep = bright | cool_or_pink
    # 仅在 GrabCut 前景内收窄：暖灰背景一律去掉，除非它高亮/偏冷偏粉。
    fg = ((fg > 0) & keep).astype(np.uint8)

    # 保留最大连通域（水母本体），去掉零星噪点
    n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, 8)
    if n > 1:
        idx = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        fg = (labels == idx).astype(np.uint8)
    # 半透明发光体：用亮度做柔和 alpha。游戏水下背景偏亮，alpha 下限太低会
    # 让伞盖几乎透明、细节丢失糊成一坨 —— 下限提到 0.5 保住纹理和触须的可读性。
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    soft = np.clip((gray - 26) / 44, 0.5, 1) * 255
    alpha = cv2.GaussianBlur((fg * soft).astype(np.uint8), (3, 3), 0.7)
    rgba = cv2.cvtColor(img, cv2.COLOR_BGR2RGBA)
    rgba[:, :, 3] = alpha
    ys, xs = np.where(alpha > 8)
    crop = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    return rgba, crop, (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max()))


def add_edge_and_sharpen(arr):
    """给半透明水母加一圈极细暗边 + 轻度锐化，让它在明亮水下也有清晰轮廓。"""
    alpha = arr[:, :, 3].astype(np.float32) / 255.0
    # 边缘带：alpha 在 0.12~0.6 的一圈（物体轮廓），叠一层柔和深色描边。
    band = np.clip((alpha - 0.10) / 0.45, 0, 1) * np.clip((0.72 - alpha) / 0.42, 0, 1)
    band = np.clip(band, 0, 1)
    # 描边颜色取各品种的暗色（冷紫/暗红/深蓝），强度克制。
    ink = np.array([38, 30, 58], np.float32)  # 深紫灰
    rgb = arr[:, :, :3].astype(np.float32)
    blend = (band * 0.55)[:, :, None]
    rgb = rgb * (1 - blend) + ink[None, None, :] * blend
    out = arr.copy()
    out[:, :, :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    # 轻度锐化 RGB（保住伞盖纹理和细触须），alpha 不动以免边缘锯齿。
    sharp = cv2.detailEnhance(cv2.cvtColor(out[:, :, :3], cv2.COLOR_RGB2BGR),
                              sigma_s=10, sigma_r=0.15)
    out[:, :, :3] = cv2.cvtColor(sharp, cv2.COLOR_BGR2RGB)
    return out


def save_512(arr, name):
    ch, cw = arr.shape[:2]
    scale = min((512 - 16) / cw, (512 - 16) / ch)
    nw, nh = int(cw * scale), int(ch * scale)
    resized = cv2.resize(arr, (nw, nh), interpolation=cv2.INTER_AREA)
    canvas = np.zeros((512, 512, 4), np.uint8)
    ox, oy = (512 - nw) // 2, (512 - nh) // 2
    canvas[oy:oy + nh, ox:ox + nw] = resized
    final = add_edge_and_sharpen(canvas)
    cv2.imwrite(str(OUT / f"{name}.png"), cv2.cvtColor(final, cv2.COLOR_RGBA2BGRA))
    Image.fromarray(final).filter(ImageFilter.GaussianBlur(5)).save(str(OUT / f"{name}_blur.png"))


checks = []
labels = []
for name, (src, rect) in SPECIES.items():
    rgba, crop, bbox = cutout(src, rect, name)
    save_512(crop, name)
    print(name, "bbox", bbox, "crop", crop.shape[:2])
    checks.append(crop)
    labels.append(name)

# 拼一张检查图（深蓝底）
Hm = max(c.shape[0] for c in checks)
Wm = max(c.shape[1] for c in checks)
board = Image.new("RGBA", (Wm * 3, Hm), (24, 58, 96, 255))
for i, c in enumerate(checks):
    im = Image.fromarray(c)
    board.alpha_composite(im, (i * Wm + (Wm - c.shape[1]) // 2, (Hm - c.shape[0]) // 2))
board.convert("RGB").save("output/jelly_species_check.png")
print("检查图 output/jelly_species_check.png")
