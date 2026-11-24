"""Remove standard white/light-gray checkerboard background from a generated sprite.
Uses flood-fill from image borders over near-neutral (low saturation, high lightness)
pixels, so only the connected background is removed and the colored subject stays.
"""
import sys
from collections import deque
import numpy as np
from PIL import Image

def matte(src, dst, sat_thresh=28, light_thresh=205):
    im = Image.open(src).convert("RGBA")
    a = np.array(im).astype(np.int16)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = mx - mn                       # chroma
    light = mn                          # use min channel so near-white both tones qualify
    # background candidate: low saturation AND light (both checker tones are near-neutral light)
    bg = (sat < sat_thresh) & (light > light_thresh)
    h, w = bg.shape
    # flood fill from all border pixels that are background
    seen = np.zeros_like(bg, dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg[y, x] and not seen[y, x]:
                seen[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if bg[y, x] and not seen[y, x]:
                seen[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y-1,x),(y+1,x),(y,x-1),(y,x+1)):
            if 0 <= ny < h and 0 <= nx < w and bg[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True; q.append((ny, nx))
    # alpha: remove connected background
    alpha = np.where(seen, 0, 255).astype(np.uint8)
    # soften edge: antialias by sampling original alpha of near-bg ring
    out = np.array(im)
    out[:, :, 3] = alpha
    Image.fromarray(out).save(dst)
    print(f"{src} -> {dst}: removed {seen.sum()} bg px, kept {(~seen).sum()} px, bbox=", end=" ")
    Image.fromarray(out).getchannel("A").getbbox()

if __name__ == "__main__":
    matte(sys.argv[1], sys.argv[2],
          int(sys.argv[3]) if len(sys.argv) > 3 else 28,
          int(sys.argv[4]) if len(sys.argv) > 4 else 205)
