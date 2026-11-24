#!/usr/bin/env python3
"""从深灰棋盘格底的生成图里抠出钓鱼人+船（无钓竿，棍状物已挖）。

深灰棋盘格 = 低饱和（sat<14）；人物/船是高饱和暖色（sat>28）。
从四边 flood fill 低饱和连通背景。再单独挖掉船尾左侧的 Y 形木叉。
"""
from PIL import Image, ImageFilter
import numpy as np
from collections import deque

SRC = "generated-images/Watercolor_storybook_illustrat_2026-11-22T16-32-38.png"
OUT = "public/res/textures/bg/angler.png"

im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(np.int16)
H, W = a.shape[:2]
mx, mn = a.max(2), a.min(2)
sat = mx - mn
board = sat < 14  # 棋盘格灰底低饱和；人物/船暖色高饱和

visited = np.zeros((H, W), dtype=bool)
q = deque()
for x in range(W):
    for y in (0, H - 1):
        if board[y, x] and not visited[y, x]:
            visited[y, x] = True; q.append((y, x))
for y in range(H):
    for x in (0, W - 1):
        if board[y, x] and not visited[y, x]:
            visited[y, x] = True; q.append((y, x))
while q:
    y, x = q.popleft()
    for dy, dx in ((1,0),(-1,0),(0,1),(0,-1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < H and 0 <= nx < W and board[ny, nx] and not visited[ny, nx]:
            visited[ny, nx] = True; q.append((ny, nx))

keep = ~visited

# 挖掉船尾左侧 Y 形木叉：归一化 x<0.145, y 在 0.54~0.665；下方船舷保留。
yy, xx = np.mgrid[0:H, 0:W]
fx, fy = xx / W, yy / H
fork = (fx < 0.145) & (fy > 0.54) & (fy < 0.665)
keep = keep & ~fork

alpha = np.asarray(Image.fromarray((keep * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(0.7))).astype(np.uint8)
alpha[alpha < 12] = 0

rgba = np.dstack([a.astype(np.uint8), alpha])
out = Image.fromarray(rgba, "RGBA")
ys, xs = np.where(alpha > 10)
x0, x1 = max(0, xs.min()-4), min(W, xs.max()+5)
y0, y1 = max(0, ys.min()-4), min(H, ys.max()+5)
out = out.crop((x0, y0, x1, y1))
out.save(OUT)
print("saved", OUT, out.size, "bbox", (int(x0),int(y0),int(x1),int(y1)))

chk = Image.new("RGBA", out.size, (30,110,150,255)); chk.alpha_composite(out)
chk.convert("RGB").save("/tmp/angler_v4_check.png")
