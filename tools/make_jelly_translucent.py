"""
重做三只水母素材：透明、发光、保留内部结构，不再有深灰描边。

旧脚本用 GrabCut 硬边缘 + alpha 下限 0.5 + 55% 深紫灰描边 + detailEnhance，
把原本通透的水母压成了灰度实心块。这里直接从暗背景把水母的「自发光」分离出来：

  1. 用图片左右边缘逐行估计深色渐变背景；
  2. 前景亮度 = 原图 - 背景，alpha 由亮度柔化得到（触手低 alpha、伞盖半透明）；
  3. RGB 只保留发光部分并适度增亮/提饱和，让水在伞盖后面透出来；
  4. 用 alpha 梯度加一圈极细的冷色亮边，而不是暗边；
  5. 按真实品种各自出图，哈希互异。
"""
import cv2
import numpy as np
from PIL import Image, ImageFilter
from pathlib import Path

OUT = Path("public/res/textures/creatures")
SPECIES = {
    # name: (源文件, 主发光色 RGB, 增亮系数)
    "jellyfish": ("generated-images/A_single_photorealistic_biolum_2026-11-23T14-51-25.png", (214, 176, 255), 1.32),
    "crownjelly": ("generated-images/A_single_photorealistic_biolum_2026-11-23T14-51-40.png", (255, 108, 160), 1.38),
    "glowjelly": ("generated-images/A_single_photorealistic_biolum_2026-11-23T14-51-53.png", (116, 224, 255), 1.34),
}


def estimate_bg(img):
    """左右边缘逐行取中值，估计暗色渐变背景（水母主体在中间，不会污染采样）。"""
    h, w = img.shape[:2]
    margin = max(8, int(w * 0.07))
    edge = np.concatenate([img[:, :margin], img[:, -margin:]], axis=1)
    row = np.median(edge, axis=1)                       # (h, 3)
    # 上下各取一小段平滑，避免行间噪点
    row = cv2.GaussianBlur(row.reshape(h, 1, 3).astype(np.float32), (1, 21), 0).reshape(h, 3)
    bg = np.repeat(row[:, None, :], w, axis=1)
    return bg


def cutout(src, glow_rgb, gain):
    img = cv2.imread(src).astype(np.float32)
    img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    h, w = img.shape[:2]
    bg = estimate_bg(img)

    # 只保留比背景亮的部分：背景渐暗的低频光晕自然消失，细触手也能留下。
    delta = np.clip(img - bg, 0, None)
    lum = delta.max(axis=2)

    # alpha：低亮度完全透明，中等亮度半透明，高亮伞盖也保留一点通透感。
    # 额外乘一道低亮度闸门，确保背景残留不会带 alpha 形成矩形灰纱。
    a = np.clip((lum - 13) / 96, 0, 1) ** 0.86
    a *= np.clip((lum - 26) / 38, 0, 1)
    a = cv2.GaussianBlur(a.astype(np.float32), (3, 3), 0.55)

    # 发光色：先取色相方向，再统一抬到"亮色"再上色。
    # 关键点：任何带 alpha 的像素都足够亮，source-over 到蓝色水面只会提亮，
    # 绝不会像以前那样用中低亮度的暗像素把背景压出一块灰方片。
    norm = delta / np.maximum(lum[:, :, None], 1)
    energy = 156 + 99 * np.clip(lum / 150, 0, 1)
    color = norm * energy[:, :, None]
    # 轻微朝品种主色偏一点，保证三只水母在亮蓝水下也有清晰色相。
    tint = np.array(glow_rgb, np.float32) / 255.0
    color = color * 0.88 + color * tint[None, None, :] * 0.12
    color = np.clip(color * gain, 0, 255)

    # 亮边：从 alpha 梯度取轮廓，加冷色高光而不是暗描边 —— 轮廓靠光勾勒。
    gx = cv2.Sobel(a, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(a, cv2.CV_32F, 0, 1, ksize=3)
    rim = np.clip(np.hypot(gx, gy) * 2.6, 0, 1) * np.clip(a * 2.2, 0, 1)
    rim *= (1 - np.clip(a, 0, 1) * 0.45)
    color = color * (1 - rim[:, :, None] * 0.30) + np.array(glow_rgb, np.float32) * (rim[:, :, None] * 0.30)
    a = np.clip(a + rim * 0.10, 0, 0.94)
    # 低于 0.04 的残留一律归零，避免背景噪声在亮水下显示为淡淡的矩形底雾。
    a[a < 0.04] = 0
    # 右下角的 AI 生成水印比背景亮，会被当成前景。用柔和的角落遮罩擦掉，
    # 不能直接把矩形置 0 —— 那会在水母图上留下硬边方块。
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    corner = np.clip((xx / w - 0.76) / 0.10, 0, 1) * np.clip((yy / h - 0.86) / 0.06, 0, 1)
    a *= (1 - corner)

    rgba = np.dstack([color, a * 255]).astype(np.uint8)
    ys, xs = np.where(rgba[:, :, 3] > 10)
    crop = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    return crop


def save(name, crop):
    ch, cw = crop.shape[:2]
    scale = min((512 - 20) / cw, (512 - 20) / ch)
    nw, nh = int(cw * scale), int(ch * scale)
    small = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_AREA)
    canvas = np.zeros((512, 512, 4), np.uint8)
    ox, oy = (512 - nw) // 2, (512 - nh) // 2
    canvas[oy:oy + nh, ox:ox + nw] = small
    cv2.imwrite(str(OUT / f"{name}.png"), cv2.cvtColor(canvas, cv2.COLOR_RGBA2BGRA))
    # 远景模糊版：同一只水母，只做轻微柔化，不改变透明度和发光色。
    Image.fromarray(canvas).filter(ImageFilter.GaussianBlur(4)).save(OUT / f"{name}_blur.png")


board = Image.new("RGBA", (512 * 3, 512), (48, 118, 166, 255))
for i, (name, (src, glow, gain)) in enumerate(SPECIES.items()):
    crop = cutout(src, glow, gain)
    save(name, crop)
    im = Image.fromarray(crop)
    im.thumbnail((512, 512), Image.LANCZOS)
    board.alpha_composite(im, (i * 512 + (512 - im.width) // 2, (512 - im.height) // 2))
    print(name, "crop", crop.shape[:2], "alpha>0.2",
          round(float((crop[:, :, 3] > 51).mean()), 3))
board.convert("RGB").save("output/jelly_translucent_check.png")
print("检查图 output/jelly_translucent_check.png")
