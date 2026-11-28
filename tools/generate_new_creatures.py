#!/usr/bin/env python3
"""Generate the 18 new creature textures locally.

All creatures are drawn at 1024x1024 then downsampled to 512x512 PNG.
The body midline and tail stalk are locked to y=512 so the tail can never
be rendered higher than the body, and the head always points right.
"""

from __future__ import annotations

import math
import os
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "res" / "textures" / "creatures"
S = 1024
MID = 512
NAVY = (22, 48, 74, 255)
WHITE = (255, 255, 255, 255)


def rgba(color, alpha=255):
    return tuple(color[:3]) + (alpha,)


def bezier(p0, p1, p2, p3, steps=18):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        x = u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0]
        y = u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]
        pts.append((int(round(x)), int(round(y))))
    return pts


def clip(layer, mask):
    alpha = layer.getchannel("A")
    alpha = ImageChops.multiply(alpha, mask)
    layer.putalpha(alpha)
    return layer


def draw_poly(draw, pts, fill, outline=NAVY, width=12):
    draw.polygon(pts, fill=fill)
    if outline:
        draw.line(pts + [pts[0]], fill=outline, width=width, joint="curve")


def draw_tail(draw, kind, color, accent):
    if kind == "fluke":
        pts = [(232, MID - 24), (88, 402), (132, MID), (88, 620), (232, MID + 24)]
        draw_poly(draw, pts, color, NAVY, 14)
        draw.line([(190, MID), (120, 462)], fill=accent, width=7)
        draw.line([(190, MID), (120, 562)], fill=accent, width=7)
    elif kind == "ribbon":
        top = bezier((250, MID - 12), (180, 420), (110, 440), (72, MID), 16)
        bottom = bezier((250, MID + 12), (180, 604), (110, 584), (72, MID), 16)
        draw_poly(draw, top + list(reversed(bottom)), color, NAVY, 12)
        draw.line(top, fill=accent, width=5)
    elif kind == "long":
        pts = [(212, MID - 34), (72, 420), (112, MID), (72, 604), (212, MID + 34)]
        draw_poly(draw, pts, color, NAVY, 12)
        draw.line([(190, MID), (105, 468)], fill=accent, width=5)
        draw.line([(190, MID), (105, 556)], fill=accent, width=5)
    else:
        pts = [(220, MID - 34), (92, 398), (138, MID), (92, 626), (220, MID + 34)]
        draw_poly(draw, pts, color, NAVY, 14)
        draw.line([(190, MID), (118, 448)], fill=accent, width=6)
        draw.line([(190, MID), (118, 576)], fill=accent, width=6)


def draw_fin(draw, kind, color, accent):
    if kind == "sail":
        pts = [(310, 380), (470, 165), (660, 372)]
        draw_poly(draw, pts, accent, NAVY, 12)
        for i in range(1, 5):
            x = 350 + i * 60
            draw.line([(470, 185), (x, 372)], fill=rgba(WHITE, 120), width=6)
    elif kind == "wave":
        pts = [(330, 370), (455, 245), (530, 350), (610, 250), (690, 370)]
        draw_poly(draw, pts, accent, NAVY, 12)
    elif kind == "small":
        pts = [(360, 382), (470, 292), (570, 378)]
        draw_poly(draw, pts, accent, NAVY, 11)
    elif kind == "coral":
        pts = [(360, 380), (420, 270), (460, 330), (520, 230), (560, 372)]
        draw_poly(draw, pts, accent, NAVY, 11)
    elif kind == "none":
        return
    else:
        pts = [(360, 382), (480, 300), (590, 380)]
        draw_poly(draw, pts, accent, NAVY, 11)


def body_mask(kind):
    mask = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(mask)
    if kind == "whale":
        d.ellipse((150, 326, 872, 698), fill=255)
    elif kind == "slim":
        d.ellipse((190, 402, 860, 622), fill=255)
    else:
        d.ellipse((178, 360, 858, 664), fill=255)
    return mask


