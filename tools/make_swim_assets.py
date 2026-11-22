"""Create horizontal swim poses from the existing dolphin/ray artworks and a silhouette for the new whaleshark."""
from PIL import Image, ImageFilter

BASE = "/Users/liuliang/diaoyu/public/res/textures/creatures"


def rotate_trim(src, dst, angle, pad=6):
    im = Image.open(f"{BASE}/{src}").convert("RGBA")
    out = im.rotate(angle, resample=Image.BICUBIC, expand=True)
    box = out.getchannel("A").getbbox()
    if box:
        l, t, r, b = box
        out = out.crop((max(0, l - pad), max(0, t - pad),
                        min(out.width, r + pad), min(out.height, b + pad)))
    out.save(f"{BASE}/{dst}")
    print(dst, out.size)


# Canvas clockwise rotation = PIL negative angle. Dolphin's diagonal body becomes horizontal.
rotate_trim("dolphin.png", "swim_dolphin.png", -42)
# Ray artwork is a 3/4 diagonal pose; turn it into a left-facing swim pose with the tail trailing right.
rotate_trim("ray.png", "swim_ray.png", 90)
rotate_trim("deepray.png", "swim_deepray.png", 90)

# Blurred silhouette for the new stretched whale shark (book cards use this when locked).
art = Image.open(f"{BASE}/swim_whaleshark.png").convert("RGBA")
alpha = art.getchannel("A").filter(ImageFilter.GaussianBlur(7))
sil = Image.new("RGBA", art.size, (172, 196, 205, 0))
sil.putalpha(alpha)
sil.save(f"{BASE}/whaleshark_blur.png")
print("whaleshark_blur.png", sil.size)
