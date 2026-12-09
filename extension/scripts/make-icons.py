#!/usr/bin/env python3
"""Makes the extension's toolbar and store icons from the Mac app's icon, so both carry the same logo.

    ../scripts/build.sh            # renders build/AppIcon.iconset (from the repo root)
    python3 scripts/make-icons.py  # from extension/

Crops the app icon to its rounded square (dropping the macOS shadow and margin), then writes
chrome-extension/public/icon-{16,32,48,128}.png. The small toolbar sizes fill the canvas; 48 and 128 keep
Chrome's recommended transparent margin (128: 96px artwork, as the Chrome Web Store asks).
Needs Pillow.
"""
from pathlib import Path
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "build/AppIcon.iconset/icon_512x512@2x.png"
OUT = ROOT / "chrome-extension/public"
ARTWORK = {16: 16, 32: 32, 48: 36, 128: 96}  # canvas size -> logo size

src = Image.open(SOURCE).convert("RGBA")
alpha = src.getchannel("A")
box = alpha.point(lambda v: 255 if v > 200 else 0).getbbox()  # the solid rounded square, not its shadow
logo = src.crop(box)
# Clear the faint shadow that remains in the corners outside the rounded square.
mask = logo.getchannel("A").point(lambda v: 0 if v < 64 else v)
logo.putalpha(mask)

SS = 8  # supersampling for the hand-drawn sizes; bar edges land on whole pixels so they stay sharp


def draw_small(size: int, bars: list[tuple[int, int]], width: int) -> Image.Image:
    """The toolbar sizes are drawn on the pixel grid: a scaled-down app icon blurs its bars together.

    bars: (left x, height) in pixels; each bar is centred vertically. Same colours and proportions as the app icon.
    """
    from PIL import ImageDraw

    big = size * SS
    gradient = Image.new("RGBA", (1, big))
    for y in range(big):  # #333333 at the top to #1a1a1a at the bottom, as in the app icon
        v = round(0x33 - (0x33 - 0x1A) * y / (big - 1))
        gradient.putpixel((0, y), (v, v, v, 255))
    square = gradient.resize((big, big))
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), radius=round(big * 0.225), fill=255)
    art = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    art.paste(square, (0, 0), mask)
    draw = ImageDraw.Draw(art)
    for x, h in bars:
        top = (size - h) / 2
        draw.rounded_rectangle(
            (x * SS, top * SS, (x + width) * SS - 1, (top + h) * SS - 1), radius=width * SS / 2, fill=(255, 255, 255, 255)
        )
    return art.resize((size, size), Image.Resampling.BOX)


SMALL = {
    16: ([(3, 6), (7, 10), (11, 6)], 2),  # three bars read better than five at 16px
    32: ([(5, 6), (10, 14), (15, 22), (20, 14), (25, 6)], 2),
}

for size, art in ARTWORK.items():
    if size in SMALL:
        draw_small(size, *SMALL[size]).save(OUT / f"icon-{size}.png", optimize=True)
        print(f"wrote icon-{size}.png (drawn on the pixel grid)")
        continue
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    resized = logo.resize((art, art), Image.Resampling.LANCZOS)
    offset = (size - art) // 2
    canvas.alpha_composite(resized, (offset, offset))
    canvas.save(OUT / f"icon-{size}.png", optimize=True)
    print(f"wrote icon-{size}.png ({art}px logo)")
