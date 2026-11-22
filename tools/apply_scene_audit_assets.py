"""Install the AI-generated horizontal swim sprites found during the scene audit.

All six source images were generated with a transparent/color-key background and
then matted. Here we trim the empty margin, keep a small padding and write the
final in-game texture keys. Running this script again is idempotent.
"""
from PIL import Image

ROOT = "/Users/liuliang/diaoyu"
BASE = f"{ROOT}/public/res/textures/creatures"

# matted result -> in-game texture key
SRC = {
    "processed_image_1439661065-ProcessImageAsync-63ade2f621b1ecc379e6e06ada3ad331t_1.png": "swim_orca.png",
    "processed_image_1439661065-ProcessImageAsync-a514a91f487cad8c032cd0e95c127674t_1.png": "swim_humpback.png",
    "processed_image_1439661065-ProcessImageAsync-6f29a3f3f6f7e9372f32386382a986c4t_1.png": "swim_leviathan.png",
    "processed_image_1439661065-ProcessImageAsync-52d46d4b25466f5aff7226981a46d558t_1.png": "swim_tidewraith.png",
    "processed_image_1439661065-ProcessImageAsync-c429c1f660dd510e14e862deb28f82f3t_1.png": "swim_ray.png",
    "processed_image_1439661065-ProcessImageAsync-4c8ee4a01665beadccc78556298335d5t_1.png": "swim_deepray.png",
}


def trim(im, pad=6):
    box = im.getchannel("A").getbbox()
    if not box:
        return im
    l, t, r, b = box
    return im.crop((
        max(0, l - pad), max(0, t - pad),
        min(im.width, r + pad), min(im.height, b + pad),
    ))


for src, target in SRC.items():
    im = Image.open(f"{ROOT}/{src}").convert("RGBA")
    im = trim(im)
    im.save(f"{BASE}/{target}")
    print(target, im.size, im.getchannel("A").getextrema())
