#!/usr/bin/env python3
"""Rebuild the 18 added creatures from high-quality existing art.

Instead of drawing flat placeholders, each new creature uses a different
high-quality donor sticker, is recoloured, mirrored when needed, and receives
species-specific integrated features.  All outputs stay head-right / tail-left
and centred on the horizontal midline.
"""

from __future__ import annotations

import math
import random
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
CRE = ROOT / "public" / "res" / "textures" / "creatures"
FISH = ROOT / "public" / "res" / "textures" / "fish"
GEN = ROOT / "generated-images"
OUT = CRE
S = 1024
MID = 512
NAVY = (18, 42, 68, 255)
WHITE = (255, 255, 255, 255)


def alpha(c, a):
    return tuple(c[:3]) + (a,)


def mix(a, b, t):
    return tuple(int(round(a[i] * (1 - t) + b[i] * t)) for i in range(3)) + (255,)


def remove_white_bg(im):
    """Remove pure/near white connected to the image border."""
    arr = np.array(im.convert("RGBA"))
    rgb = arr[:, :, :3]
    a = arr[:, :, 3]
    if (a < 10).any():
        return Image.fromarray(arr, "RGBA")
    mx = rgb.max(2).astype(int)
    mn = rgb.min(2).astype(int)
    white = (mn > 238) & (mx - mn < 14)
    n, lab = cv2.connectedComponents(white.astype(np.uint8), connectivity=8)
    border = set(lab[0, :]) | set(lab[-1, :]) | set(lab[:, 0]) | set(lab[:, -1])
    halo = np.isin(lab, list(border)) & (a > 0)
    arr[halo, 3] = 0
    # one-pixel feather so no bright fringe remains
    solid = (arr[:, :, 3] > 40).astype(np.uint8)
    er = cv2.erode(solid, np.ones((3, 3), np.uint8), iterations=1)
    arr[:, :, 3] = np.where(er > 0, arr[:, :, 3], 0)
    return Image.fromarray(arr, "RGBA")


def recolor(im, hue, sat=135):
    arr = np.array(im.convert("RGBA"))
    hsv = cv2.cvtColor(arr[:, :, :3], cv2.COLOR_RGB2HSV).astype(np.int16)
    h, s, v = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    visible = arr[:, :, 3] > 40
    dark = v < 115
    light = (v > 232) & (s < 38)
    target = visible & ~dark & ~light
    # preserve a little of the donor's local hue variation
    hsv[:, :, 0] = np.where(target, (hue + (h - 80) // 10) % 180, h)
    hsv[:, :, 1] = np.where(target & (s < 55), sat, s)
    hsv[:, :, 1] = np.where(target & (s >= 55), np.clip(s + 12, 0, 255), s)
    arr[:, :, :3] = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB)
    return Image.fromarray(arr, "RGBA")


def load_donor(path, flip=False):
    im = remove_white_bg(Image.open(path))
    if flip:
        im = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    return im


def fit(im, max_w=930, max_h=660, yscale=1.0):
    im = im.copy()
    scale = min(max_w / im.width, max_h / im.height)
    im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.Resampling.LANCZOS)
    if yscale != 1.0:
        bb = im.getchannel("A").getbbox()
        if bb:
            crop = im.crop(bb)
            crop = crop.resize((crop.width, max(1, int(crop.height * yscale))), Image.Resampling.LANCZOS)
            slim = Image.new("RGBA", (S, S), (0, 0, 0, 0))
            slim.alpha_composite(crop, ((S - crop.width) // 2, MID - crop.height // 2))
            im = slim
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    x = (S - im.width) // 2
    y = MID - im.height // 2
    canvas.alpha_composite(im, (x, y))
    return canvas, canvas.getchannel("A").getbbox()


def fp(bbox, fx, fy):
    x0, y0, x1, y1 = bbox
    return int(x0 + (x1 - x0) * fx), int(y0 + (y1 - y0) * fy)


def poly_shape(img, pts, top, bottom=None, width=18, outline=NAVY):
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.polygon(pts, fill=mix(top, WHITE, .18))
    img.alpha_composite(layer)
    d = ImageDraw.Draw(img)
    d.line(list(pts) + [pts[0]], fill=outline, width=width, joint="curve")


def stroke(img, pts, color=NAVY, width=14):
    ImageDraw.Draw(img).line(pts, fill=color, width=width, joint="curve")


# ── feature overlays ──────────────────────────────────────────────────────
def crown(img, bbox, color=(255, 238, 196)):
    d = ImageDraw.Draw(img)
    x, y = fp(bbox, .72, .20)
    for dx, r in [(-34, 18), (0, 24), (34, 18)]:
        d.ellipse((x + dx - r, y - r, x + dx + r, y + r), fill=color, outline=NAVY, width=7)
        d.ellipse((x + dx - r + 5, y - r + 5, x + dx - r + 12, y - r + 12), fill=WHITE)


def sail(img, bbox, color):
    d = ImageDraw.Draw(img)
    x0, y0 = fp(bbox, .28, .30)
    x1, y1 = fp(bbox, .62, .10)
    x2, y2 = fp(bbox, .70, .34)
    pts = [(x0, y0), (x1, y1), (x2, y2)]
    d.polygon(pts, fill=alpha(color, 210), outline=NAVY)
    d.line(pts + [pts[0]], fill=NAVY, width=16, joint="curve")
    for i in range(1, 6):
        t = i / 6
        d.line([(int(x0 + (x2 - x0) * t), int(y0 + (y2 - y0) * t)), (x1, y1)],
               fill=alpha(WHITE, 140), width=6)


def cubic(p0, p1, p2, p3, n=14):
    pts = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        pts.append((int(u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0]),
                    int(u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1])))
    return pts


