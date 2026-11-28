#!/usr/bin/env python3
"""High-variance local creature art pipeline.

The previous generator produced identical flat fish. This version gives every
species its own silhouette, fins, pattern and integrated feature parts while
keeping all creatures head-right / tail-left and centred on y=512.
"""

from __future__ import annotations

import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "res" / "textures" / "creatures"
S = 1024
MID = 512
NAVY = (18, 42, 68, 255)
NAVY_SOFT = (32, 62, 92, 255)
WHITE = (255, 255, 255, 255)


def rgb(c):
    return tuple(c[:3]) + (255,)


def alpha(c, a):
    return tuple(c[:3]) + (a,)


def mix(a, b, t):
    return tuple(int(round(a[i] * (1 - t) + b[i] * t)) for i in range(3)) + (255,)


def cubic(p0, p1, p2, p3, n=18):
    pts = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        x = u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0]
        y = u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]
        pts.append((int(round(x)), int(round(y))))
    return pts


def ellipse_path(box, n=96):
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    rx, ry = (x1 - x0) / 2, (y1 - y0) / 2
    return [(int(cx + rx * math.cos(2 * math.pi * i / n)),
             int(cy + ry * math.sin(2 * math.pi * i / n))) for i in range(n)]


def poly_mask(pts, size=S):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    return m


def gradient_layer(pts, top, bottom, opacity=255):
    mask = poly_mask(pts)
    box = mask.getbbox()
    if not box:
        return Image.new("RGBA", (S, S), (0, 0, 0, 0))
    y0, y1 = box[1], box[3]
    ys = np.arange(S, dtype=np.float32)[:, None]
    t = np.clip((ys - y0) / max(1, y1 - y0), 0, 1)[..., None]
    col = np.array(top[:3], dtype=np.float32)[None, None, :] * (1 - t)
    col += np.array(bottom[:3], dtype=np.float32)[None, None, :] * t
    arr = np.zeros((S, S, 4), dtype=np.uint8)
    arr[:, :, :3] = np.clip(col, 0, 255).astype(np.uint8)
    arr[:, :, 3] = opacity
    layer = Image.fromarray(arr, "RGBA")
    layer.putalpha(ImageChops.multiply(layer.getchannel("A"), mask))
    return layer


def shape(img, pts, top, bottom=None, outline=NAVY, width=24, opacity=255,
          texture=False, seed=0):
    layer = gradient_layer(pts, top, bottom or top, opacity)
    if texture:
        layer = watercolor(layer, seed)
    img.alpha_composite(layer)
    if outline and width:
        d = ImageDraw.Draw(img)
        d.line(list(pts) + [pts[0]], fill=outline, width=width, joint="curve")
    return poly_mask(pts)


