"""Draws refraction.png, the shared background for tests of refraction: 390 x 844 pt with 3 px per pt.

python3 refraction.py [FONT]   needs Pillow. The committed picture is the reference: another font or
version of Pillow moves the letters, so do not draw it again only to use it.
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

S, W, H = 3, 390, 844
FONT = sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
LIGHT, DARK = (244, 244, 244), (20, 20, 20)
COLOURS = [(230, 30, 40), (250, 200, 20), (20, 160, 90), (20, 90, 235), (150, 40, 200), (0, 190, 220)]

image = Image.new("RGB", (W * S, H * S))
draw = ImageDraw.Draw(image)


def box(x, y, w, h, colour):
    draw.rectangle([round(x * S), round(y * S), round((x + w) * S) - 1, round((y + h) * S) - 1], fill=colour)


def dark(x, y):
    """Areas of 130 x 130 pt, light and dark in turn."""
    return (int(x // 130) + int(y // 130)) % 2 == 1


for row in range(7):
    for column in range(3):
        box(column * 130, row * 130, 130, 130, DARK if dark(column * 130, row * 130) else LIGHT)
# Blocks of 30 x 30 pt with hard edges, one row of three per area, moved from area to area.
for row in range(7):
    for column in range(3):
        for block in range(3):
            colour = COLOURS[(row * 3 + column * 2 + block) % 6]
            box(column * 130 + 5 + block * 45, row * 130 + 15 + 40 * ((row + column + block) % 3), 30, 30, colour)
# Text of five sizes, over the whole width, every 65 pt.
WORDS = "Refraction bends every line 0123456789 Glass Edge Kern "
for index in range(13):
    size = (9, 12, 17, 24, 34)[index % 5]
    font = ImageFont.truetype(FONT, size * S)
    x, y = -20.0 * (index % 3), index * 65 + 38
    for letter in WORDS * 6:
        if x > W:
            break
        middle = min(max(x + size * 0.3, 0), W - 1)
        draw.text((round(x * S), round(y * S)), letter, font=font, fill=LIGHT if dark(middle, y + size / 2) else DARK)
        x += font.getlength(letter) / S
# Lines of 1 pt every 10 pt, black on light and white on dark, on whole pixels.
pixels = image.load()
for x in range(0, W * S):
    for y in range(0, H * S):
        if x % 30 < 3 or y % 30 < 3:
            pixels[x, y] = (255, 255, 255) if dark(x / S, y / S) else (0, 0, 0)
# One diagonal from corner to corner, 2 pt wide.
draw.line([0, 0, W * S, H * S], fill=(255, 0, 160), width=2 * S)

image.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), "refraction.png"), optimize=True)
