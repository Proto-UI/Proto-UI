"""Lists the frames of the set "matrix". README and matrix.md say why they are there.

python3 matrix.py           counts per group and part
python3 matrix.py PART      one line per frame, separated by tabs: place, kind, name, app, screen, setting, arguments
python3 matrix.py touch PART first|open|blind   the gestures of parts 14 to 21 for MagnetTouch.swift
python3 matrix.py reacted LOG             fails when a shape of the page "touch" has the wrong size or stays still under the finger
Only the standard library, because the runner calls it before it installs anything.
"""
import math
import random
import sys

SEED, PARTS = 20261224, 11
PHOTOS = ["landscape", "skin", "night", "foliage", "street", "flowers"]
# Taken with a camera; scenes.py says where they come from.
CAMERA = ["raccoon", "coffee", "cat", "rocket", "gravel"]
SOFT = ["blue", "green"]
PAGES = {"light": ["chat-light", "list-light", "map", "app"], "dark": ["chat-dark", "list-dark", "map", "app"]}
SCROLLED = {"chat-light", "chat-dark", "list-light", "list-dark"}
draw = random.Random(SEED)
# Drawn before the first capture. These frames are scored once per finished term and never fitted or looked at.
BLIND_PHOTOS = set(draw.sample(PHOTOS, 2)) | set(random.Random(SEED + 1).sample(CAMERA, 2))
BLIND_SOFT = random.Random(SEED + 2).choice(SOFT)
SHAPES = "91,50,25 56,56,28 350,62,31 250,293,32"
frames = []


def frame(group, name, *arguments, app="Reference", screen="3x", setting="none", film=0, blind=False):
    words = " ".join(arguments)
    blind = blind or any(f":{photo}" in words or f"-backdrop {photo}" in words for photo in BLIND_PHOTOS)
    frames.append(dict(group=group, name=f"{group}-{name}", arguments=arguments, app=app, screen=screen,
                       setting=setting, film=film, blind=blind))


def shapes(group, name, scene, sizes, scheme, *more, **options):
    """Bare glass: one shape per band of the scene."""
    items = " ".join(f"{scene},{size}" for size in sizes.split())
    frame(group, f"{name}-{scheme}", "-items", items, "-scheme", scheme, "-late", "1", *more, **options)


def each(group, name, scenes, size, scheme, *more):
    """One size over several scenes."""
    items = " ".join(f"{scene},{size}" for scene in scenes)
    frame(group, f"{name}-{scheme}", "-items", items, "-scheme", scheme, "-late", "1", *more)