def watercolor(layer, seed):
    rng = np.random.default_rng(seed)
    noise = rng.normal(0, 14, (S // 4, S // 4)).astype(np.float32)
    noise = np.repeat(np.repeat(noise, 4, axis=0), 4, axis=1)
    noise_img = Image.fromarray(np.clip(noise + 128, 0, 255).astype(np.uint8), "L")
    noise = np.asarray(noise_img.filter(ImageFilter.GaussianBlur(9)), dtype=np.float32) - 128
    arr = np.asarray(layer).copy().astype(np.float32)
    arr[:, :, :3] = np.clip(arr[:, :, :3] + noise[..., None], 0, 255)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def clipped_layer(img, mask, draw_fn):
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(layer))
    layer.putalpha(ImageChops.multiply(layer.getchannel("A"), mask))
    img.alpha_composite(layer)


# ── silhouettes ───────────────────────────────────────────────────────────
def body_path(kind):
    if kind == "slim":
        return (cubic((214, MID), (320, 456), (700, 450), (884, 488))
                + cubic((884, 488), (950, 500), (950, 524), (884, 536))[1:]
                + cubic((884, 536), (700, 574), (320, 568), (214, MID))[1:])
    if kind == "deep":
        return (cubic((196, MID), (254, 268), (704, 250), (884, 438))
                + cubic((884, 438), (970, 478), (970, 546), (884, 586))[1:]
                + cubic((884, 586), (704, 774), (254, 756), (196, MID))[1:])
    if kind == "whale":
        return (cubic((186, MID), (250, 318), (690, 286), (872, 430))
                + cubic((872, 430), (952, 474), (952, 552), (872, 594))[1:]
                + cubic((872, 594), (690, 738), (250, 706), (186, MID))[1:])
    if kind == "goby":
        return (cubic((206, MID), (280, 356), (760, 300), (906, 414))
                + cubic((906, 414), (986, 462), (986, 556), (906, 606))[1:]
                + cubic((906, 606), (720, 706), (280, 668), (206, MID))[1:])
    if kind == "serpent":
        return (cubic((170, MID), (300, 474), (720, 462), (910, 490))
                + cubic((910, 490), (960, 498), (960, 526), (910, 534))[1:]
                + cubic((910, 534), (720, 562), (300, 550), (170, MID))[1:])
    if kind == "angler":
        return (cubic((202, MID), (244, 292), (690, 274), (874, 414))
                + cubic((874, 414), (964, 456), (964, 580), (874, 620))[1:]
                + cubic((874, 620), (690, 760), (244, 732), (202, MID))[1:])
    if kind == "kirin":
        return (cubic((196, MID), (270, 332), (690, 306), (876, 436))
                + cubic((876, 436), (948, 474), (948, 550), (876, 590))[1:]
                + cubic((876, 590), (690, 716), (270, 692), (196, MID))[1:])
    if kind == "ray":
        return (cubic((210, MID), (310, 430), (650, 300), (900, 460))
                + cubic((900, 460), (958, 490), (958, 536), (900, 562))[1:]
                + cubic((900, 562), (650, 724), (310, 594), (210, MID))[1:])
    return (cubic((206, MID), (280, 360), (700, 342), (884, 462))
            + cubic((884, 462), (950, 490), (950, 534), (884, 562))[1:]
            + cubic((884, 562), (700, 682), (280, 664), (206, MID))[1:])


def tail_path(kind):
    if kind == "fluke":
        return [(232, MID - 16)] + cubic((232, MID - 16), (150, 392), (86, 372), (70, 458)) + [
            (150, MID)] + list(reversed(cubic((70, 566), (86, 652), (150, 632), (232, MID + 16))))
    if kind == "trident":
        return [(224, MID - 18), (96, 426), (126, MID), (58, 458), (92, MID), (58, 566), (126, MID), (96, 598), (224, MID + 18)]
    if kind == "ribbon":
        top = cubic((236, MID - 10), (150, 430), (90, 436), (54, 502))
        bottom = cubic((236, MID + 10), (150, 594), (90, 588), (54, 522))
        return top + list(reversed(bottom)) + [(54, 502), (54, 522)]
    if kind == "fan":
        return [(226, MID - 30)] + cubic((226, MID - 30), (120, 354), (60, 386), (72, 512)) \
            + cubic((72, 512), (60, 638), (120, 670), (226, MID + 30))[1:]
    if kind == "long":
        return [(218, MID - 24), (92, 428), (130, MID), (60, 456), (88, MID), (60, 568), (130, MID), (92, 596), (218, MID + 24)]
    if kind == "spade":
        return [(228, MID - 22), (92, 410), (128, MID), (92, 614), (228, MID + 22)]
    return [(224, MID - 30), (92, 392), (142, MID), (92, 632), (224, MID + 30)]


def dorsal_path(kind):
    if kind == "sail":
        return [(300, 420)] + cubic((300, 420), (420, 158), (630, 178), (730, 402))
    if kind == "wave":
        return [(300, 418), (390, 318), (452, 382), (526, 286), (598, 372), (676, 304), (740, 416)]
    if kind == "coral":
        return [(318, 408), (386, 286), (426, 344), (488, 244), (526, 330), (594, 252), (636, 372), (706, 408)]
    if kind == "ribbon":
        top = cubic((276, 470), (390, 250), (650, 220), (782, 398))
        bottom = cubic((782, 398), (620, 346), (420, 372), (276, 470))
        return top + bottom[1:]
    if kind == "spine":
        pts = [(300, 420)]
        for i in range(7):
            x = 330 + i * 58
            pts += [(x, 420 - (70 if i % 2 else 40)), (x + 26, 420)]
        return pts
    if kind == "small":
        return [(338, 404), (460, 320), (600, 396)]
    return None


def pectoral_path(kind):
    if kind == "fan":
        return cubic((520, 530), (560, 650), (700, 690), (720, 556)) + [(520, 530)]
    if kind == "wide":
        return cubic((500, 526), (540, 680), (730, 700), (748, 548)) + [(500, 526)]
    if kind == "blade":
        return cubic((512, 530), (580, 632), (684, 650), (700, 550)) + [(512, 530)]
    return cubic((514, 528), (556, 626), (650, 646), (668, 546)) + [(514, 528)]


def fin_rays(img, kind):
    """Draws pale structural rays so fins read as fins, not flat triangles."""
    d = ImageDraw.Draw(img)
    if kind == "sail":
        for x in range(330, 700, 52):
            d.line([(x, 418), (470, 176)], fill=alpha(WHITE, 135), width=7)
    elif kind == "fan":
        for x in range(250, 820, 66):
            d.line([(x, 514), (x - 20, 410)], fill=alpha(WHITE, 120), width=6)
    elif kind == "wave":
        for x in (380, 470, 560, 650):
            d.line([(x, 410), (x + 10, 316)], fill=alpha(WHITE, 120), width=6)
    elif kind == "coral":
        for x, y in [(386, 286), (488, 244), (594, 252), (660, 330)]:
            d.line([(x + 20, 408), (x, y)], fill=alpha(WHITE, 125), width=6)
    elif kind == "ribbon":
        for x in range(340, 760, 70):
            d.line([(x, 466), (x + 30, 318)], fill=alpha(WHITE, 105), width=5)
    elif kind == "spine":
        for i in range(7):
            x = 356 + i * 58
            d.line([(x, 420), (x, 420 - (78 if i % 2 else 48))], fill=alpha(WHITE, 120), width=5)


def tail_rays(img, kind):
    d = ImageDraw.Draw(img)
    if kind in ("fork", "long", "spade", "trident"):
        for y in (450, 512, 574):
            d.line([(212, MID), (110, y)], fill=alpha(WHITE, 110), width=6)
    elif kind in ("fan", "fluke"):
        for y in (420, 470, 554, 604):
            d.line([(218, MID), (110, y)], fill=alpha(WHITE, 100), width=5)


# ── patterns ──────────────────────────────────────────────────────────────
def add_patterns(img, mask, spec):
    kind = spec.get("pattern")
    if not kind:
        return
    col = spec["accent"]
    seed = spec.get("seed", 1)

    def paint(d):
        if kind == "stripes":
            for i in range(6):
                x = 300 + i * 96
                d.polygon([(x, 330), (x + 34, 330), (x - 46, 690), (x - 80, 690)], fill=alpha(col, 175))
        elif kind == "waves":
            for i in range(3):
                y = 430 + i * 62
                pts = cubic((250, y), (390, y - 52), (590, y + 48), (820, y - 8), 22)
                d.line(pts, fill=alpha(col, 210), width=11)
        elif kind == "scales":
            for row in range(5):
                for c in range(10):
                    x = 280 + c * 60 + (row % 2) * 28
                    y = 386 + row * 54
                    d.arc((x - 27, y - 27, x + 27, y + 27), 18, 162, fill=alpha(col, 175), width=6)
        elif kind == "spots":
            rng = random.Random(seed)
            for _ in range(22):
                x = rng.randint(290, 820)
                y = rng.randint(390, 630)
                r = rng.randint(7, 18)
                d.ellipse((x - r, y - r, x + r, y + r), fill=alpha(col, 220))
        elif kind == "stars":
            rng = random.Random(seed)
            for _ in range(26):
                x = rng.randint(270, 830)
                y = rng.randint(370, 650)
                r = rng.randint(3, 8)
                d.ellipse((x - r, y - r, x + r, y + r), fill=alpha(col, 245))
        elif kind == "crescent":
            for cx, cy, r in [(610, 470, 58), (760, 540, 34)]:
                d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=alpha(col, 240))
                d.ellipse((cx - r + 18, cy - r - 10, cx + r + 18, cy + r - 10), fill=alpha(spec["base"], 255))
        elif kind == "lightning":
            for x in (380, 540, 700):
                d.polygon([(x, 380), (x - 34, 500), (x + 2, 496), (x - 26, 610),
                           (x + 48, 470), (x + 10, 476), (x + 42, 380)], fill=alpha(col, 185))
        elif kind == "plates":
            for i in range(5):
                x = 320 + i * 112
                d.arc((x - 62, 370, x + 62, 650), 250, 290, fill=alpha(col, 200), width=10)
        elif kind == "rune":
            for i in range(7):
                x = 310 + i * 78
                y = MID + (22 if i % 2 else -22)
                d.polygon([(x, y - 13), (x + 11, y), (x, y + 13), (x - 11, y)], fill=alpha(col, 220))
        elif kind == "speckle":
            rng = random.Random(seed)
            for _ in range(34):
                x = rng.randint(260, 840)
                y = rng.randint(390, 630)
                r = rng.randint(2, 5)
                d.ellipse((x - r, y - r, x + r, y + r), fill=alpha(col, 240))
        elif kind == "belly_glow":
            for i in range(5):
                x = 330 + i * 110
                d.line([(x, 570), (x + 16, 645)], fill=alpha(col, 170), width=7)
        elif kind == "pearls":
            for i in range(9):
                x = 330 + i * 62
                y = 430 + int(math.sin(i * 1.1) * 44)
                r = 9 + (i % 3) * 3
                d.ellipse((x - r, y - r, x + r, y + r), fill=alpha(col, 215))
    clipped_layer(img, mask, paint)


