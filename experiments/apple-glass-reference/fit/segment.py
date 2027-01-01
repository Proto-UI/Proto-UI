"""The held segment of a segmented control: the lens of knob.py with its own numbers.
usage: segment.py LIGHT.png DARK.png   (stills of ControlsTouch.testHeld while the first segment is held)
Prints the fitted numbers. knob.py wants held.npz in the working directory."""
import sys, json, numpy as np
from pathlib import Path
from PIL import Image
from knob import draw, rule

here = Path(__file__).parent
page = np.asarray(Image.open(here.parent / 'refraction.png').convert('RGB')).astype(float)
CX, CY, BOX = 94.7, 197.0, (180, 84)  # points, around the middle of the held segment
TRACK = 45.0, 181.0, 300.0, 32.0
FILL = {'light': ((14.0, 14.1, 15.3), 0.1235), 'dark': ((28.0, 27.9, 30.8), 0.238)}  # measured, premultiplied

def cut(picture):
    x, y = round((CX - BOX[0] / 2) * 3), round((CY - BOX[1] / 2) * 3)
    return picture[y : y + BOX[1] * 3, x : x + BOX[0] * 3]

def backdrop(scheme):
    x, y, w, h = TRACK
    X, Y = np.meshgrid((np.arange(page.shape[1]) + 0.5) / 3, (np.arange(page.shape[0]) + 0.5) / 3)
    depth, _, _ = rule(X - x - w / 2, Y - y - h / 2, w, h, h / 2)
    colour, alpha = FILL[scheme]
    cover = np.clip(depth * 3 + 0.5, 0, 1)[..., None]
    return page * (1 - alpha * cover) + np.array(colour) * cover

SEEN = {s: cut(np.asarray(Image.open(f).convert('RGB')).astype(float)) for s, f in zip(FILL, sys.argv[1:3])}
BACK = {s: cut(backdrop(s)) for s in SEEN}
rows, columns = np.mgrid[0 : BOX[1] * 3, 0 : BOX[0] * 3]
x, y = columns / 3 - BOX[0] / 2, rows / 3 - BOX[1] / 2
text = (np.abs(y) < 11) & ((np.abs(x - 1.6) < 18) | (x > 75))  # the labels are no part of the page

def residual(p):
    parts = []
    for scheme, seen in SEEN.items():
        error = ((draw('', 0, p, back=BACK[scheme], box=BOX)[0] - seen) * ~text[..., None])[8:-8, 40:-40]
        parts.append((error / np.sqrt(1 + (error / 25) ** 2)).ravel())
    return np.concatenate(parts)

def fit(p, names, rounds=10):
    q = np.array([p[n] for n in names]); step = np.maximum(np.abs(q) * 0.004, 0.003); damp = 0.01
    of = lambda q: residual({**p, **dict(zip(names, q))})
    r = of(q)
    for _ in range(rounds):
        J = np.stack([(of(q + s * np.eye(len(q))[i]) - r) / s for i, s in enumerate(step)], 1)
        A, b = J.T @ J, J.T @ r
        for _ in range(6):
            move = np.linalg.solve(A + damp * np.diag(np.diag(A) + 1e-9), -b); next_ = of(q + move)
            if next_ @ next_ < r @ r: break
            damp *= 5
        else: break
        gain = 1 - (next_ @ next_) / (r @ r); q, r, damp = q + move, next_, max(damp / 5, 1e-6)
        if gain < 0.002: break
    print('error', round(float(np.sqrt(r @ r / len(r))), 2))
    return {**p, **dict(zip(names, map(float, q)))}

knob = json.loads((here / 'knob.json').read_text())
size = {n: knob[n] * 44 / knob['h'] for n in ('isig', 'idy', 'ssig', 'sdy', 'szone', 'bzone')}
start = {**knob, **size, 'dx': 0, 'dy': -0.1, 'w': 121, 'h': 44, 'zone': 8, 'reach': 10,
         'dw': 0, 'inner': 0.065, 'lift': 0, 'gain': 0.985, 'chroma': 0.97, 'zoom': 1.03, 'zoomy': 1.237}
shape = ['zone', 'reach', 'zoom', 'zoomy', 'dx', 'dy', 'w', 'h']
found = fit(fit(start, shape), shape + ['lift', 'gain', 'chroma'])
print({n: round(found[n], 3) for n in shape + ['lift', 'gain', 'chroma']})
