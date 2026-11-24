"""
抠出写实男孩+船前景（Photorealistic_high_detail_ima_...png）。
棋盘格是低饱和高亮，人物/船是高饱和暖色或有明暗纹理。
用 BFS flood fill 从四边清掉连通的棋盘格，船体内部/人物完整保留。
右下角水印在棋盘格区，一并清掉。
"""
import numpy as np
from collections import deque
from PIL import Image, ImageFilter

SRC = "generated-images/Photorealistic_high_detail_ima_2026-11-22T17-00-12.png"
OUT = "public/res/textures/bg/angler.png"

im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(np.int16)
H, W = a.shape[:2]
mx, mn = a.max(2), a.min(2)
sat = mx - mn
lum = a.mean(2)

# 棋盘格判定：低饱和 + 偏亮
board = (sat < 20) & (lum > 140)

# 从四边 BFS，只清掉与边缘连通的棋盘格（船舱内部深色不与边缘连通，安全）
visited = np.zeros((H, W), bool)
q = deque()
for x in range(W):
    for y in (0, H - 1):
        if board[y, x] and not visited[y, x]:
            visited[y, x] = True
            q.append((y, x))
for y in range(H):
    for x in (0, W - 1):
        if board[y, x] and not visited[y, x]:
            visited[y, x] = True
            q.append((y, x))

while q:
    y, x = q.popleft()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < H and 0 <= nx < W and board[ny, nx] and not visited[ny, nx]:
            visited[ny, nx] = True
            q.append((ny, nx))

alpha = np.where(visited, 0, 255).astype(np.uint8)

# 右下角水印：若残留（深色低饱和文字在船外棋盘格区），按坐标矩形强制清空
# 水印在右下 x>0.93W, y>0.94H，且该区为棋盘格；用连通已清掉，这里兜底
alpha[int(H * 0.965):, int(W * 0.94):] = 0

# 羽化边缘
mask_img = Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(0.7))
alpha = np.asarray(mask_img)

# 裁到有效框
ys, xs = np.where(alpha > 8)
x0, x1 = max(0, xs.min() - 4), min(W, xs.max() + 5)
y0, y1 = max(0, ys.min() - 4), min(H, ys.max() + 5)

rgba = np.dstack([np.asarray(im), alpha])[y0:y1, x0:x1]
out = Image.fromarray(rgba)
out.save(OUT)
print("saved", OUT, "size", (x1 - x0, y1 - y0), "bbox", (x0, y0, x1, y1))

# 检查图
for name, color in [("check", (255, 0, 255, 255)), ("check2", (40, 120, 160, 255))]:
    bg = Image.new("RGBA", out.size, color)
    bg.alpha_composite(out)
    bg.convert("RGB").save("/tmp/angler_real_%s.png" % name)