# ── face and integrated features ─────────────────────────────────────────
def face(img, ex=756, ey=474, er=46, smile=True, blush=True, closed=False, tiny=False):
    d = ImageDraw.Draw(img)
    if tiny:
        er = 30
    if closed:
        d.arc((ex - er, ey - er // 2, ex + er, ey + er // 2), 15, 165, fill=NAVY, width=8)
    else:
        d.ellipse((ex - er, ey - er, ex + er, ey + er), fill=WHITE, outline=NAVY, width=7)
        pr = int(er * 0.48)
        d.ellipse((ex - pr, ey - pr, ex + pr, ey + pr), fill=(23, 46, 68, 255))
        d.ellipse((ex - pr + 3, ey - pr + 3, ex - pr + 12, ey - pr + 12), fill=WHITE)
    if blush:
        d.ellipse((ex - 76, ey + 52, ex - 34, ey + 78), fill=(255, 146, 166, 95))
    if smile:
        d.arc((ex + 10, ey + 18, ex + 82, ey + 78), 22, 148, fill=NAVY, width=7)


def accessory(img, kind, spec):
    d = ImageDraw.Draw(img)
    if kind == "sailbill":
        d.polygon([(848, 482), (1006, 468), (850, 512)], fill=mix(spec["base"], WHITE, .45), outline=NAVY)
        d.line([(860, 488), (986, 476)], fill=alpha(WHITE, 160), width=6)
    elif kind == "pearl_crest":
        for x, y, r in [(720, 350, 20), (762, 326, 25), (804, 350, 19)]:
            d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 244, 206, 255), outline=NAVY, width=6)
    elif kind == "antlers":
        for pts in [[(744, 384), (716, 288), (682, 246)], [(786, 382), (812, 284), (852, 250)],
                    [(728, 330), (690, 312)], [(812, 326), (850, 310)]]:
            d.line(pts, fill=NAVY, width=18, joint="curve")
            d.line([(p[0], p[1] + 3) for p in pts], fill=(255, 196, 214, 255), width=9, joint="curve")
    elif kind == "whiskers":
        for pts in [[(856, 522), (930, 520), (970, 552)], [(856, 540), (920, 556), (946, 596)]]:
            d.line(pts, fill=NAVY, width=8, joint="curve")
    elif kind == "dome":
        d.ellipse((646, 360, 870, 520), fill=(188, 238, 246, 120), outline=NAVY_SOFT, width=9)
        for ex in (716, 790):
            d.ellipse((ex - 22, 410, ex + 22, 454), fill=(128, 214, 106, 255), outline=NAVY, width=6)
            d.ellipse((ex - 8, 420, ex + 8, 436), fill=(24, 52, 46, 255))
    elif kind == "lantern":
        d.line([(742, 356), (806, 242)], fill=NAVY, width=13)
        d.ellipse((778, 190, 852, 264), fill=(255, 228, 132, 255), outline=NAVY, width=10)
        d.ellipse((798, 210, 832, 244), fill=(255, 252, 218, 255))
    elif kind == "open_jaw":
        d.polygon([(846, 526), (952, 554), (918, 632), (826, 592)], fill=(52, 28, 62, 255), outline=NAVY, width=10)
        for x in (850, 878, 906):
            d.polygon([(x, 536), (x + 12, 566), (x + 24, 536)], fill=WHITE)
    elif kind == "armor_crest":
        for i in range(4):
            x = 620 + i * 58
            d.polygon([(x, 372), (x + 24, 330), (x + 48, 372)], fill=(255, 218, 142, 255), outline=NAVY, width=5)
    elif kind == "blind":
        d.arc((714, 458, 760, 494), 190, 350, fill=NAVY, width=8)
        d.arc((782, 458, 828, 494), 190, 350, fill=NAVY, width=8)
        for pts in [[(850, 524), (918, 542), (954, 580)], [(850, 540), (910, 570), (930, 610)]]:
            d.line(pts, fill=alpha(spec["accent"], 210), width=7, joint="curve")
    elif kind == "sonar":
        for i in range(3):
            r = 44 + i * 30
            d.arc((860 - r, 472 - r, 860 + r, 472 + r), 300, 60, fill=alpha(spec["accent"], 125), width=7)


