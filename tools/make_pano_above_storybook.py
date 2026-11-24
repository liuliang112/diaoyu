"""
把 AI 生成的水彩绘本落日海湾图处理成 360° 可循环的全景带，替换 pano_above.jpg。
与首页同画风（草帽男孩那张水彩插画），供首页与水面共用。
处理：
  1) inpaint 去掉右下角 AI 水印；
  2) 左右两端交叉渐变，循环无断层；
  3) 写出 JPG。
锚点：太阳 (0.597, 0.563)、海平线 0.683，对应 presentation.js 的 ABOVE_ANCHOR。
"""
import cv2
import numpy as np
import os

SRC = "generated-images/A_hand_painted_watercolor_stor_2026-11-23T11-33-08.png"
OUT = "public/res/textures/bg/pano_above.jpg"

img = cv2.imread(SRC)
H, W = img.shape[:2]
print("源图", W, H)

# ---- 1) 去水印：右下角 AI 生成标记 ----
wm = np.zeros((H, W), np.uint8)
cv2.rectangle(wm, (int(W * 0.88), int(H * 0.93)), (W - 1, H - 1), 255, -1)
img = cv2.inpaint(img, wm, 7, cv2.INPAINT_TELEA)
print("水印已 inpaint")

# ---- 2) 左右无缝化：双向模糊融合 ----
# 用大尺度高斯模糊保留云彩的纵向结构（避免逐行平均产生横向条纹），
# 左右对称取平均作为收敛目标，使边缘完全相等且纹理自然。
blend = int(W * 0.20)
result = img.copy().astype(np.float32)
f = img.astype(np.float32)
soft = cv2.GaussianBlur(f, (0, 0), sigmaX=blend * 0.55, sigmaY=8)
for i in range(blend):
    t = i / (blend - 1)
    t = t * t * (3 - 2 * t)
    target = (soft[:, i] + soft[:, W - 1 - i]) * 0.5
    result[:, i] = f[:, i] * t + target * (1 - t)
    result[:, W - 1 - i] = f[:, W - 1 - i] * t + target * (1 - t)

result = np.clip(result, 0, 255).astype(np.uint8)

a = result.astype(float)
seam = np.abs(a[:, :8].mean(axis=1) - a[:, -8:].mean(axis=1)).mean()
internal = np.abs(a[:, W // 2 - 4:W // 2].mean(axis=1) - a[:, W // 2:W // 2 + 4].mean(axis=1)).mean()
print("处理后 接缝差 %.2f 内部基线 %.2f 比值 %.2f" % (seam, internal, seam / max(internal, 1)))

cv2.imwrite(OUT, result, [cv2.IMWRITE_JPEG_QUALITY, 90])
print("saved", OUT, os.path.getsize(OUT), "bytes")
cv2.imwrite("/tmp/pano_storybook_preview.png", result)
