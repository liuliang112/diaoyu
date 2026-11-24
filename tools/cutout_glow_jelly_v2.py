"""
方案B：从「深色背景发光水母」图抠图。
背景是暖灰渐变、水母冷色发光，对比强，用 GrabCut rect 框选主体保住半透明伞盖。
右下角有 AI 水印，rect 不框到它即可排除。
"""
import cv2
import numpy as np
from PIL import Image, ImageFilter
from pathlib import Path

SRC = "generated-images/A_single_photorealistic_biolum_2026-11-23T14-14-42.png"
OUT = Path("public/res/textures/creatures")

img = cv2.imread(SRC)
H, W = img.shape[:2]
# 水母主体大致 x:150..820, y:60..1010；右下水印在 x>880,y>950，不框进去。
rect = (140, 50, 700, 960)
mask = np.zeros((H, W), np.uint8)
bgd = np.zeros((1, 65), np.float64)
fgd = np.zeros((1, 65), np.float64)
cv2.grabCut(img, mask, rect, bgd, fgd, 8, cv2.GC_INIT_WITH_RECT)
fg = ((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)).astype(np.uint8)

# 去掉右下水印区域（rect 已排除，但保险）
fg[int(H * 0.93):, int(W * 0.85):] = 0

# 半透明发光体：用亮度做柔和 alpha，伞盖边缘渐隐
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
soft = np.clip((gray - 30) / 40, 0.25, 1) * 255
alpha = cv2.GaussianBlur((fg * soft).astype(np.uint8), (3, 3), 0.8).astype(np.uint8)
rgba = cv2.cvtColor(img, cv2.COLOR_BGR2RGBA)
rgba[:, :, 3] = alpha

ys, xs = np.where(alpha > 8)
crop = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
print("bbox", (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())), "crop", crop.shape[:2])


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
    print("saved", name)


save_variant(crop, "jellyfish", hue_shift=0)
save_variant(crop, "crownjelly", hue_shift=-14, sat_scale=1.15)
save_variant(crop, "glowjelly", hue_shift=34, sat_scale=1.2)

chk = Image.new("RGBA", Image.fromarray(rgba).size, (30, 70, 120, 255))
chk.alpha_composite(Image.fromarray(rgba))
chk.convert("RGB").save("output/glow_jelly_check_v2.png")
print("检查图 output/glow_jelly_check_v2.png")