# ── one renderer ──────────────────────────────────────────────────────────
def render(spec):
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    base = spec["base"]
    accent = spec["accent"]
    belly = spec.get("belly", mix(base, WHITE, .55))

    tail_pts = tail_path(spec.get("tail", "fork"))
    shape(img, tail_pts, mix(base, accent, .35), base, width=20, texture=True, seed=spec.get("seed", 1))
    tail_rays(img, spec.get("tail", "fork"))

    fin_kind = spec.get("fin")
    if fin_kind:
        fin_pts = dorsal_path(fin_kind)
        if fin_pts:
            shape(img, fin_pts, mix(accent, WHITE, .28), accent, width=20, texture=True,
                  seed=spec.get("seed", 2) + 7)
            fin_rays(img, fin_kind)

    body_pts = body_path(spec.get("body", "normal"))
    top = mix(base, (14, 30, 50), .20)
    bottom = mix(belly, WHITE, .08)
    mask = shape(img, body_pts, top, bottom, width=24, texture=True, seed=spec.get("seed", 3) + 19)

    # sculpted volume: top-left specular highlight and lower-body shadow
    def shine(d):
        d.ellipse((270, 350, 770, 448), fill=alpha(WHITE, 92))
        d.ellipse((320, 560, 830, 682), fill=alpha(mix(belly, (40, 70, 100), .22), 105))
    clipped_layer(img, mask, shine)

    add_patterns(img, mask, spec)

    pec = pectoral_path(spec.get("pectoral", "small"))
    shape(img, pec, mix(accent, WHITE, .18), accent, width=10, opacity=235)

    if spec.get("accessory"):
        accessory(img, spec["accessory"], spec)

    face_args = dict(spec.get("face", {}))
    face(img, **face_args)
    return img.resize((512, 512), Image.Resampling.LANCZOS)