def draw_patterns(img, mask, spec):
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    color = tuple(spec["accent"])
    p = spec.get("pattern")
    if p == "stripes":
        for i in range(5):
            x = 260 + i * 105
            d.polygon([(x, 350), (x + 42, 350), (x - 38, 680), (x - 80, 680)], fill=rgba(color, 150))
    elif p == "spots":
        for i in range(13):
            a = i * 2.399
            x = 520 + math.cos(a) * (210 - (i % 4) * 26)
            y = MID + math.sin(a) * (100 - (i % 3) * 12)
            r = 10 + (i % 3) * 5
            d.ellipse((x - r, y - r, x + r, y + r), fill=rgba(color, 190))
    elif p == "scales":
        for row in range(4):
            for col in range(9):
                x = 260 + col * 62 + (row % 2) * 30
                y = 400 + row * 62
                d.arc((x - 28, y - 28, x + 28, y + 28), 15, 165, fill=rgba(color, 130), width=5)
    elif p == "stars":
        for i in range(16):
            a = i * 1.81
            x = 520 + math.cos(a) * (230 - (i % 5) * 22)
            y = MID + math.sin(a) * (105 - (i % 4) * 14)
            r = 4 + (i % 3) * 2
            d.ellipse((x - r, y - r, x + r, y + r), fill=rgba(color, 220))
    elif p == "waves":
        for i in range(3):
            y = 440 + i * 58
            pts = bezier((250, y), (390, y - 40), (570, y + 40), (790, y - 10), 20)
            d.line(pts, fill=rgba(color, 150), width=9)
    elif p == "plates":
        for i in range(4):
            x = 310 + i * 120
            d.line([(x, 390), (x - 20, 640)], fill=rgba(color, 130), width=8)
    elif p == "rune":
        for i in range(6):
            x = 300 + i * 78
            y = MID + (18 if i % 2 else -18)
            d.polygon([(x, y - 14), (x + 12, y), (x, y + 14), (x - 12, y)], fill=rgba(color, 180))
    elif p == "crescent":
        d.ellipse((570, 430, 690, 550), fill=rgba(color, 210))
        d.ellipse((600, 414, 720, 534), fill=(0, 0, 0, 0))
        # 用底图色补出月牙缺口，clip 时只保留月牙部分。
        d.ellipse((600, 414, 720, 534), fill=rgba(spec["base"], 255))
    elif p == "spark":
        for i in range(9):
            x = 300 + i * 60
            y = MID + int(math.sin(i * 1.7) * 70)
            r = 5 + (i % 3) * 2
            d.ellipse((x - r, y - r, x + r, y + r), fill=rgba(color, 210))
    img.alpha_composite(clip(layer, mask))


