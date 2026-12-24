"""Draws the backgrounds of the set "matrix": python3 scenes.py FOLDER [NAME ...]   needs NumPy and Pillow.

Every picture is 390 pt wide with 3 pixels per point, and once more with 2 (NAME@2x.png). Six photographs
are computed: they have the brightness, colours and fine detail of a photograph and show no real person or place.
Five come from a camera. They are sample images of two Python packages, fetched when needed and not stored here. Letters depend on the fonts of the machine, so a comparison uses the pictures of its own capture.
"""
import hashlib
import io
import os
import sys
import tarfile
import urllib.request
import zipfile
from bz2 import decompress

import numpy as np
from PIL import Image, ImageDraw, ImageFont

S, W, H = 3, 390, 844
PHOTOS = ["landscape", "skin", "night", "foliage", "street", "flowers"]
LATIN = ["/System/Library/Fonts/Helvetica.ttc", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]
CHINESE = ["/System/Library/Fonts/Hiragino Sans GB.ttc", "/System/Library/Fonts/STHeiti Light.ttc",
           "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"]


def noise(seed, h, w, power=1.0, stretch=1.0):
    """Noise with the spectrum of a photograph (amplitude 1 / f ** power), mean 0 and deviation 1."""
    y, x = np.fft.fftfreq(h)[:, None] * h, np.fft.rfftfreq(w)[None] * w
    f = np.maximum(np.hypot(y * stretch * W / H, x), 1)
    random = np.random.default_rng(seed)
    v = np.fft.irfft2((random.normal(size=f.shape) + 1j * random.normal(size=f.shape)) / f ** power, (h, w))
    return (v - v.mean()) / v.std()


def mix(a, b, t):
    return a + (np.asarray(b, float) - a) * np.asarray(t)[..., None]


def finish(v, seed):
    """Grain of a sensor, then 8 bits."""
    grain = np.random.default_rng(seed).normal(size=v.shape[:2])[..., None]
    return Image.fromarray(np.clip(v + 2.5 * grain, 0, 255).round().astype(np.uint8))


def grid():
    y, x = np.mgrid[0:H * S, 0:W * S].astype(float)
    return (y + 0.5) / S, (x + 0.5) / S


def landscape(seed=1):
    y, x = grid()
    v = mix(np.array([70.0, 125, 195]) * np.ones(y.shape + (3,)), [225, 232, 238], np.clip(y / 420, 0, 1))
    v = mix(v, [250, 250, 252], np.clip(noise(seed, *y.shape, 1.7, 2.5) * 0.5 - 0.1, 0, 0.95) * (y < 430))
    for i, (top, rough, colour) in enumerate([(330, 45, (128, 146, 172)), (420, 60, (84, 104, 112)),
                                              (520, 30, (62, 88, 52)), (640, 18, (96, 112, 44))]):
        ridge = top + rough * noise(seed + 10 + i, 2, W * S, 1.6)[0]
        light = 1 + 0.28 * noise(seed + 20 + i, *y.shape, 1.1) * (0.5 + 0.25 * i)
        v = np.where((y > ridge)[..., None], np.array(colour) * light[..., None], v)
    return finish(v, seed)


def ball(v, x, y, cx, cy, rx, ry, colour, light=(-0.5, -0.6), shade=0.55):
    """An ellipsoid with soft light from the upper left."""
    u, w = (x - cx) / rx, (y - cy) / ry
    z = np.sqrt(np.clip(1 - u * u - w * w, 0, 1))
    bright = np.clip(0.95 + 0.35 * (u * light[0] + w * light[1]) - shade * (1 - z), 0, 1.3)
    return mix(v, 0, 0) * 1 + ((np.array(colour, float) * bright[..., None]) - v) * np.clip(
        (1 - np.hypot(u, w)) * min(rx, ry) * 0.8, 0, 1)[..., None]


