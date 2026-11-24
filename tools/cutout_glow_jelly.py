"""
从棋盘格背景的写实发光水母生成三个透明素材：
  jellyfish(粉) / crownjelly(蓝紫) / glowjelly(青蓝)
棋盘格用 HSV 低饱和高亮 + 四角 flood fill 去掉（ ImageGen 把棋盘画进 RGB ）。
半透明水母：alpha 既要保住伞盖通透感，也要让细触须不断。
"""
import cv2
import numpy as np
from PIL import Image, ImageFilter
from pathlib import Path

SRC = "generated-images/A_single_realistic_bioluminesc_2026-11-23T14-17-10.png"
OUT = Path("public/res/textures/creatures")

img = cv2.imread(SRC)
H, W = img.shape[:2]
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
# 棋盘格：低饱和高亮（近白与浅灰）
# 棋盘格两色：近白(≈251)与浅灰(≈175)，都是极低饱和的中性灰白。
# 水母偏粉/青，饱和略高(>20)，用低饱和阈值区分。
bg_seed = ((hsv[:, :, 1] < 18) & (hsv[:, :, 2] > 150)).astype(np.uint8)
for seed in [(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1),
             (W // 2, 0), (W // 2, H - 1), (0, H // 2), (W - 1, H // 2)]:
    if bg_seed[seed[1], seed[0]]:
        cv2.floodFill(bg_seed, None, seed, 2)

# 棋盘格像素（包括水母内部半透明空隙里的）一律透明，避免体内嵌着格子。
# bg_seed: 0=非棋盘(前景), 1=棋盘, 2=连通边缘的棋盘
fg = (bg_seed == 0).astype(np.uint8)
# 细触须做很小的闭运算连上，不做最大连通域（触须本就分散）。
n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, 8)
# 触须可能与伞盖分离成多块，取所有面积 > 12 的连通域（保住细须）
keep = np.zeros_like(fg)
for i in range(1, n):
    if stats[i, cv2.CC_STAT_AREA] > 12:
        keep[labels == i] = 1
fg = keep
alpha = cv2.GaussianBlur(fg * 255, (3, 3), 0.6).astype(np.uint8)
rgba = cv2.cvtColor(img, cv2.COLOR_BGR2RGBA)
rgba[:, :, 3] = alpha

ys, xs = np.where(alpha > 8)
crop = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
print("bbox", (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())),
      "crop", crop.shape[:2], "components kept", int(keep.sum() > 0))


def save_variant(arr, name, hue_shift=0, sat_scale=1.0):
    bgr = cv2.cvtColor(arr[:, :, :3], cv2.COLOR_RGB2BGR)
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV).astype(np.int16)
    if hue_shift:
        hsv[:, :, 0] = (hsv[:, :, 0] + hue_shift) % 180
    hsv[:, :, 1] = np.clip(hsv[:, :, 1] * sat_scale, 0, 255).astype(np.uint8)
    hsv[:, :, 0] = hsv[:, :, 0].astype(np.uint8)
    out = cv2.cvtColor(cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR), cv2.COLOR_BGR2RGB)
    rgba_out = np.dstack([out, arr[:, :, 3]])
    ch, cw = rgba_out.shape[:2]
    scale = min((512 - 20) / cw, (512 - 20) / ch)
    nw, nh = int(cw * scale), int(ch * scale)
    resized = cv2.resize(rgba_out, (nw, nh), interpolation=cv2.INTER_AREA)
    canvas = np.zeros((512, 512, 4), np.uint8)
    ox, oy = (512 - nw) // 2, (512 - nh) // 2
    canvas[oy:oy + nh, ox:ox + nw] = resized
    cv2.imwrite(str(OUT / f"{name}.png"), cv2.cvtColor(canvas, cv2.COLOR_RGBA2BGRA))
    Image.fromarray(canvas).filter(ImageFilter.GaussianBlur(6)).save(str(OUT / f"{name}_blur.png"))
    print("saved", name, (cw, ch), "->", (nw, nh))


# 原图偏粉，作为 jellyfish；蓝紫给 crownjelly（稀有）；青蓝给 glowjelly（稀有）。
save_variant(crop, "jellyfish", hue_shift=0)
save_variant(crop, "crownjelly", hue_shift=-14, sat_scale=1.15)
save_variant(crop, "glowjelly", hue_shift=34, sat_scale=1.2)

# 检查图：深蓝底
chk = Image.new("RGBA", Image.fromarray(rgba).size, (30, 70, 120, 255))
chk.alpha_composite(Image.fromarray(rgba))
chk.convert("RGB").save("output/glow_jelly_check.png")
print("检查图 output/glow_jelly_check.png")
