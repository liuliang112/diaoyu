"""
从新生成的两张高质量素材制作首页/水面共用的统一黄昏落日资源：
  - angler.png  : 3D 精细男孩+木船透明前景（去灰底、去水印、无钓竿）
  - pano_above.jpg : 精细黄昏落日 360° 循环全景（去水印、左右无缝）
输出直接覆盖 public/res/textures/bg/ 下的文件。
"""
import cv2
import numpy as np
import os

PERSON_SRC = "generated-images/Premium_polished_3D_rendered_g_2026-11-23T11-44-50.png"
PERSON_OUT = "public/res/textures/bg/angler.png"
PANO_SRC = "generated-images/Transform_this_ultra_wide_wate_2026-11-27T13-46-43.png"
PANO_OUT = "public/res/textures/bg/pano_above_v2.png"

# ============ 1) 人物前景 ============
img = cv2.imread(PERSON_SRC)
H, W = img.shape[:2]
f = img.astype(np.float32)

# 1a) 去水印：右下角 "AI生成/WORKBUDDY"，用 inpaint 抹掉
wm = np.zeros((H, W), np.uint8)
cv2.rectangle(wm, (int(W * 0.86), int(H * 0.925)), (W - 1, H - 1), 255, -1)
img = cv2.inpaint(img, wm, 7, cv2.INPAINT_TELEA)
f = img.astype(np.float32)

# 1b) 从四角取样灰底色（BGR），用颜色距离给 GrabCut 种前景/背景先验
samples = np.concatenate([
    f[8:40, 8:40].reshape(-1, 3),
    f[8:40, W - 40:W - 8].reshape(-1, 3),
    f[H - 40:H - 8, 8:40].reshape(-1, 3),
], axis=0)
bg_color = np.median(samples, axis=0)
dist = np.linalg.norm(f - bg_color, axis=2)

# GrabCut：离灰底很远的确定前景，紧贴灰底的确定背景，中间交给 GMM 学习
mask = np.where(dist < 11, cv2.GC_BGD, cv2.GC_PR_BGD).astype(np.uint8)
mask[dist > 42] = cv2.GC_FGD
# 前景整体 bbox 内的未知区标为可能前景，让 GMM 恢复深色木板
mask[70:int(H * 0.96), 55:int(W * 0.98)][mask[70:int(H * 0.96), 55:int(W * 0.98)] == cv2.GC_PR_BGD] = cv2.GC_PR_FGD
bgd = np.zeros((1, 65), np.float64)
fgd = np.zeros((1, 65), np.float64)
cv2.grabCut(img, mask, None, bgd, fgd, 6, cv2.GC_INIT_WITH_MASK)
fg = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 1, 0).astype(np.uint8)

# 只保留最大连通域（男孩+船是一整块），去掉边缘零散噪声
n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, 8)
if n > 1:
    idx = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    fg = (labels == idx).astype(np.uint8)

# 填内部小孔（木纹缝隙、皮肤高光处），但不外扩
ff = fg.copy()
holes = ff.copy()
cv2.floodFill(holes, None, (0, 0), 1)
# holes: 原前景=1, 外部背景经 floodFill 也变 1，剩下的 0 即内部孔
fg = np.where(holes == 0, 1, fg).astype(np.uint8)
fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8), iterations=1)

# 羽化边缘
alpha = cv2.GaussianBlur(fg * 255, (3, 3), 0.55).astype(np.uint8)
rgba = cv2.cvtColor(img, cv2.COLOR_BGR2RGBA)  # 这里 rgba 的通道顺序是 RGBA
rgba[:, :, 3] = alpha

# 1e) 裁到有效框，留 2px 余量
ys, xs = np.where(alpha > 8)
x0, x1 = max(0, xs.min() - 2), min(W, xs.max() + 3)
y0, y1 = max(0, ys.min() - 2), min(H, ys.max() + 3)
rgba = rgba[y0:y1, x0:x1]
ph, pw = rgba.shape[:2]
# rgba 当前是 RGBA 通道顺序，写磁盘需转回 BGRA
cv2.imwrite(PERSON_OUT, cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA))
print("人物前景", (pw, ph), "bbox", (x0, y0, x1, y1), os.path.getsize(PERSON_OUT), "bytes")

# 合成检查图：品红底 + 蓝底（rgba 已是 RGBA，直接用）
import PIL.Image as PImage
pim = PImage.fromarray(rgba)
for color, name in [((255, 0, 255, 255), "/tmp/unified_angler_magenta.png"),
                    ((30, 110, 150, 255), "/tmp/unified_angler_blue.png")]:
    bg = PImage.new("RGBA", pim.size, color)
    bg.alpha_composite(pim)
    bg.convert("RGB").save(name)
print("人物检查图已输出")

# ============ 2) 全景背景 ============
pano = cv2.imread(PANO_SRC)
PH, PW = pano.shape[:2]
# 2a) 去水印
wm2 = np.zeros((PH, PW), np.uint8)
cv2.rectangle(wm2, (int(PW * 0.90), int(PH * 0.93)), (PW - 1, PH - 1), 255, -1)
pano = cv2.inpaint(pano, wm2, 7, cv2.INPAINT_TELEA)

# 2b) 源图自身左右边缘并不连续（差约 6.6），若直接卷绕，这条原始接缝会
# 留在贴图内部（卷绕后 x≈256），转头时就是一条明显的竖直色差带。
# 先在源图两端各 192px 内做逐行色阶收敛，让 src[0] 与 src[-1] 完全相等，
# 中间云层/水面纹理一点不动。注意不能把补偿铺满整幅图——那样会把色阶
# 变化集中到卷绕后的图片内部，反而制造新的竖带。
B = 192
f = pano.astype(np.float32)
edge_diff = f[:, -1, :] - f[:, 0, :]
r = f.copy()
t = np.linspace(0, 1, B, dtype=np.float32)
weight = (1 - (t * t * (3 - 2 * t))) * 0.5
for i in range(B):
    r[:, i, :] += edge_diff * weight[i]
    r[:, PW - 1 - i, :] -= edge_diff * weight[i]
r = np.clip(r, 0, 255)

# 2c) 选源图自身最平滑的 x=1791 作为卷绕切点：两侧各 256px 区域最相似，
# 卷绕后这条接缝落在文件首尾；原始边缘接缝已被 2b 抹平，也一起卷到内部。
CUT = 1791
result = np.clip(np.roll(r, -CUT, axis=1), 0, 255).astype(np.uint8)

a = result.astype(float)
seam = np.abs(a[:, 0] - a[:, -1]).mean()
inner = np.abs(a[:, PW - CUT - 1] - a[:, PW - CUT]).mean()
print("全景首尾差 %.2f 内部接缝差 %.2f" % (seam, inner))
cv2.imwrite(PANO_OUT, result)
print("全景", (PW, PH), os.path.getsize(PANO_OUT), "bytes")
