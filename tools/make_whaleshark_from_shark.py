"""Build a horizontally stretched whale shark sprite from the existing shark art."""
import random
from PIL import Image, ImageDraw

SRC = "/Users/liuliang/diaoyu/public/res/textures/creatures/shark.png"
DST = "/Users/liuliang/diaoyu/public/res/textures/creatures/swim_whaleshark.png"

random.seed(7)
img = Image.open(SRC).convert("RGBA")
px = img.load()
w, h = img.size

body_mask = Image.new("L", (w, h), 0)
mask_px = body_mask.load()

for y in range(h):
    for x in range(w):
        r, g, b, a = px[x, y]
        if a == 0:
            continue
        bright = (r + g + b) / 3
        # Dark outline stays dark but shifts toward deep teal.
        if bright < 75:
            nr, ng, nb = (24, 56, 64)
        # Cream belly becomes the whale shark's pale aqua belly.
        elif r > 175 and g > 165 and b > 145:
            k = bright / 225.0
            nr, ng, nb = (int(218 * k), int(238 * k), int(236 * k))
        # Blue-grey body becomes whale-shark teal, keeping its shading.
        else:
            k = bright / 135.0
            nr, ng, nb = (
                max(18, min(120, int(44 * k))),
                max(45, min(170, int(104 * k))),
                max(48, min(175, int(108 * k))),
            )
        px[x, y] = (nr, ng, nb, a)
        if bright >= 75:
            mask_px[x, y] = 255

draw = ImageDraw.Draw(img, "RGBA")

# Replace the shark's toothy grin with the whale shark's gentle wide mouth.
mouth = [(330, 268), (500, 272), (505, 312), (452, 344), (372, 332), (338, 305)]
draw.polygon(mouth, fill=(224, 239, 236, 255))
draw.line([(332, 270), (430, 262), (502, 278)], fill=(24, 56, 64, 255), width=5)
draw.arc((360, 282, 496, 336), 8, 168, fill=(24, 56, 64, 220), width=4)
for i, yy in enumerate((300, 312, 324)):
    draw.arc((376 + i * 8, yy - 8, 486 - i * 6, yy + 12), 12, 160,
             fill=(150, 190, 188, 150), width=2)

# Irregular white spots across the back, denser toward the head.
for _ in range(78):
    x = random.randint(70, 470)
    y = random.randint(120, 265)
    if mask_px[x, y] == 0:
        continue
    rx = random.uniform(2.5, 8.5)
    ry = random.uniform(2.0, 6.5)
    draw.ellipse((x - rx, y - ry, x + rx, y + ry),
                 fill=(244, 252, 248, random.randint(170, 235)))

img.save(DST)
print("wrote", DST, img.size)