def draw_accessories(img, spec):
    d = ImageDraw.Draw(img)
    kind = spec.get("accessory")
    if kind == "crown":
        for i in range(3):
            x = 690 + i * 38
            d.polygon([(x - 22, 390), (x, 330), (x + 22, 390)], fill=(255, 215, 110, 255), outline=NAVY)
            d.ellipse((x - 6, 318, x + 6, 330), fill=(255, 248, 210, 255))
    elif kind == "horns":
        d.line([(700, 390), (670, 300), (710, 344)], fill=NAVY, width=16, joint="curve")
        d.line([(750, 390), (790, 300), (770, 350)], fill=NAVY, width=16, joint="curve")
        d.line([(700, 386), (678, 310), (712, 348)], fill=(255, 188, 206, 255), width=8, joint="curve")
        d.line([(750, 386), (784, 310), (768, 352)], fill=(255, 188, 206, 255), width=8, joint="curve")
    elif kind == "bill":
        d.polygon([(790, 480), (990, 470), (790, 510)], fill=(142, 228, 250, 255), outline=NAVY)
    elif kind == "lantern":
        d.line([(710, 370), (748, 260)], fill=NAVY, width=12)
        d.ellipse((724, 214, 780, 270), fill=(255, 232, 140, 255), outline=NAVY, width=10)
        d.ellipse((742, 232, 760, 250), fill=(255, 250, 210, 255))
    elif kind == "trident":
        d.line([(728, 350), (728, 282)], fill=(255, 218, 120, 255), width=12)
        d.line([(690, 300), (766, 300)], fill=(255, 218, 120, 255), width=12)
        for x in (690, 728, 766):
            d.line([(x, 300), (x, 268)], fill=(255, 218, 120, 255), width=10)
    elif kind == "dome":
        d.ellipse((660, 378, 830, 510), fill=(186, 236, 246, 145), outline=(22, 48, 74, 220), width=9)
        d.ellipse((700, 414, 752, 466), fill=(92, 198, 104, 255), outline=NAVY, width=7)
        d.ellipse((718, 428, 734, 444), fill=(20, 44, 40, 255))
    elif kind == "jaw":
        d.polygon([(790, 548), (870, 560), (842, 606), (778, 590)], fill=(88, 40, 96, 255), outline=NAVY)
        for x in (796, 820, 844):
            d.polygon([(x, 552), (x + 12, 578), (x + 24, 552)], fill=(255, 250, 235, 255))
    elif kind == "sound":
        for i in range(3):
            d.arc((770 + i * 24, 470 - i * 18, 830 + i * 24, 554 + i * 18), 280, 80, fill=(150, 245, 232, 200), width=8)


def draw_face(img, spec):
    d = ImageDraw.Draw(img)
    if spec.get("body") == "whale":
        ex, ey = 700, 472
        er = 34
    else:
        ex, ey = 704, 470
        er = 32
    d.ellipse((ex - er, ey - er, ex + er, ey + er), fill=(255, 255, 255, 250), outline=NAVY, width=6)
    d.ellipse((ex - 12, ey - 16, ex + 14, ey + 18), fill=(26, 46, 66, 255))
    d.ellipse((ex - 9, ey - 11, ex - 1, ey - 3), fill=(255, 255, 255, 255))
    d.ellipse((ex - 72, ey + 54, ex - 30, ey + 78), fill=(255, 142, 166, 100))
    d.arc((ex + 12, ey + 20, ex + 86, ey + 82), 25, 145, fill=NAVY, width=8)


def render(spec):
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    body = spec["body"]
    base = tuple(spec["base"])
    accent = tuple(spec["accent"])
    tail_kind = spec.get("tail", "fork")

    draw_tail(d, tail_kind, base, accent)
    draw_fin(d, spec.get("fin", "small"), base, accent)

    if body == "whale":
        box = (150, 326, 872, 698)
    elif body == "slim":
        box = (190, 402, 860, 622)
    else:
        box = (178, 360, 858, 664)
    d.ellipse(box, fill=base, outline=NAVY, width=14)
    mask = body_mask(body)

    highlight = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    hd = ImageDraw.Draw(highlight)
    hd.ellipse((box[0] + 26, box[1] + 18, box[2] - 40, MID - 14), fill=(255, 255, 255, 58))
    hd.ellipse((box[0] + 40, MID + 20, box[2] - 60, box[3] - 26), fill=rgba(spec.get("belly", (244, 238, 214)), 150))
    img.alpha_composite(clip(highlight, mask))
    draw_patterns(img, mask, spec)

    # 胸鳍画在身体上，根部落在身体中线下缘，保持水平姿态。
    d = ImageDraw.Draw(img)
    pec = bezier((520, 520), (560, 620), (650, 640), (660, 548), 12)
    d.line(pec + [(520, 520)], fill=NAVY, width=10, joint="curve")
    d.polygon(pec + [(520, 520)], fill=rgba(accent, 210))
    draw_accessories(img, spec)
    draw_face(img, spec)

    small = img.resize((512, 512), Image.Resampling.LANCZOS)
    return small