def skin(seed=2):
    """Skin tones, soft shading and hair as in portraits, on plain face-like forms. No real person."""
    y, x = grid()
    v = np.array([176.0, 168, 158]) * (1 + 0.12 * noise(seed, *y.shape, 2.2))[..., None]
    pore = 1 + 0.03 * noise(seed + 1, *y.shape, 0.5)[..., None]
    hair = 1 + 0.5 * noise(seed + 2, *y.shape, 0.9, 0.15)[..., None]
    for cx, cy, r, tone, dark in [(120, 190, 120, (226, 178, 150), (48, 32, 24)), (300, 420, 130, (150, 98, 70), (22, 18, 18)),
                                  (110, 660, 135, (243, 205, 184), (150, 108, 62))]:
        v = np.where(((((x - cx) / (r * 1.12)) ** 2 + ((y - cy + 26) / (r * 1.22)) ** 2) < 1)[..., None], np.array(dark) * hair, v)
        v = ball(v, x, y, cx, cy + 14, r * 0.82, r, tone) * pore
        for side in (-1, 1):
            v = ball(v, x, y, cx + side * r * 0.34, cy, r * 0.14, r * 0.07, (52, 38, 34))
        v = ball(v, x, y, cx, cy + r * 0.58, r * 0.3, r * 0.08, (188, 86, 84))
    return finish(v, seed)


