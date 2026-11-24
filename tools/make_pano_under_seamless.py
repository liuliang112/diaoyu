"""
把水下全景带 pano_under.jpg 处理成左右无缝循环，消除水下环视时画面中间的竖直接缝。
做法与 make_pano_above_seamless.py 一致：左右两端各自 smoothstep 收敛到同一条边缘色，
中间保持不变，因此平铺时左边缘与右边缘像素一致。
原图备份到 /tmp/pano_under_before_seamless.jpg。
"""
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "public/res/textures/bg/pano_under.jpg"
OUT = SRC
BACKUP = Path("/tmp/pano_under_before_seamless.jpg")

img = np.array(Image.open(SRC).convert("RGB"))
H, W = img.shape[:2]
Image.fromarray(img).save(BACKUP, quality=95)
print("源图", W, H, "备份", BACKUP)

before = np.abs(img[:, 0].astype(float) - img[:, -1].astype(float)).mean()
blend = int(W * 0.18)
# 接缝目标色：左右最外几列的平均，逐行计算，保留原图的纵向明暗层次。
edge = (img[:, :6].astype(np.float32).mean(axis=1) + img[:, -6:].astype(np.float32).mean(axis=1)) * 0.5
result = img.astype(np.float32).copy()

for i in range(blend):
    t = i / (blend - 1)
    t = t * t * (3 - 2 * t)  # smoothstep：边缘完全收敛，向内平滑回到原图
    result[:, i] = img[:, i] * t + edge * (1 - t)
    result[:, W - 1 - i] = img[:, W - 1 - i] * t + edge * (1 - t)

result = np.clip(result, 0, 255).astype(np.uint8)
after = np.abs(result[:, 0].astype(float) - result[:, -1].astype(float)).mean()
internal = np.abs(result[:, W // 2 - 4:W // 2].astype(float)
                  - result[:, W // 2:W // 2 + 4].astype(float)).mean()
print("接缝差 %.2f -> %.2f（内部基线 %.2f）" % (before, after, internal))

Image.fromarray(result).save(OUT, quality=92, subsampling=0)
print("saved", OUT, OUT.stat().st_size, "bytes")