SCHEMES = ("light", "dark")
for scheme in SCHEMES:
    # 1. Backgrounds of real use, one set of shapes.
    for photo in PHOTOS + CAMERA:
        shapes("photo", photo, f"image:{photo}", SHAPES, scheme)
        shapes("photo-clear", photo, f"image:{photo}", SHAPES, scheme, "-variant", "clear")
    for page in PAGES[scheme]:
        for scroll in (0, 17, 133, 410) if page in SCROLLED else (0,):
            shapes("page", f"{page}-{scroll}", f"image:{page}", SHAPES, scheme, "-scroll", str(scroll))
    for angle in (0, 45, 90, 135):
        shapes("gradient", str(angle), f"image:gradient-{angle}", SHAPES, scheme)

    # Smooth pages of one hue, where a panel shows which area its colour comes from.
    for hue in SOFT:
        scene, hide = f"soft-{hue}-{scheme}", hue == BLIND_SOFT
        shapes("soft", hue, f"image:{scene}", SHAPES, scheme, blind=hide)
        shapes("soft", f"{hue}-panels", f"image:{scene}", "320,152,35 340,300,34 160,160,28", scheme, blind=hide)
        for page, app in (("menu", "Stills"), ("alert", "Controls"), ("sheet", "Controls")):
            frame("soft", f"{hue}-{page}-{scheme}", "-page", page, "-scheme", scheme, "-backdrop", scene, "-open", "1", app=app, blind=hide)
    # A second colour that begins 0 to 80 points beyond the panel.
    near, far = ("ffffff", "2060e0") if scheme == "light" else ("202020", "2060e0")
    for size in ("240,120,24", "250,200,32"):
        for reach in (0, 10, 20, 40, 80):
            shapes("reach", f"{size.split(',')[1]}-{reach}", f"patch:{near}:{far}:{reach}", size + ",y=130", scheme)

    # 2. Gaps of the synthetic scenes. The words show when a label turns.
    greys = range(40, 65, 2) if scheme == "light" else range(170, 256, 5)
    greys = [f"{grey:02x}" * 3 for grey in greys]
    for at in range(0, len(greys), 7):
        each("grey", str(at // 7), greys[at:at + 7], "91,50,25,text=en/17/500", scheme)
    hues = ("ff0000", "ff8000", "ffff00", "00ff00", "00ffff", "0000ff", "ff00ff")
    for level in (64, 128, 192, 255):
        colours = ["".join(f"{int(hue[i:i + 2], 16) * level // 255:02x}" for i in (0, 2, 4)) for hue in hues]
        each("hue", str(level), colours, "91,50,25,text=en/17/500", scheme)
        each("hue-large", str(level), colours[::2], "240,120,24", scheme)
    for way in "xy":
        each("bars", way, [f"bars-{way}:{line}" for line in (1, 2, 3, 4, 6, 8)], "91,50,25", scheme)
        each("bars-large", way, [f"bars-{way}:{line}" for line in (1, 2, 4, 8)], "240,120,24", scheme)
    each("near", "small", [f"near:{at}" for at in (-4, 0, 2, 5, 8, 12, 20)], "91,50,25", scheme)
    each("near", "large", [f"near:{at}" for at in (0, 5, 12, 24)], "240,120,24", scheme)

    # 3. Shapes. The ladder closes the gap between 56 and 120 points.
    turned = "000000" if scheme == "light" else "ffffff"
    for scene in (turned, "waves"):
        for number, heights in enumerate(((56, 60, 64, 68, 72), (76, 80, 84, 88, 92), (96, 104, 112, 120))):
            shapes("ladder", f"{scene}-{number}", scene, " ".join(f"240,{h},24" for h in heights), scheme)
        shapes("circles", scene, scene, "64,64,32 76,76,38 88,88,44 100,100,50 112,112,56", scheme)
        shapes("narrow", scene, scene, "56,200,28 80,200,28 100,200,24", scheme)
    street = "image:street"
    shapes("edge", "screen", street, "91,50,25,x=2,y=2 56,56,28,x=334,y=100 200,120,30,x=-40,y=200 250,120,30,x=70,y=722", scheme)
    shapes("pair", "apart", street, "91,50,25,x=100,y=100 91,50,25,x=195,y=100 200,120,30,x=95,y=260 91,50,25,x=95,y=384", scheme)
    shapes("pair", "container", street, "56,56,28,gap=4 56,56,28,gap=12 91,50,25,gap=20 91,50,25,gap=60", scheme, "-spacing", "40")
    shapes("over", "glass", street, "320,300,34,x=35,y=100 91,50,25,x=60,y=130 56,56,28,x=260,y=300 250,80,24,x=70,y=560 91,50,25,x=100,y=575", scheme)

    # 4. Kinds, and the controls of the system.
    for tint in ("0088ff", "ff383c", "34c759", "ffcc00", "101010", "f4f4f4"):
        for photo in ("street", "night"):
            shapes("tint", f"{tint}-{photo}", f"image:{photo}", "91,50,25 56,56,28 350,62,31", scheme, "-tint", tint)
    for backdrop in ("landscape", "street"):
        for page in ("text", "label", "icon", "roles", "others", "popover", "alert", "sheet"):
            frame("control", f"{page}-{backdrop}-{scheme}", "-page", page, "-scheme", scheme, "-backdrop", backdrop, app="Controls")
        for page in ("toolbar", "search", "tabs", "menu"):
            frame("control", f"{page}-{backdrop}-{scheme}", "-page", page, "-scheme", scheme, "-backdrop", backdrop, "-open", "1", app="Stills")

    # 5. Settings of the device, and a screen with 2 pixels per point.
    for setting in ("contrast", "transparency", "motion", "text"):
        shapes("setting", f"{setting}-shapes", street, SHAPES, scheme, setting=setting)
        frame("setting", f"{setting}-roles-{scheme}", "-page", "roles", "-scheme", scheme, "-backdrop", "street", app="Controls", setting=setting)
        frame("setting", f"{setting}-menu-{scheme}", "-page", "menu", "-scheme", scheme, "-backdrop", "street", "-open", "1", app="Stills", setting=setting)
    for scene in ("street", "app", PAGES[scheme][0]):
        shapes("2x", scene, f"image:{scene}", SHAPES, scheme, screen="2x")
    frame("2x", f"menu-{scheme}", "-page", "menu", "-scheme", scheme, "-backdrop", "street", "-open", "1", app="Stills", screen="2x")

    # 6. Words on glass.
    for screen, scenes in (("3x", (street, "555555", "e8e8e8")), ("2x", (street,))):
        for scene in scenes:
            for words in ("zh", "en"):
                for weight in (400, 500, 600):
                    sizes = " ".join(f"300,56,28,text={words}/{size}/{weight}" for size in (13, 15, 17, 20, 28, 34))
                    shapes("words", f"{screen}-{scene.split(':')[-1]}-{words}-{weight}", scene, sizes, scheme, screen=screen)

    # 7. Films. Each page states its own time.
    for scene in (PAGES[scheme][0], "street", "gradient-90"):
        shapes("film-scroll", scene, f"image:{scene}", "91,50,25,text=en/17/500 56,56,28 350,62,31 250,200,32", scheme, "-film", "scroll:200", film=10)
    shapes("film-jump", "flat", "808080", "91,50,25,text=en/17/500 56,56,28 240,72,24 240,120,24", scheme, "-film", "jump:20:e8" if scheme == "light" else "jump:80:ff", film=13)
    frame("film-menu", f"street-{scheme}", "-page", "menu", "-scheme", scheme, "-backdrop", "street", "-open", "1", app="Stills", film=6)

# 8. About 200 free combinations, three shapes per page. A third of the pages is blind.
count = 67
hidden = set(draw.sample(range(count), count // 3))
for number in range(count):
    scheme = draw.choice(SCHEMES)
    scene = draw.choice(PHOTOS + CAMERA + PAGES[scheme] + ["waves", "gradient-45", "gradient-135"])
    sizes = []
    for _ in range(3):
        width, height = draw.randint(28, 350), draw.randint(28, 210)
        radius = draw.choice([min(width, height) / 2, draw.randint(8, 40)])
        look = draw.choice(["", "", ",variant=clear", f",tint={draw.randrange(1 << 24):06x}"])
        sizes.append(f"{width},{height},{min(radius, min(width, height) / 2):g}{look}")
    shapes("mix", f"{number:02d}", scene if scene == "waves" else f"image:{scene}", " ".join(sizes), scheme,
           "-scroll", str(draw.randint(0, 800) if scene in SCROLLED else 0), blind=number in hidden)

# 9. More scenes, added before any frame was captured. Their own draw leaves the blind frames above as they are.
first = len(frames)
for scheme in SCHEMES:
    hues = [tuple(round(255 * min(max(abs((hue / 60 + shift) % 6 - 3) - 1, 0), 1)) for shift in (0, 4, 2)) for hue in range(0, 360, 15)]
    hues = ["%02x%02x%02x" % hue for hue in hues]
    for at in range(4):
        each("wheel", str(at), hues[at::4], "91,50,25,text=en/17/500", scheme)
    for at in range(3):
        each("wheel", f"large-{at}", hues[at * 2::6], "240,120,24", scheme)
    for scene in ("lamps", "sun", "snow", "cellar"):
        shapes("light", scene, f"image:{scene}", SHAPES, scheme)
        shapes("light", f"{scene}-clear", f"image:{scene}", SHAPES, scheme, "-variant", "clear")
    for scene in (street, "e8e8e8" if scheme == "light" else "181818"):
        for words in ("zh", "en"):
            for weight in (100, 300, 700):
                sizes = " ".join(f"300,56,28,text={words}/{size}/{weight}" for size in (11, 13, 17, 22, 34, 48))
                shapes("thin", f"{scene.split(':')[-1]}-{words}-{weight}", scene, sizes, scheme)
    shapes("layer", "drawn", f"image:panels-{scheme}", "91,50,25 56,56,28 350,62,31 250,250,32", scheme)
    shapes("layer", "drawn-clear", f"image:panels-{scheme}", "91,50,25 56,56,28 350,62,31 250,250,32", scheme, "-variant", "clear")
    for below in ("thin", "regular", "thick"):
        shapes("layer", below, street, "91,50,25 56,56,28 330,62,31 250,250,32", scheme, "-below", below)
    for scene in ("street", "skin", "coffee", "app"):
        shapes("turned", scene, f"image:wide-{scene}", "91,50,25,x=60,y=40 56,56,28,x=220,y=40 350,62,31,x=60,y=280 250,293,32,x=520,y=50",
               scheme, "-wide", "1", setting="wide")
    for page in ("menu", "toolbar", "tabs"):
        frame("turned", f"{page}-{scheme}", "-page", page, "-scheme", scheme, "-backdrop", "wide-coffee", "-open", "1", "-wide", "1", app="Stills", setting="wide")
    for setting in ("contrast", "transparency", "text", "contrast+transparency"):
        shapes("access", f"{setting}-clear", street, SHAPES, scheme, "-variant", "clear", setting=setting)
        shapes("access", f"{setting}-words", "555555", " ".join(f"300,56,28,text=en/17/{weight}" for weight in (400, 500, 600)), scheme, setting=setting)
        frame("access", f"{setting}-alert-{scheme}", "-page", "alert", "-scheme", scheme, "-backdrop", "street", app="Controls", setting=setting)
        frame("access", f"{setting}-feed-{scheme}", "-page", "feed", "-scheme", scheme, "-backdrop", "album", "-scroll", "200", app="Stills", setting=setting)
    # Bars over a page that scrolls: at rest at several places, then in films.
    for page in (f"list-{scheme}", f"chat-{scheme}", "album"):
        for scroll in (0, 60, 310):
            frame("feed", f"{page}-{scroll}-{scheme}", "-page", "feed", "-scheme", scheme, "-backdrop", page, "-scroll", str(scroll), app="Stills")
        frame("film-feed", f"{page}-{scheme}", "-page", "feed", "-scheme", scheme, "-backdrop", page, "-speed", "300", app="Stills", film=8)
    for scene, speed in ((f"list-{scheme}", 60), (f"list-{scheme}", 1200), ("album", 200), ("album", 600)):
        shapes("film-fast", f"{scene}-{speed}", f"image:{scene}", "91,50,25,text=en/17/500 56,56,28 350,62,31 250,200,32", scheme, "-film", f"scroll:{speed}", film=8)
    for size in (SHAPES, "240,72,24 240,120,24 240,200,32"):
        shapes("film-drift", str(len(size.split())), "image:drift-0", size, scheme, "-film", "drift", film=6)
fresh, hide = frames[first:], random.Random(SEED + 3)
for group in dict.fromkeys(f["group"] for f in fresh):
    # Light and dark of one case stay together.
    case = lambda f: f["name"].replace("-light", "").replace("-dark", "")
    cases = list(dict.fromkeys(case(f) for f in fresh if f["group"] == group))
    taken = set(hide.sample(cases, max(1, round(len(cases) / 3))))
    for item in fresh:
        item["blind"] = item["blind"] or item["group"] == group and case(item) in taken

# Parts of about 12 minutes. The last one holds the other screen, and matrix.sh adds part 12; part 0 is one frame of every group.
# A frame takes about 10 seconds on the runner. The device is turned on its side last, because it stays there.
cost = lambda f: f["film"] + 10
order = lambda f: (f["setting"] == "wide", f["setting"] != "none", f["setting"], f["app"])
turn = sorted((f for f in frames if f["screen"] == "3x"), key=order)
share, spent = sum(map(cost, turn)) / (PARTS - 1), 0
for item in turn:
    item["part"] = 1 + min(int(spent / share), PARTS - 2)
    spent += cost(item)
for item in frames:
    item.setdefault("part", PARTS)

# 10. Part 13, added after the first trial: small glass low on the screen looked as if its background were nearer to white.
first = len(frames)
for scheme in SCHEMES:
    for grey in ("404040", "a0a0a0", "e0e0e0"):
        shapes("place", f"grid-{grey}", grey, " ".join(f"56,56,28,x={x},y={y}" for y in range(10, 780, 64) for x in (20, 167, 314)), scheme)
        for shift in (0, 35):
            shapes("place", f"line-{grey}-{shift}", grey, " ".join(f"91,50,25,x=149,y={y + shift}" for y in range(380, 760, 70)), scheme)
        shapes("place", f"turned-{grey}", grey, " ".join(f"56,56,28,x={x},y={y}" for y in range(10, 330, 64) for x in range(60, 780, 120)),
               scheme, "-wide", "1", setting="wide")
hide = random.Random(SEED + 4)
cases = list(dict.fromkeys(f["name"].rsplit("-", 1)[0] for f in frames[first:]))
taken = set(hide.sample(cases, len(cases) // 3))
for item in frames[first:]:
    item.update(part=13, blind=item["name"].rsplit("-", 1)[0] in taken)
frames[first:] = sorted(frames[first:], key=order)
trial = {}
for item in frames:
    if not item["blind"] and item["screen"] == "3x":
        trial.setdefault((item["group"], item["app"], item["setting"]), item)


# 11. Parts 14 to 21, the set "touch": what light and shape do under a finger.
# Middle and size of each shape on a page that holds them all.
FOUR = dict(capsule=(70, 150, 74, 50), system=(195, 150, 74, 50), circle=(320, 150, 56, 56), wide=(200, 320, 240, 50), tall=(195, 560, 44, 160))
LOOKS = ["regular", "clear", "blue", "red"]


def page(items, look, scheme, backdrop):
    spots = "_".join(f"{name},{x},{y},{w},{h}" for name, (x, y, w, h) in items.items())
    return f"page -page touch -items {spots} -look {look} -scheme {scheme} -backdrop {backdrop}"


def path(name, points):
    # Inside the screen: a finger cannot leave it.
    return f"touch {name} " + " ".join(f"{min(max(x, 3), 387):.1f},{min(max(y, 3), 841):.1f},{t:.3f}" for x, y, t in points)


def drag(name, x, y, to, speed, rest=0.6, hold=0.3):
    way = math.hypot(to[0] - x, to[1] - y) / speed
    return path(name, [(x, y, 0), (x, y, hold), (*to, hold + way), (*to, hold + way + rest)])


def gestures(part):
    """Pairs of a page and one gesture on it, which may be several touches."""
    if part <= 17:
        # A press without a drag at nine places. The edge places are 4 points inside the shape.
        for scheme in SCHEMES:
            for backdrop in ("grey", "street"):
                for name, (x, y, w, h) in FOUR.items():
                    for across in (-1, 0, 1):
                        for down in (-1, 0, 1):
                            r = min(w, h) / 2
                            dx, dy = across * (w / 2 - 4), down * (h / 2 - 4)
                            if across and down:
                                dx, dy = across * (w / 2 - r + (r - 4) * 0.707), down * (h / 2 - r + (r - 4) * 0.707)
                            spot = f"press-{name}-{across}-{down}"
                            yield page(FOUR, LOOKS[part - 14], scheme, backdrop), [path(spot, [(x + dx, y + dy, 0), (x + dx, y + dy, 0.8)])]
    elif part == 18:
        # Drags in eight directions from the middle, and from a point 4 inside the right edge.
        for name in ("capsule", "circle", "wide", "tall"):
            w, h = FOUR[name][2:]
            for start in ("middle", "edge"):
                x, y = (195, 422) if start == "middle" or name == "wide" else (150, 422)
                x0 = x + (w / 2 - 4 if start == "edge" else 0)
                for turn in range(8):
                    for way in (10, 25, 50, 100, 200) if start == "middle" else (25, 100, 200):
                        to = x0 + way * math.cos(turn * math.pi / 4), y + way * math.sin(turn * math.pi / 4)
                        if 3 <= to[0] <= 387:
                            yield page({name: (x, y, w, h)}, "blue", "light", "grey"), [drag(f"drag-{name}-{start}-{turn * 45}-{way}", x0, y, to, 500)]
    elif part == 19:
        # Speed, and whether the press still counts after the finger was outside.
        for name in FOUR:
            spot, (x, y) = {name: (195, 422, *FOUR[name][2:])}, (195, 422)
            w, h = FOUR[name][2:]
            for look in ("blue", "regular"):
                top = page(spot, look, "light", "grey")
                for angle, (ux, uy) in (("right", (1, 0)), ("up", (0, -1))):
                    at = lambda way: (x + ux * way, y + uy * way)
                    for speed in (40, 1500):
                        yield top, [drag(f"speed-{name}-{angle}-{speed}", x, y, at(100), speed)]
                    yield top, [drag(f"flick-{name}-{angle}", x, y, at(120), 1500, rest=0, hold=0.05)]
                    half = (w if ux else h) / 2
                    for out in (half + 15, half + 45, half + 90):
                        yield top, [path(f"back-{name}-{angle}-{out:.0f}", [(x, y, 0), (x, y, 0.3), (*at(out), 0.6), (*at(out), 1.1), (x, y, 1.4), (x, y, 1.9)])]
                        yield top, [path(f"leave-{name}-{angle}-{out:.0f}", [(x, y, 0), (x, y, 0.3), (*at(out), 0.6), (*at(out), 1.1)])]
                swing = [(x, y, 0), (x, y, 0.3)] + [(x + side * 40, y, 0.4 + 0.2 * n) for n, side in enumerate((1, -1) * 4)]
                yield top, [path(f"swing-{name}", swing + [(x, y, 2.0), (x, y, 2.5)])]
                ring = [(x + (w / 2 + 30) * math.cos(n * math.pi / 12), y + (h / 2 + 30) * math.sin(n * math.pi / 12), 0.6 + n / 12) for n in range(25)]
                yield top, [path(f"ring-{name}", [(x, y, 0), (x, y, 0.3)] + ring + [(ring[-1][0], ring[-1][1], 3.1)])]
    elif part == 20:
        # The other controls. Their places come from earlier logs of the same pages.
        spots = [("magnet", "slider", 195, 402), ("magnet", "slider-rail", 260, 402), ("magnet", "switch", 165, 347),
                 ("magnet", "segment-chosen", 95, 459), ("magnet", "segment-other", 195, 459), ("menu", "menu-button", 195, 95),
                 ("menu", "menu-row", 195, 143), ("menu", "menu-row-end", 300, 185), ("bars", "bar-button", 297, 69),
                 ("bars", "tab-chosen", 109, 792), ("bars", "tab-other", 195, 792), ("touch-sheet", "sheet-grabber", 195, 440),
                 ("touch-sheet", "sheet-page", 100, 760)]
        for name, control, x, y in spots:
            top = f"page -page {name} -scheme light -backdrop street"
            first = [path("open", [(195, 95, 0), (195, 95, 0.1)])] if control.startswith("menu-row") else []
            yield top, first + [path(f"control-{control}-hold", [(x, y, 0), (x, y, 1.0)])]
            for angle, (ux, uy) in (("right", (1, 0)), ("left", (-1, 0)), ("up", (0, -1)), ("down", (0, 1))):
                for way in (25, 80) if angle in ("right", "up") else (80,):
                    yield top, first + [drag(f"control-{control}-{angle}-{way}", x, y, (x + ux * way, y + uy * way), 500)]
    elif part == 21:
        # The lens of a tab bar over photographs: at rest on a tab, and between two of them. Tabs are 86 points apart.
        for picture in PHOTOS + CAMERA:
            for scheme in SCHEMES:
                top = f"page -page bars -scheme {scheme} -backdrop {picture}"
                yield top, [path(f"lens-{picture}-{scheme}-middle", [(195, 792, 0), (195, 792, 1.5)])]
                yield top, [drag(f"lens-{picture}-{scheme}-between", 109, 792, (152, 792), 200, rest=1.2)]


def touches(part, kind):
    """The plan for one part. A third of its gestures, drawn with a fixed seed, is blind. In part 21 it is every
    gesture over a blind picture, because one gesture over it would show the picture to the fit."""
    if kind == "first":
        # One press on the middle of every shape; parts 20 and 21 have other pages, so it only shows that the system button reacts.
        # The probes have a label without a visible word. They are only reported, and may stay still.
        first = {**FOUR, "probe-empty": (70, 460, 74, 50), "probe-faint": (320, 460, 74, 50)}
        print(page(first, LOOKS[part - 14] if part <= 17 else "blue", "light", "grey"))
        for name, (x, y, _, _) in first.items():
            print(path(f"first-{name}", [(x, y, 0), (x, y, 0.8)]))
        return
    every = list(gestures(part))
    hidden = set(random.Random(SEED + part).sample(range(len(every)), len(every) // 3))
    if part == 21:
        hidden = {n for n, (top, _) in enumerate(every) if top.split()[-1] in BLIND_PHOTOS}
    current = None
    for number, (top, steps) in enumerate(every):
        if (number in hidden) != (kind == "blind"):
            continue
        # A control keeps the state that a touch gave it, so its page starts again.
        if top != current or part >= 20:
            print(top)
        current = top
        print(*steps, sep="\n")


def reacted(log):
    """Each touch must make the glass under it wider. The rest size must be the planned one within 3 points."""
    items, owners, boxes, touch, faults, seen, waiting = [], {}, {}, None, [], 0, []

    def close():
        for name, rest, widest, planned in waiting:
            if name.startswith("probe-"):
                print(name, "reacts" if rest and widest >= rest[2] + 1.5 else "stays still", rest, f"widest {widest:.1f}")
            elif rest is None or widest < rest[2] + 1.5:
                faults.append(f"{name}: rest {rest}, widest {widest:.1f}")
            elif name != "system" and max(abs(rest[2] - planned[0]), abs(rest[3] - planned[1])) > 3:
                faults.append(f"{name}: size {rest[2]:.1f} x {rest[3]:.1f} instead of {planned}")
        waiting.clear()

    for line in open(log):
        field = line.rstrip("\n").split("\t")
        if len(field) < 3:
            continue
        what, value = field[1], field[2]
        if what == "start":
            close()
            owners, boxes = {}, {}
            items = value.split("-items ")[1].split(" -")[0].split() if "-page touch " in value else []
        elif what.startswith("layer "):
            owners[what[6:]] = value
        elif what.startswith("at ") and "UIPlatformGlassInteractionView" in owners.get(what[3:], ""):
            box = boxes[what[3:]] = [float(v) for v in value.split()[:4]]
            for entry in waiting:
                if math.hypot(box[0] - entry[3][2], box[1] - entry[3][3]) < 15:
                    entry[2] = max(entry[2], box[2])
        elif what == "touch down" and items:
            close()
            x, y = map(float, value.split())
            for name, *numbers in (item.split(",") for item in items):
                cx, cy, w, h = map(float, numbers)
                if abs(x - cx) <= w / 2 + 6 and abs(y - cy) <= h / 2 + 3:
                    near = [box for box in boxes.values() if math.hypot(box[0] - cx, box[1] - cy) < 15]
                    waiting.append([name, max(near, key=lambda box: box[2]) if near else None, 0, (w, h, cx, cy)])
                    seen += 1
    close()
    print("touches on shapes", seen, "faults", len(faults), *faults[:8], sep="; ")
    text = open(log).read()
    return not faults and "\tstart\t" in text and (seen > 0 or "-page touch " not in text)


if __name__ == "__main__":
    if sys.argv[1:2] == ["reacted"]:
        sys.exit(0 if reacted(sys.argv[2]) else 1)
    if sys.argv[1:2] == ["touch"]:
        touches(int(sys.argv[2]), sys.argv[3])
        sys.exit()
    if sys.argv[1:] == ["held"]:
        # Backgrounds for the controls that a finger holds, part 12: the open ones, then the blind one.
        print(",".join(["street", "skin", "app", next(p for p in CAMERA if p not in BLIND_PHOTOS)]))
        print(next(p for p in CAMERA if p in BLIND_PHOTOS))
    elif len(sys.argv) > 1:
        part = int(sys.argv[1])
        for item in sorted(trial.values(), key=order) if part == 0 else (f for f in frames if f["part"] == part):
            print("blind" if item["blind"] else "open", item["film"], item["name"], item["app"], item["screen"],
                  item["setting"], *item["arguments"], sep="\t")
    else:
        print("blind pictures:", *sorted(BLIND_PHOTOS), "soft-" + BLIND_SOFT)
        for key in ("group", "part"):
            names = list(dict.fromkeys(f[key] for f in frames))
            for name in sorted(names) if key == "part" else names:
                own = [f for f in frames if f[key] == name]
                print(key, name, "frames", len(own), "blind", sum(f["blind"] for f in own), "seconds", sum(map(cost, own)))
        print("all", len(frames), "blind", sum(f["blind"] for f in frames), "trial", len(trial), "same name", len(frames) - len({f["name"] for f in frames}))