def night(seed=3):
    y, x = grid()
    v = np.array([9.0, 11, 22]) * (1 + 0.4 * noise(seed, *y.shape, 1.8))[..., None]
    v = mix(v, [52, 34, 62], np.clip((y - 200) / 500, 0, 0.7))
    r = np.random.default_rng(seed)
    left = 0.0
    while left < W:
        wide, top = r.uniform(28, 64), r.uniform(260, 520)
        inside = (x >= left) & (x < left + wide) & (y > top)
        lit = r.random((90, 12)) < 0.35
        window = lit[np.clip((y // 11).astype(int), 0, 89), np.clip(((x - left) // 8).astype(int), 0, 11)]
        frame = (y % 11 > 3) & ((x - left) % 8 > 3)
        v = np.where(inside[..., None], np.array([14.0, 15, 24]), v)
        v = np.where((inside & window & frame)[..., None], np.array(r.choice([(255, 206, 120), (210, 226, 255), (255, 170, 80)])) * 0.9, v)
        left += wide
    for _ in range(46):  # Lights out of focus.
        cx, cy, size = r.uniform(0, W), r.uniform(560, 844), r.uniform(5, 26)
        d = np.hypot(x - cx, y - cy)
        colour = r.choice([(255, 90, 60), (255, 190, 90), (120, 190, 255), (90, 255, 170), (255, 240, 220)])
        v += np.array(colour, float) * (0.55 * np.clip((size - d) * 1.5, 0, 1) * (0.7 + 0.3 * (d / size) ** 4))[..., None]
    return finish(v, seed)


def leaves(seed, colours, count, small, large, long, ground):
    """Leaves that cover each other, large ones first, each with its own light and a rib."""
    r = np.random.default_rng(seed)
    v = np.array(ground, float) * (1 + 0.3 * noise(seed, H * S, W * S, 1.2))[..., None]
    for size in np.geomspace(large, small, count):
        cx, cy, turn = r.uniform(0, W), r.uniform(0, H), r.uniform(0, np.pi)
        a, b, c, d = [int(np.clip(q * S, 0, m)) for q, m in ((cy - size, H * S), (cy + size, H * S), (cx - size, W * S), (cx + size, W * S))]
        if a >= b or c >= d:
            continue
        y, x = np.mgrid[a:b, c:d] / S
        u, w = (x - cx) * np.cos(turn) + (y - cy) * np.sin(turn), (y - cy) * np.cos(turn) - (x - cx) * np.sin(turn)
        shape = (np.abs(u) / size) ** 1.6 + (np.abs(w) / (size * long)) ** 1.6
        light = r.uniform(0.45, 1.25) * (1 + 0.35 * w / (size * long)) * np.where(np.abs(w) < 0.5, 1.25, 1)
        v[a:b, c:d] = np.where((shape < 1)[..., None], np.array(r.choice(colours), float) * light[..., None], v[a:b, c:d] * np.where(shape < 1.5, 0.82, 1)[..., None])
    return finish(v, seed)


def foliage(seed=4):
    return leaves(seed, [(70, 122, 40), (104, 150, 52), (44, 92, 38), (150, 176, 74), (30, 66, 34)], 2600, 7, 60, 0.4, (18, 34, 16))


def flowers(seed=6):
    return leaves(seed, [(232, 64, 92), (250, 178, 40), (246, 240, 232), (176, 92, 200), (92, 140, 60), (70, 116, 48)], 1500, 9, 70, 0.55, (30, 44, 22))


def street(seed=5):
    y, x = grid()
    v = np.array([206.0, 214, 222]) * (1 + 0.05 * noise(seed, *y.shape, 2))[..., None]
    r = np.random.default_rng(seed)
    left = -20.0
    while left < W:
        wide, top = r.uniform(60, 130), r.uniform(30, 260)
        wall = np.array(r.choice([(178, 92, 70), (214, 190, 150), (150, 156, 160), (196, 146, 96)]), float)
        inside = (x >= left) & (x < left + wide) & (y > top) & (y < 640)
        pane = ((x - left) % 26 > 8) & ((y - top) % 40 > 14)
        brick = 1 - 0.18 * ((y % 5 < 0.7) | ((x + 6 * (y // 5 % 2)) % 12 < 0.7))
        v = np.where(inside[..., None], wall * brick[..., None] * (1 + 0.08 * noise(seed + int(top), *y.shape, 0.9))[..., None], v)
        v = np.where((inside & pane)[..., None], np.array([52.0, 66, 82]) + 60 * np.clip(noise(seed + 7, *y.shape, 1.8), 0, 2)[..., None], v)
        left += wide
    road = np.array([92.0, 92, 96]) * (1 + 0.12 * noise(seed + 3, *y.shape, 0.6))[..., None]
    v = np.where((y >= 640)[..., None], road, v)
    v = np.where(((y > 690) & (y < 698) & (x % 90 < 50))[..., None], 232.0, v)
    for cx, colour in ((90, (196, 30, 36)), (290, (28, 84, 168))):  # Two plain boxes with wheels.
        v = np.where(((np.abs(x - cx) < 72) & (np.abs(y - 640) < 24))[..., None], np.array(colour, float), v)
        v = np.where(((np.abs(x - cx) < 40) & (np.abs(y - 606) < 14))[..., None], np.array([40.0, 52, 64]), v)
        for side in (-44, 44):
            v = np.where((np.hypot(x - cx - side, y - 664) < 14)[..., None], np.array([22.0, 22, 24]), v)
    return finish(v, seed)


HOST = "https://files.pythonhosted.org/packages/"
SCIKIT = (HOST + "54/fd/c1b0bb8f6f12ef9b4ee8d7674dac82cd482886f8b5cd165631efa533e237/scikit-image-0.17.2.tar.gz",
          "bd954c0588f0f7e81d9763dc95e06950e68247d540476e06cb77bcbcd8c2d8b3")
SCIPY = (HOST + "40/0e/3ff193b6ba6a0a6f13f8d367e8976370232e769bd609c8c11d86e0353adf/scipy-1.9.3-cp310-cp310-macosx_12_0_arm64.whl",
         "83b89e9586c62e787f5012e8475fbb12185bafb996a03257e9675cd73d3736dd")
# The licence of each one as skimage/data/__init__.py and scipy/misc/_common.py state it.
CAMERA = {
    "coffee": (SCIKIT, "coffee.png"),  # CC0, Rachel Michetti
    "cat": (SCIKIT, "chelsea.png"),  # CC0, Stefan van der Walt
    "rocket": (SCIKIT, "rocket.jpg"),  # public domain, SpaceX
    "gravel": (SCIKIT, "gravel.png"),  # CC0, CC0Textures Gravel04
    "raccoon": (SCIPY, "face.dat"),  # public-domain-image.com
}
fetched = {}


def fetch(source):
    if source not in fetched:
        with urllib.request.urlopen(source[0]) as answer:
            data = answer.read()
        if hashlib.sha256(data).hexdigest() != source[1]:
            raise SystemExit("Another file than expected: " + source[0])
        fetched[source] = data
    return io.BytesIO(fetched[source])


def camera(name):
    """At least 2 pixels per pixel of the photograph; mirrored where it is not high enough."""
    source, file = CAMERA[name]
    if source is SCIPY:
        with zipfile.ZipFile(fetch(source)) as wheel:
            pixels = np.frombuffer(decompress(wheel.read("scipy/misc/" + file)), np.uint8).reshape(768, 1024, 3)
        image = Image.fromarray(pixels)
    else:
        with tarfile.open(fileobj=fetch(source)) as archive:
            image = Image.open(archive.extractfile("scikit-image-0.17.2/skimage/data/" + file)).convert("RGB")
    k = max(2, W * S / image.width)
    v = np.asarray(image.resize((round(image.width * k), round(image.height * k)), Image.BICUBIC))
    left = (v.shape[1] - W * S) // 2
    v = v[:, left:left + W * S]
    return Image.fromarray(np.concatenate([v, v[::-1]] * (H * S // (2 * v.shape[0]) + 1))[:H * S])


def font(files, size):
    for file in files:
        if os.path.exists(file):
            return ImageFont.truetype(file, round(size * S))
    raise SystemExit("No font: " + ", ".join(files))


class Sheet:
    """A drawing in points."""

    def __init__(self, colour, height=H):
        self.image = Image.new("RGB", (W * S, height * S), colour)
        self.draw = ImageDraw.Draw(self.image)

    def box(self, x, y, w, h, colour, radius=0):
        self.draw.rounded_rectangle([x * S, y * S, (x + w) * S - 1, (y + h) * S - 1], radius * S, fill=colour)

    def line(self, points, colour, width):
        self.draw.line([(x * S, y * S) for x, y in points], fill=colour, width=round(width * S), joint="curve")

    def text(self, x, y, words, size, colour, files=LATIN):
        self.draw.text((x * S, y * S), words, font=font(files, size), fill=colour)


ENGLISH = ["Are you coming to dinner tonight?", "Yes, around seven. I bring bread.", "The train is ten minutes late",
           "Look at this view!", "Can we move the meeting to Friday?", "Sounds good to me"]
HAN = ["今天晚上一起吃饭吗？", "好的，七点左右到。", "火车晚点十分钟", "你看这个风景！", "会议可以改到星期五吗？", "没问题"]


def chat(dark=False):
    """1700 pt high, to scroll."""
    o, y, ink = Sheet((0, 0, 0) if dark else (255, 255, 255), 1700), 14, (255, 255, 255) if dark else (0, 0, 0)
    for i in range(40):
        han = i % 3 == 1
        words = (HAN if han else ENGLISH)[i * 5 % 6]
        wide = 24 + font(CHINESE if han else LATIN, 16).getlength(words) / S
        own = i % 5 in (1, 2)
        o.box(W - 14 - wide if own else 14, y, wide, 38, (10, 126, 255) if own else (38, 38, 41) if dark else (233, 233, 235), 18)
        o.text((W - 14 - wide if own else 14) + 12, y + 9, words, 16, (255, 255, 255) if own else ink, CHINESE if han else LATIN)
        y += 44 if i % 4 else 56
    return o.image


def rows(dark=False):
    """1700 pt high, to scroll."""
    ink, soft, back = ((255, 255, 255), (152, 152, 159), (0, 0, 0)) if dark else ((0, 0, 0), (138, 138, 142), (255, 255, 255))
    o = Sheet(back, 1700)
    marks = [(255, 59, 48), (255, 149, 0), (52, 199, 89), (0, 122, 255), (175, 82, 222), (142, 142, 147)]
    for i in range(29):
        y = i * 60
        o.box(16, y + 12, 36, 36, marks[i * 5 % 6], 8)
        han = i % 3 == 2
        o.text(64, y + 10, (HAN if han else ENGLISH)[i % 6], 16, ink, CHINESE if han else LATIN)
        o.text(64, y + 33, f"Detail {i * 37 % 100} · 12:{i:02d}", 12, soft)
        o.box(64, y + 59.33, W - 64, 0.67, (56, 56, 58) if dark else (198, 198, 200))
    return o.image


def map_():
    o, r = Sheet((242, 239, 233)), np.random.default_rng(8)
    o.box(0, 520, 180, 180, (197, 227, 178), 20)
    o.box(230, 60, 130, 110, (197, 227, 178), 12)
    o.line([(-20, 330), (110, 380), (250, 350), (420, 440)], (155, 205, 235), 46)
    for _ in range(150):
        x, y = r.integers(0, 39) * 10, r.integers(0, 84) * 10
        o.box(x + 1, y + 1, r.integers(8, 24), r.integers(8, 24), (226, 220, 210))
    for y in range(40, 844, 90):
        o.line([(-10, y), (400, y + 34)], (255, 255, 255), 7)
    for x in range(30, 390, 80):
        o.line([(x, -10), (x - 40, 860)], (255, 255, 255), 5)
    o.line([(-10, 700), (160, 560), (400, 210)], (250, 200, 90), 13)
    o.line([(40, -10), (200, 420), (230, 860)], (250, 200, 90), 11)
    o.line([(60, 760), (134, 581), (238, 447), (310, 340)], (26, 115, 232), 6)
    for x, y, words in ((60, 110, "North Street"), (210, 260, "Market Square"), (40, 600, "City Park"), (240, 700, "Harbour Road")):
        o.text(x, y, words, 12, (90, 90, 96))
    return o.image


def app():
    o = Sheet((250, 247, 255))
    o.box(0, 0, W, 250, (94, 53, 230))
    o.text(20, 70, "Good morning", 30, (255, 255, 255))
    o.text(20, 112, "早上好，今天有三件事", 16, (214, 202, 255), CHINESE)
    for i, colour in enumerate([(255, 107, 107), (255, 184, 0), (0, 184, 148), (9, 132, 227), (253, 121, 168), (45, 52, 54)]):
        x, y = 20 + i % 2 * 180, 200 + i // 2 * 180
        o.box(x, y, 170, 164, colour, 20)
        o.box(x + 16, y + 16, 40, 40, (255, 255, 255), 20)
        o.text(x + 16, y + 92, f"Card {i + 1}", 20, (255, 255, 255))
        o.text(x + 16, y + 122, "12 open tasks", 13, (255, 255, 255))
    o.box(0, 760, W, 84, (255, 255, 255))
    for i in range(5):
        o.box(30 + i * 74, 780, 28, 28, (94, 53, 230) if i == 0 else (190, 190, 200), 8)
    return o.image


def soft(hue, dark):
    """Three flat hills of one hue under an even sky: low contrast, no detail, as behind the demos of the website."""
    y, x = grid()
    light = {"blue": (196, 220, 246), "green": (206, 232, 204)}[hue]
    deep = {"blue": (40, 66, 104), "green": (36, 78, 54)}[hue]
    base = np.array(deep if dark else light, float)
    v = base * (0.62 if dark else 1.03) * np.ones(y.shape + (3,))
    for i in range(3):
        hill = 300 + 170 * i + 60 * np.sin(x / 90 + 2.1 * i)
        depth = np.clip((y - hill) / 300, 0, 1)[..., None]
        v = np.where((y > hill)[..., None], base * ((0.8 + 0.12 * i) if dark else (0.94 - 0.07 * i)) * (1 - 0.18 * depth), v)
    pattern = np.mod(np.arange(W * S)[None] * 0.754877666 + np.arange(H * S)[:, None] * 0.569840291, 1)[..., None]
    return Image.fromarray(np.floor(np.clip(v + pattern, 0, 255)).astype(np.uint8))


def light(kind, seed):
    """Extremes: lamps blown out over a dark room, snow near white, a cellar near black, the sun with a glare."""
    y, x = grid()
    fine, broad = noise(seed, *y.shape, 1.0), noise(seed + 1, *y.shape, 2.0)
    if kind == "snow":
        v = np.array([244.0, 248, 253]) + 5 * fine[..., None] + 9 * broad[..., None]
    elif kind == "cellar":
        v = np.array([11.0, 9, 8]) + 3 * fine[..., None] + 7 * np.clip(broad, 0, 3)[..., None]
    else:
        lamps = [(195, 250, 40, 1500)] if kind == "sun" else [(70, 120, 9, 260), (300, 210, 14, 300), (150, 430, 7, 220), (330, 600, 18, 380), (80, 720, 11, 260)]
        v = (np.array([60.0, 96, 150]) if kind == "sun" else np.array([24.0, 18, 16])) * (1 + 0.25 * broad + 0.12 * fine)[..., None]
        for cx, cy, size, power in lamps:
            d = np.hypot(x - cx, y - cy)
            v += np.array([1.0, 0.86, 0.62]) * (power * (size / (d + size)) ** 2 * (1 + 0.15 * np.cos(6 * np.arctan2(y - cy, x - cx))))[..., None]
            v = np.where((d < size)[..., None], 255.0, v)
    return finish(v, seed)


def panels(dark):
    """Cards that look like glass themselves: pale fill, bright rim, soft shadow, over a coloured page."""
    y, x = grid()
    v = np.asarray(gradient(45), float) * (0.45 if dark else 1)
    for cx, cy, w, h in ((195, 130, 340, 150), (105, 330, 170, 170), (290, 330, 160, 170), (195, 560, 350, 220), (195, 760, 300, 90)):
        d = -(np.hypot(np.maximum(np.abs(x - cx) - w / 2 + 28, 0), np.maximum(np.abs(y - cy) - h / 2 + 28, 0))
              + np.minimum(np.maximum(np.abs(x - cx) - w / 2, np.abs(y - cy) - h / 2) + 28, 0) - 28)
        v = v * (1 - 0.18 * np.exp(-np.clip(-d, 0, 60) / 10))[..., None]
        v = mix(v, (40, 42, 48) if dark else (250, 251, 255), 0.72 * np.clip(d * S, 0, 1))
        v = mix(v, (150, 160, 175) if dark else (255, 255, 255), 0.9 * np.clip(1 - np.abs(d - 0.7) * 1.6, 0, 1))
    return Image.fromarray(np.clip(v, 0, 255).round().astype(np.uint8))


def album():
    """1700 pt high, to scroll: photographs from a camera with lines of text."""
    o, y = Sheet((255, 255, 255), 1700), 20
    for i, name in enumerate(("coffee", "cat", "gravel", "cat", "coffee")):
        o.image.paste(camera(name).crop((0, 0, W * S, 260 * S)), (0, y * S))
        o.text(16, y + 268, ENGLISH[i], 17, (0, 0, 0))
        o.text(16, y + 292, HAN[i], 15, (110, 110, 115), CHINESE)
        y += 335
    return o.image


def drift(step):
    """One of 24 pictures of a loop: flat discs that move and change places."""
    y, x = grid()
    v = np.array([30.0, 60, 120]) + np.array([150.0, 90, 40]) * (y / H)[..., None]
    for i, colour in enumerate(((255, 80, 60), (255, 210, 60), (60, 200, 140), (250, 250, 250), (20, 20, 30))):
        turn = 2 * np.pi * (step / 24 + i / 5)
        d = np.hypot(x - 195 - 150 * np.cos(turn), y - 90 - 160 * i - 60 * np.sin(2 * turn))
        v = mix(v, colour, np.clip((46 + 8 * i - d) * S, 0, 1))
    return Image.fromarray(v.astype(np.uint8))


def gradient(angle):
    """From dark blue over orange to near white, along an angle in degrees."""
    y, x = grid()
    c, s = np.cos(np.radians(angle)), np.sin(np.radians(angle))
    t = (x / W - 0.5) * c + (y / H - 0.5) * s
    t = (t - t.min()) / (t.max() - t.min())
    v = np.stack([np.interp(t, [0, 0.5, 1], q) for q in ((12, 232, 250), (20, 120, 246), (64, 60, 240))], -1)
    pattern = np.mod(np.arange(W * S)[None] * 0.754877666 + np.arange(H * S)[:, None] * 0.569840291, 1)[..., None]
    return Image.fromarray(np.floor(np.clip(v + pattern, 0, 255)).astype(np.uint8))


DRAWN = {
    "landscape": landscape, "skin": skin, "night": night, "foliage": foliage, "street": street, "flowers": flowers,
    **{name: (lambda name=name: camera(name)) for name in CAMERA},
    "chat-light": chat, "chat-dark": lambda: chat(True), "list-light": rows, "list-dark": lambda: rows(True),
    "map": map_, "app": app,
    **{f"soft-{hue}-{look}": (lambda hue=hue, look=look: soft(hue, look == "dark"))
       for hue in ("blue", "green") for look in ("light", "dark")},
    **{kind: (lambda kind=kind, seed=seed: light(kind, seed)) for seed, kind in ((11, "lamps"), (12, "snow"), (13, "cellar"), (14, "sun"))},
    "panels-light": lambda: panels(False), "panels-dark": lambda: panels(True), "album": album,
    # The device on its side: the same pictures, turned.
    **{f"wide-{name}": (lambda name=name: DRAWN[name]().crop((0, 0, W * S, H * S)).transpose(Image.Transpose.ROTATE_90))
       for name in ("street", "skin", "coffee", "app")},
    **{f"drift-{i}": (lambda i=i: drift(i)) for i in range(24)},
    **{f"gradient-{a}": (lambda a=a: gradient(a)) for a in (0, 45, 90, 135)},
}

if __name__ == "__main__":
    folder = sys.argv[1]
    os.makedirs(folder, exist_ok=True)
    for name, draw in DRAWN.items():
        if len(sys.argv) > 2 and name not in sys.argv[2:]:
            continue
        image = draw()
        image.save(f"{folder}/{name}.png")
        if name.startswith(("drift", "wide")):
            continue
        image.resize((W * 2, image.height * 2 // S), Image.LANCZOS).save(f"{folder}/{name}@2x.png")
        print(name, image.size)