SPECS = [
    dict(id="sandlance", name="银针鱼", body="slim", base=(168, 204, 222), accent=(82, 152, 194),
         belly=(242, 249, 248), pattern="stripes", fin="small", tail="fork", pectoral="blade", seed=11,
         face=dict(ex=782, ey=480, er=34, tiny=True)),
    dict(id="sunfins", name="金帆鱼", body="deep", base=(255, 186, 84), accent=(255, 224, 136),
         belly=(255, 244, 208), pattern="scales", fin="sail", tail="fan", pectoral="fan", seed=21),
    dict(id="tideking", name="潮汐王鲸", body="whale", base=(126, 196, 226), accent=(64, 144, 192),
         belly=(236, 250, 250), pattern="waves", fin="small", tail="fluke", pectoral="wide",
         accessory="pearl_crest", seed=31, face=dict(ex=772, ey=468, er=48)),

    dict(id="coralgoby", name="珊瑚虾虎", body="goby", base=(128, 216, 190), accent=(255, 150, 168),
         belly=(238, 250, 238), pattern="spots", fin="small", tail="fan", pectoral="fan", seed=41,
         face=dict(ex=790, ey=452, er=48)),
    dict(id="pearlveil", name="珠纱仙鱼", body="serpent", base=(210, 192, 244), accent=(255, 214, 238),
         belly=(250, 242, 255), pattern="pearls", fin="ribbon", tail="ribbon", pectoral="fan", seed=51),
    dict(id="coralkirin", name="珊瑚麒麟", body="kirin", base=(255, 156, 184), accent=(255, 218, 126),
         belly=(255, 238, 222), pattern="scales", fin="coral", tail="fan", pectoral="wide",
         accessory="antlers", seed=61),

    dict(id="sailfish", name="蓝枪鱼", body="slim", base=(82, 166, 224), accent=(142, 228, 250),
         belly=(226, 246, 255), pattern="stripes", fin="sail", tail="long", pectoral="blade",
         accessory="sailbill", seed=71, face=dict(ex=780, ey=476, er=38)),
    dict(id="stormfin", name="风暴信使", body="ray", base=(74, 110, 156), accent=(154, 220, 236),
         belly=(216, 238, 246), pattern="lightning", fin="wave", tail="long", pectoral="wide", seed=81),
    dict(id="tridentwhale", name="海皇戟鲸", body="whale", base=(70, 116, 190), accent=(255, 216, 128),
         belly=(232, 244, 255), pattern="plates", fin="none", tail="trident", pectoral="wide",
         accessory="armor_crest", seed=91, face=dict(ex=776, ey=470, er=36)),

    dict(id="barreleye", name="桶眼鱼", body="deep", base=(72, 104, 150), accent=(126, 200, 220),
         belly=(190, 218, 228), pattern="speckle", fin="small", tail="fork", pectoral="small",
         accessory="dome", seed=101, face=dict(closed=True, ex=754, ey=474, er=36)),
    dict(id="moonscale", name="月鳞鱼", body="deep", base=(92, 122, 200), accent=(224, 232, 255),
         belly=(210, 224, 248), pattern="crescent", fin="ribbon", tail="fan", pectoral="fan", seed=111),
    dict(id="duskserpent", name="幽蓝海鲲", body="serpent", base=(68, 152, 168), accent=(178, 240, 226),
         belly=(202, 238, 232), pattern="rune", fin="ribbon", tail="ribbon", pectoral="blade",
         accessory="whiskers", seed=121),

    dict(id="blackswallower", name="黑吞鱼", body="angler", base=(76, 62, 104), accent=(186, 128, 214),
         belly=(150, 126, 170), pattern="stars", fin="spine", tail="spade", pectoral="small",
         accessory="open_jaw", seed=131, face=dict(ex=746, ey=432, er=28, tiny=True)),
    dict(id="lanternknight", name="灯铠鱼", body="angler", base=(148, 74, 94), accent=(255, 216, 130),
         belly=(236, 186, 156), pattern="plates", fin="spine", tail="fork", pectoral="blade",
         accessory="lantern", seed=141, face=dict(ex=760, ey=470, er=40)),
    dict(id="midnightwhale", name="冥夜巨鲸", body="whale", base=(54, 72, 132), accent=(164, 176, 236),
         belly=(192, 206, 238), pattern="stars", fin="small", tail="fluke", pectoral="wide",
         accessory="sonar", seed=151, face=dict(ex=770, ey=468, er=40)),

    dict(id="hadalgoby", name="海沟盲虾虎", body="serpent", base=(216, 204, 210), accent=(244, 164, 176),
         belly=(248, 240, 236), pattern="speckle", fin="small", tail="fan", pectoral="small",
         accessory="blind", seed=161, face=dict(closed=True, ex=752, ey=476, er=30)),
    dict(id="starfin", name="星砂鱼", body="deep", base=(92, 126, 208), accent=(238, 224, 150),
         belly=(206, 222, 250), pattern="stars", fin="fan" if False else "wave", tail="fan",
         pectoral="fan", seed=171),
    dict(id="echowhale", name="回声巨鲸", body="whale", base=(88, 188, 176), accent=(164, 238, 218),
         belly=(220, 248, 238), pattern="waves", fin="small", tail="fluke", pectoral="wide",
         accessory="sonar", seed=181, face=dict(ex=772, ey=468, er=48)),
]


def make_blur(src):
    a = src.getchannel("A").filter(ImageFilter.GaussianBlur(2.2))
    solid = Image.new("RGBA", src.size, (104, 131, 170, 255))
    solid.putalpha(a)
    return solid


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for spec in SPECS:
        art = render(spec)
        art.save(OUT / f"{spec['id']}.png", optimize=True)
        make_blur(art).save(OUT / f"{spec['id']}_blur.png", optimize=True)
        print(f"{spec['id']}: {spec['name']}")


if __name__ == "__main__":
    main()