def ribbons(img, bbox, color):
    d = ImageDraw.Draw(img)
    x, y = fp(bbox, .34, .50)
    for off in (-56, 0, 56):
        top = cubic((x, y + off // 3 - 7), (x - 130, y + off - 48),
                    (x - 270, y + off + 40), (x - 360, y + off - 12))
        bottom = cubic((x, y + off // 3 + 7), (x - 130, y + off - 22),
                       (x - 270, y + off + 68), (x - 360, y + off + 14))
        d.polygon(top + list(reversed(bottom)), fill=alpha(color, 76))
        d.line(top, fill=alpha(color, 125), width=5, joint="curve")


def antlers(img, bbox, color=(255, 200, 214)):
    d = ImageDraw.Draw(img)
    x, y = fp(bbox, .76, .18)
    for pts in [[(x - 26, y + 26), (x - 58, y - 56), (x - 104, y - 96)],
                [(x + 22, y + 24), (x + 58, y - 62), (x + 110, y - 92)],
                [(x - 50, y - 22), (x - 96, y - 42)],
                [(x + 50, y - 28), (x + 98, y - 46)]]:
        d.line(pts, fill=NAVY, width=20, joint="curve")
        d.line(pts, fill=color, width=10, joint="curve")


def bill(img, bbox, color=(152, 226, 248)):
    d = ImageDraw.Draw(img)
    x, y = fp(bbox, .88, .50)
    d.polygon([(x - 20, y - 18), (x + 128, y - 6), (x - 20, y + 18)], fill=color, outline=NAVY)
    d.line([(x - 6, y - 6), (x + 112, y - 4)], fill=alpha(WHITE, 170), width=6)


def trident_tail(img, bbox, color=(255, 220, 140)):
    """A small trident crest etched on the shoulder, not a floating prop."""
    d = ImageDraw.Draw(img)
    x, y = fp(bbox, .52, .40)
    d.line([(x, y + 40), (x, y - 34)], fill=color, width=11)
    for dx in (-26, 0, 26):
        d.line([(x, y - 12), (x + dx, y - 52)], fill=color, width=9)
    d.ellipse((x - 9, y + 30, x + 9, y + 48), fill=color, outline=NAVY, width=4)


def dome(img, bbox):
    d = ImageDraw.Draw(img)
    x, y = fp(bbox, .74, .40)
    d.ellipse((x - 74, y - 62, x + 74, y + 62), fill=(186, 238, 246, 105), outline=NAVY, width=9)
    for ex in (x - 32, x + 32):
        d.ellipse((ex - 20, y - 16, ex + 20, y + 24), fill=(124, 210, 106, 255), outline=NAVY, width=6)
        d.ellipse((ex - 7, y - 4, ex + 7, y + 10), fill=(22, 52, 46, 255))


def jaw(img, bbox):
    d = ImageDraw.Draw(img)
    x, y = fp(bbox, .88, .62)
    d.polygon([(x - 44, y - 22), (x + 54, y - 8), (x + 26, y + 64), (x - 52, y + 36)],
              fill=(48, 24, 58, 245), outline=NAVY)
    for i in range(4):
        tx = x - 34 + i * 22
        d.polygon([(tx, y - 18), (tx + 11, y + 10), (tx + 22, y - 16)], fill=WHITE)


def armor(img, bbox, color=(255, 218, 142)):
    d = ImageDraw.Draw(img)
    x0, y0 = fp(bbox, .36, .32)
    x1, _ = fp(bbox, .74, .32)
    for i in range(4):
        x = int(x0 + (x1 - x0) * i / 3)
        pts = [(x - 30, y0 + 14), (x, y0 - 8), (x + 30, y0 + 14), (x, y0 + 4)]
        d.polygon(pts, fill=alpha(color, 210))
        d.line(pts + [pts[0]], fill=alpha(NAVY, 180), width=5, joint="curve")


def sonar(img, bbox, color):
    d = ImageDraw.Draw(img)
    x, y = fp(bbox, .83, .48)
    for i in range(3):
        r = 54 + i * 34
        d.arc((x - r, y - r, x + r, y + r), 300, 60, fill=alpha(color, 140), width=8)


def speckles(img, bbox, color, n=26, r=(3, 8)):
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = bbox
    rng = random.Random(7)
    for _ in range(n):
        x = rng.randint(int(x0 + (x1 - x0) * .28), int(x1 * .92))
        y = rng.randint(int(y0 + (y1 - y0) * .28), int(y0 + (y1 - y0) * .72))
        rr = rng.randint(*r)
        d.ellipse((x - rr, y - rr, x + rr, y + rr), fill=alpha(color, 225))


def lightning(img, bbox, color):
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = bbox
    for i in range(3):
        x = int(x0 + (x1 - x0) * (.32 + i * .17))
        y = int(y0 + (y1 - y0) * .50)
        pts = [(x, y - 48), (x - 20, y + 6), (x + 2, y + 4), (x - 14, y + 52),
               (x + 30, y - 6), (x + 8, y - 2), (x + 26, y - 48)]
        d.polygon(pts, fill=alpha(color, 165))
        d.line(pts + [pts[0]], fill=alpha(NAVY, 150), width=5, joint="curve")


def stripes(img, bbox, color):
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = bbox
    for i in range(5):
        x = int(x0 + (x1 - x0) * (.25 + i * .13))
        d.polygon([(x, y0 + 30), (x + 18, y0 + 30), (x - 42, y1 - 30), (x - 60, y1 - 30)],
                  fill=alpha(color, 105))


def blind(img, bbox):
    d = ImageDraw.Draw(img)
    x, y = fp(bbox, .76, .44)
    for ex in (x - 34, x + 34):
        d.arc((ex - 20, y - 18, ex + 20, y + 18), 190, 350, fill=NAVY, width=8)
    for pts in [[(x + 58, y + 24), (x + 118, y + 42), (x + 148, y + 80)],
                [(x + 58, y + 42), (x + 112, y + 70), (x + 132, y + 106)]]:
        d.line(pts, fill=alpha((244, 164, 176), 220), width=7, joint="curve")


# ── recipes ───────────────────────────────────────────────────────────────
def donor_path(name):
    for base, folder in [(name, CRE), (name, FISH), (name, GEN)]:
        for ext in (".png", ".jpg"):
            p = folder / f"{base}{ext}"
            if p.exists():
                return p
    raise FileNotFoundError(name)


RECIPES = [
    dict(id="sandlance", donor="oarfish", hue=98, sat=95, flip=False, yscale=0.62,
         features=[lambda im, b: stripes(im, b, (92, 160, 198))]),
    dict(id="sunfins", donor="fish_gold", hue=12, sat=190, flip=False,
         features=[lambda im, b: sail(im, b, (255, 212, 108))]),
    dict(id="tideking", donor="A_single_cute_cartoon_whale_ch_2026-11-28T00-43-04", hue=96, sat=150,
         features=[lambda im, b: crown(im, b), lambda im, b: speckles(im, b, (255, 246, 206), 14, (3, 6))]),
    dict(id="coralgoby", donor="clownfish", hue=75, sat=100, flip=True,
         features=[lambda im, b: speckles(im, b, (255, 152, 168), 18, (5, 11))]),
    dict(id="pearlveil", donor="oarfish", hue=142, sat=120, flip=False,
         features=[lambda im, b: ribbons(im, b, (255, 214, 238)),
                   lambda im, b: speckles(im, b, (255, 248, 226), 18, (4, 8))]),
    dict(id="coralkirin", donor="gulper", hue=168, sat=160, flip=False,
         features=[lambda im, b: antlers(im, b), lambda im, b: armor(im, b)]),
    dict(id="sailfish", donor="oarfish", hue=104, sat=165, flip=False, yscale=0.82,
         features=[lambda im, b: sail(im, b, (142, 228, 250)), lambda im, b: bill(im, b)]),
    dict(id="stormfin", donor="deepray", hue=108, sat=140, flip=False,
         features=[lambda im, b: lightning(im, b, (178, 238, 255))]),
    dict(id="tridentwhale", donor="whaleshark", hue=112, sat=165, flip=False,
         features=[lambda im, b: trident_tail(im, b), lambda im, b: armor(im, b)]),
    dict(id="barreleye", donor="hatchetfish", hue=96, sat=135, flip=True,
         features=[lambda im, b: dome(im, b)]),
    dict(id="moonscale", donor="butterflyfish", hue=118, sat=145, flip=True,
         features=[lambda im, b: speckles(im, b, (235, 242, 255), 16, (7, 14))]),
    dict(id="duskserpent", donor="oarfish", hue=88, sat=145, flip=False,
         features=[lambda im, b: ribbons(im, b, (178, 240, 226)),
                   lambda im, b: speckles(im, b, (198, 252, 232), 22, (3, 7))]),
    dict(id="blackswallower", donor="gulper", hue=142, sat=80, flip=False,
         features=[lambda im, b: jaw(im, b), lambda im, b: speckles(im, b, (198, 138, 226), 20, (3, 7))]),
    dict(id="lanternknight", donor="deepangler", hue=6, sat=175, flip=True,
         features=[lambda im, b: armor(im, b)]),
    dict(id="midnightwhale", donor="A_single_cute_cartoon_whale_ch_2026-11-28T00-43-04", hue=124, sat=130,
         features=[lambda im, b: speckles(im, b, (190, 208, 255), 30, (2, 6))]),
    dict(id="hadalgoby", donor="sternoptyx", hue=96, sat=55, flip=True,
         features=[lambda im, b: blind(im, b)]),
    dict(id="starfin", donor="sternoptyx", hue=18, sat=140, flip=True,
         features=[lambda im, b: speckles(im, b, (255, 238, 160), 32, (3, 7))]),
    dict(id="echowhale", donor="A_single_cute_cartoon_whale_ch_2026-11-28T00-43-04", hue=84, sat=145,
         features=[lambda im, b: sonar(im, b, (164, 238, 218))]),
]


def make_blur(src):
    a = src.getchannel("A").filter(ImageFilter.GaussianBlur(2.2))
    solid = Image.new("RGBA", src.size, (104, 131, 170, 255))
    solid.putalpha(a)
    return solid


def main():
    for rec in RECIPES:
        donor = load_donor(donor_path(rec["donor"]), rec.get("flip", False))
        donor = recolor(donor, rec["hue"], rec.get("sat", 135))
        img, bbox = fit(donor, yscale=rec.get("yscale", 1.0))
        for fn in rec.get("features", []):
            fn(img, bbox)
        art = img.resize((512, 512), Image.Resampling.LANCZOS)
        art.save(OUT / f"{rec['id']}.png", optimize=True)
        make_blur(art).save(OUT / f"{rec['id']}_blur.png", optimize=True)
        print(rec["id"])


if __name__ == "__main__":
    main()
