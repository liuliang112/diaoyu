"""从生成的棋盘格背景图里抠出钓鱼人+船（透明 PNG）。

棋盘格是规则灰度（低饱和 + 高亮度），从四边 flood fill 连通的棋盘格像素并清空，
被人物/船轮廓包围的暖白 T 恤、高饱和木船不会被误删。边缘做羽化抗锯齿。
"""
from PIL import Image, ImageFilter
import numpy as np
from collections import deque

SRC = "generated-images/Watercolor_illustration_of_a_y_2026-11-22T16-09-32.png"
OUT = "public/res/textures/bg/angler.png"

im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(np.int16)
H, W = a.shape[:2]

mx = a.max(2)
mn = a.min(2)
sat = mx - mn
lum = a.mean(2)
# 棋盘格特征：低饱和、偏亮。留出一定余量覆盖深浅两色棋盘。
board = (sat < 20) & (lum > 148)

# 从四条边出发，BFS 淹没所有连通的棋盘格像素。
visited = np.zeros((H, W), dtype=bool)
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

# 保留区（人物+船）= 未被淹没的像素。
keep = (~visited).astype(np.uint8) * 255

# 羽化 alpha 边缘 1px 抗锯齿。
alpha_img = Image.fromarray(keep, "L").filter(ImageFilter.GaussianBlur(0.6))
alpha = np.asarray(alpha_img).astype(np.uint8)

# 去色边：把 alpha 过渡区的 RGB 稍微向内收，避免灰色棋盘格残边（水彩风可容忍轻微）。
rgba = np.dstack([a.astype(np.uint8), alpha])
out = Image.fromarray(rgba, "RGBA")
# 裁到有效内容框，减少贴图空白。
ys, xs = np.where(alpha > 8)
if len(xs):
    pad = 6
    x0, x1 = max(0, xs.min() - pad), min(W, xs.max() + 1 + pad)
    y0, y1 = max(0, ys.min() - pad), min(H, ys.max() + 1 + pad)
    out = out.crop((x0, y0, x1, y1))
out.save(OUT)
print("saved", OUT, out.size, "alpha>8 像素", len(xs))
