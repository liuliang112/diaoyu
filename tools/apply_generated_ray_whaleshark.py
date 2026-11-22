"""Apply the AI-generated, matted ray and whale shark sprites as in-game swim textures."""
from PIL import Image, ImageFilter

BASE = "/Users/liuliang/diaoyu/public/res/textures/creatures"
GEN = "/Users/liuliang/diaoyu/generated-images"


def trim(im, pad=8):
    box = im.getchannel("A").getbbox()
    if not box:
        return im
    l, t, r, b = box
    return im.crop((max(0, l - pad), max(0, t - pad),
                    min(im.width, r + pad), min(im.height, b + pad)))


# Generated dorsal ray is head-up; rotate clockwise so head is LEFT and tail trails RIGHT.
ray = Image.open(f"{GEN}/ray_rot_p90.png").convert("RGBA")
ray = trim(ray)
ray.save(f"{BASE}/swim_ray.png")

# Deep-sea variant: same silhouette, colder and darker violet-blue.
r, g, b, a = ray.split()
r = r.point(lambda v: min(255, int(v * 1.22)))
g = g.point(lambda v: int(v * 0.72))
b = b.point(lambda v: min(255, int(v * 1.18)))
deep = Image.merge("RGBA", (r, g, b, a))
deep.save(f"{BASE}/swim_deepray.png")

# Matted whale shark: fully stretched, head right, tail left.
ws = Image.open("/Users/liuliang/diaoyu/processed_image_1439661065-ProcessImageAsync-e2cf35511c307a761669007b973ac62et_1.png").convert("RGBA")
ws = trim(ws)
ws.save(f"{BASE}/swim_whaleshark.png")

# Locked book card silhouette.
alpha = ws.getchannel("A").filter(ImageFilter.GaussianBlur(7))
sil = Image.new("RGBA", ws.size, (172, 196, 205, 0))
sil.putalpha(alpha)
sil.save(f"{BASE}/whaleshark_blur.png")

for name in ("swim_ray.png", "swim_deepray.png", "swim_whaleshark.png", "whaleshark_blur.png"):
    im = Image.open(f"{BASE}/{name}")
    print(name, im.size, im.mode)
