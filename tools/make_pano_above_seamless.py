"""
把 AI 生成的写实落日海面图处理成可 360° 无缝循环的全景带，替换 pano_above.jpg。
处理：
  1) inpaint 去掉右下角 AI 水印；
  2) 左右两端交叉渐变（crossfade），让左边缘与右边缘一致，循环无断层；
  3) 转 JPG 写入 public/res/textures/bg/pano_above.jpg。
太阳/海平线锚点（ABOVE_ANCHOR）需与本图对应，在 presentation.js 中维护。
"""
import cv2
import numpy as np

SRC = "generated-images/A_photorealistic__highly_detai_2026-11-22T16-49-24.png"
OUT = "public/res/textures/bg/pano_above.jpg"

img = cv2.imread(SRC)  # BGR
H, W = img.shape[:2]
print("源图", W, H)

# ---- 1) 去水印：右下角 AI 生成标记 ----
# 水印在右下角约 x[0.90W:], y[0.94H:]，用邻近纹理 inpaint
wm = np.zeros((H, W), np.uint8)
cv2.rectangle(wm, (int(W * 0.895), int(H * 0.935)), (W - 1, H - 1), 255, -1)
img = cv2.inpaint(img, wm, 7, cv2.INPAINT_TELEA)
print("水印已 inpaint")

# ---- 2) 左右无缝化：交叉渐变 ----
# 思路：把图在水平方向平移，使接缝移到画面中部；把两端(现在是中部两侧)做渐变融合，
# 再把结果转回来。这样最终 左边缘==右边缘。
blend = int(W * 0.22)  # 过渡带宽度
result = img.copy().astype(np.float32)

# 构造：左端 blend 区域 = 原左端 与 原右端 加权；右端 blend 区域对称处理。
# 让两端在 x=0 与 x=W-1 收敛到同一混合值。
left_strip = img[:, :blend].astype(np.float32)       # 原左端
right_strip = img[:, W - blend:].astype(np.float32)  # 原右端

# 边缘目标色：左右两端最外几列的平均（代表接缝处的背景色）
edge = (img[:, :6].astype(np.float32).mean(axis=1) + img[:, -6:].astype(np.float32).mean(axis=1)) * 0.5

for i in range(blend):
    # i=0 完全收敛到 edge，i=blend-1 保留原图
    t = i / (blend - 1)
    t = t * t * (3 - 2 * t)  # smoothstep
    edge_col = edge[:, None, :]  # (H,1,3)
    # 左端：从 edge 渐变回原左端
    result[:, i] = left_strip[:, i] * t + edge_col[:, 0, :] * (1 - t)
    # 右端：从 edge 渐变回原右端（镜像 i）
    j = blend - 1 - i
    result[:, W - 1 - i] = right_strip[:, j] * t + edge_col[:, 0, :] * (1 - t)

result = np.clip(result, 0, 255).astype(np.uint8)

# ---- 3) 验证接缝 ----
a = result.astype(float)
seam = np.abs(a[:, :8].mean(axis=1) - a[:, -8:].mean(axis=1)).mean()
internal = np.abs(a[:, W // 2 - 4:W // 2].mean(axis=1) - a[:, W // 2:W // 2 + 4].mean(axis=1)).mean()
print("处理后 接缝差 %.2f 内部基线 %.2f 比值 %.2f" % (seam, internal, seam / max(internal, 1)))

cv2.imwrite(OUT, result, [cv2.IMWRITE_JPEG_QUALITY, 90])
import os
print("saved", OUT, os.path.getsize(OUT), "bytes")

# 预览
cv2.imwrite("/tmp/pano_above_preview.png", result)
