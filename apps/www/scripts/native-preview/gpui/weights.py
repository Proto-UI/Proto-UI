"""Writes `fonts/<family>-<weight>.ttf` from the variable fonts of the website, with fontTools.

GPUI draws a variable font in its default weight only, so each weight needs a file of its own.
"""

from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

here = Path(__file__).parent
assets = here / "../../../src/styles/assets/font"
# The Latin letters that the website loads first.
letters = TTFont(assets / "inter/Inter-latin.ttf").getBestCmap()

for name in ["geist/Geist-Variable", "dm-sans/DMSans-Variable", "inter/Inter-latin", "geist-mono/GeistMono-latin"]:
    for weight in [400, 500, 600, 700]:
        font = TTFont(assets / f"{name}.ttf", recalcTimestamp=False)
        # A browser takes the optical size from the text, and 14 px is the size of a control.
        axes = {"wght": weight, "opsz": 14}
        font = instantiateVariableFont(font, {axis.axisTag: axes[axis.axisTag] for axis in font["fvar"].axes})
        font["OS/2"].usWeightClass = weight
        subset = Subsetter(Options(layout_features=["*"], name_IDs=["*"], recalc_timestamp=False))
        subset.populate(unicodes=letters)
        subset.subset(font)
        target = here / "fonts" / f"{name.split('/')[1].split('-')[0]}-{weight}.ttf"
        target.parent.mkdir(exist_ok=True)
        font.save(target)