SPECS = [
    dict(id="sandlance", name="银针鱼", body="slim", base=(176, 204, 218), accent=(92, 154, 190), belly=(244, 248, 246), pattern="stripes", fin="small", tail="fork"),
    dict(id="sunfins", name="金帆鱼", body="normal", base=(255, 190, 92), accent=(255, 228, 144), belly=(255, 244, 210), pattern="waves", fin="sail", tail="fork"),
    dict(id="tideking", name="潮汐王鲸", body="whale", base=(126, 196, 226), accent=(64, 144, 192), belly=(236, 250, 250), pattern="waves", fin="none", tail="fluke", accessory="crown"),
    dict(id="coralgoby", name="珊瑚虾虎", body="normal", base=(136, 220, 194), accent=(255, 152, 166), belly=(236, 250, 236), pattern="spots", fin="small", tail="fork"),
    dict(id="pearlveil", name="珠纱仙鱼", body="normal", base=(206, 190, 244), accent=(255, 220, 238), belly=(250, 244, 255), pattern="spots", fin="ribbon", tail="ribbon"),
    dict(id="coralkirin", name="珊瑚麒麟", body="normal", base=(255, 160, 188), accent=(255, 220, 128), belly=(255, 238, 224), pattern="scales", fin="coral", tail="fork", accessory="horns"),
    dict(id="sailfish", name="蓝枪鱼", body="slim", base=(84, 170, 226), accent=(142, 228, 250), belly=(226, 246, 255), pattern="stripes", fin="sail", tail="long", accessory="bill"),
    dict(id="stormfin", name="风暴信使", body="normal", base=(74, 110, 156), accent=(154, 220, 236), belly=(216, 238, 246), pattern="rune", fin="wave", tail="long"),
    dict(id="tridentwhale", name="海皇戟鲸", body="whale", base=(70, 116, 190), accent=(255, 216, 128), belly=(232, 244, 255), pattern="plates", fin="none", tail="fluke", accessory="trident"),
    dict(id="barreleye", name="桶眼鱼", body="normal", base=(72, 104, 150), accent=(126, 200, 220), belly=(190, 218, 228), pattern="spots", fin="small", tail="fork", accessory="dome"),
    dict(id="moonscale", name="月鳞鱼", body="normal", base=(92, 122, 200), accent=(224, 232, 255), belly=(210, 224, 248), pattern="crescent", fin="small", tail="fork"),
    dict(id="duskserpent", name="幽蓝海鲲", body="slim", base=(68, 152, 168), accent=(178, 240, 226), belly=(202, 238, 232), pattern="rune", fin="wave", tail="long"),
    dict(id="blackswallower", name="黑吞鱼", body="normal", base=(76, 62, 104), accent=(186, 128, 214), belly=(150, 126, 170), pattern="spark", fin="small", tail="fork", accessory="jaw"),
    dict(id="lanternknight", name="灯铠鱼", body="normal", base=(148, 74, 94), accent=(255, 216, 130), belly=(236, 186, 156), pattern="plates", fin="small", tail="fork", accessory="lantern"),
    dict(id="midnightwhale", name="冥夜巨鲸", body="whale", base=(54, 72, 132), accent=(164, 176, 236), belly=(192, 206, 238), pattern="stars", fin="none", tail="fluke"),
    dict(id="hadalgoby", name="海沟盲虾虎", body="normal", base=(216, 204, 210), accent=(244, 164, 176), belly=(248, 240, 236), pattern="spots", fin="small", tail="fork"),
    dict(id="starfin", name="星砂鱼", body="normal", base=(92, 126, 208), accent=(238, 224, 150), belly=(206, 222, 250), pattern="stars", fin="ribbon", tail="ribbon"),
    dict(id="echowhale", name="回声巨鲸", body="whale", base=(88, 188, 176), accent=(164, 238, 218), belly=(220, 248, 238), pattern="waves", fin="none", tail="fluke", accessory="sound"),
]


def make_blur(src):
    alpha = src.getchannel("A").filter(ImageFilter.GaussianBlur(2.4))
    solid = Image.new("RGBA", src.size, (104, 131, 170, 255))
    solid.putalpha(alpha)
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
