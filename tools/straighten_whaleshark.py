"""Uncurl the whaleshark sprite locally so its body reads as a long horizontal swimmer."""
from PIL import Image

SRC = "/Users/liuliang/diaoyu/public/res/textures/creatures/whaleshark.png"
DST = "/Users/liuliang/diaoyu/public/res/textures/creatures/whaleshark_stretched.png"

PAD_TOP = 180
PAD_BOTTOM = 20
W, H = 512, 512
NEW_H = H + PAD_TOP + PAD_BOTTOM

source = Image.new("RGBA", (W, NEW_H), (0, 0, 0, 0))
source.paste(Image.open(SRC).convert("RGBA"), (0, PAD_TOP))


def lift(x):
    """Rear of the body curls down-left in the artwork; lift it toward the head axis."""
    t = max(0.0, min(1.0, (300 - x) / 245.0))
    return 170.0 * (t ** 1.45)


mesh = []
step = 8
for x0 in range(0, W, step):
    x1 = min(W, x0 + step)
    for y0 in range(0, NEW_H, step):
        y1 = min(NEW_H, y0 + step)
        # destination rect -> source quad (inverse of source->dest y lift)
        quad = (
            x0, y0 - lift(x0),
            x0, y1 - lift(x0),
            x1, y1 - lift(x1),
            x1, y0 - lift(x1),
        )
        mesh.append(((x0, y0, x1, y1), quad))

out = source.transform((W, NEW_H), Image.MESH, mesh, resample=Image.BICUBIC)
# Crop back to a square-ish sprite around the now-horizontal body.
out = out.crop((0, PAD_TOP - 20, W, PAD_TOP - 20 + H))
out.save(DST)
print("wrote", DST, out.size)
