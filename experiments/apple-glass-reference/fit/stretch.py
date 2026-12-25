"""stretch.py LOG...: how well the rule for the shape of a dragged knob in controls.md follows Apple's.

LOG is motion-flick.log of the set "flick". The shape follows the acceleration of the knob: a smoothed
position gives the acceleration, and a spring follows it. Needs numpy.
"""
import sys

import numpy as np

STEP = 0.001
SMOOTH = 0.085  # two equal low passes after each other, seconds
DELAY = 0.028
GAIN = 5.26e-5  # stretch per pt/s^2
LIMIT = 0.148
RESPONSE, DAMPING = 0.437, 0.42


def gestures(path):
    """Per touch of the slider: times in s, and the middle x, width and height of the lens."""
    found, now = [], None
    for line in open(path):
        time, name, *value = line.rstrip("\n").split("\t")
        if name == "touch down":
            now = {"down": float(time), "parts": {}}
            found.append(now)
        elif now and name.startswith("part slider _UILiquidLensView"):
            x, _, width, height, _ = map(float, value[0].split())
            now["parts"].setdefault(name, []).append((float(time), x, width, height))
    for touch in found:
        if touch["parts"]:
            time, x, width, height = np.array(max(touch["parts"].values(), key=len)).T
            yield (time - touch["down"]) / 1000, x, width, height


def stretch(time, x):
    """ln of the factor of the width; the height gets the inverse."""
    clock = np.arange(int((time[-1] + 0.05) / STEP) + 1) * STEP
    first = second = speed = 0.0
    value = rate = 0.0
    turn = 2 * np.pi / RESPONSE
    out = np.empty(len(clock))
    share = 1 - np.exp(-STEP / SMOOTH)
    for index, place in enumerate(np.interp(clock - DELAY, time, x) - x[0]):
        first += share * (place - first)
        before = second
        second += share * (first - second)
        now = (second - before) / STEP
        target = np.clip(GAIN * (now - speed) / STEP, -LIMIT, LIMIT)
        speed = now
        rate += STEP * (turn * turn * (target - value) - 2 * DAMPING * turn * rate)
        value += STEP * rate
        out[index] = value
    return np.interp(time, clock, out)


for path in sys.argv[1:]:
    everything = []
    for number, (time, x, width, height) in enumerate(gestures(path)):
        measured = 0.5 * np.log(width / height / (37 / 24))
        error = stretch(time, x) - measured
        everything.append((error, measured))
        print(f"{number:3}  largest stretch {abs(measured).max():.3f}  largest error {abs(error).max():.3f}")
    error, measured = map(np.concatenate, zip(*everything))
    print(f"{path}: rms {np.sqrt((error**2).mean()):.4f} of {np.sqrt((measured**2).mean()):.4f}")
