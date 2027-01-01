"""Adds an optical size axis to Inter that changes only the space between letters.

Usage: python3 spacing.py SOURCE.woff2 RESULT.woff2
Needs fontTools with brotli. How the numbers were measured: README.md.
"""
import sys

from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import otTables
from fontTools.ttLib.tables._f_v_a_r import Axis
from fontTools.ttLib.tables.TupleVariation import TupleVariation
from fontTools.varLib import builder

# Text size in px -> extra space after each letter, in em of the text.
SPACING = {13: 0.0205, 15: 0.0105, 17: -0.003, 20: -0.008, 28: -0.011, 34: -0.0135}
DEFAULT = 17
SIZE_ADJUST = 0.98  # of the @font-face rule

source, result = sys.argv[1:]
font = TTFont(source)
font.ensureDecompiled()  # tables that count the axes must be read before one is added
units = {size: round(em * font["head"].unitsPerEm / SIZE_ADJUST) for size, em in SPACING.items()}
low, high = min(units), max(units)
place = lambda size: (size - DEFAULT) / (DEFAULT - low if size < DEFAULT else high - DEFAULT)

metrics = font["hmtx"].metrics
for glyph, (advance, bearing) in metrics.items():
    if advance:
        metrics[glyph] = (advance + units[DEFAULT], bearing)

axis = Axis()
axis.axisTag, axis.minValue, axis.defaultValue, axis.maxValue = "opsz", low, DEFAULT, high
axis.axisNameID = font["name"].addMultilingualName({"en": "Optical Size"}, font)
font["fvar"].axes.append(axis)
for instance in font["fvar"].instances:
    instance.coordinates["opsz"] = DEFAULT
if "avar" in font:
    font["avar"].segments["opsz"] = {-1.0: -1.0, 0.0: 0.0, 1.0: 1.0}

stops = sorted(units)
steps = []
for index, size in enumerate(stops):
    if size == DEFAULT:
        continue
    before = place(stops[max(index - 1, 0)])
    after = place(stops[min(index + 1, len(stops) - 1)])
    steps.append(((before, place(size), after), units[size] - units[DEFAULT]))

variations, outlines = font["gvar"].variations, font["glyf"]
for glyph in font.getGlyphOrder():
    if metrics[glyph][0]:
        points = len(outlines._getCoordinatesAndControls(glyph, metrics)[0]) - 4
        for support, change in steps:
            shift = [(0, 0)] * points + [(0, 0), (change, 0), (0, 0), (0, 0)]
            variations.setdefault(glyph, []).append(TupleVariation({"opsz": support}, shift))

# The same advances once more in HVAR, which a shaper reads without the outlines.
tags = [axis.axisTag for axis in font["fvar"].axes]
regions, changes = [], {glyph: {} for glyph in font.getGlyphOrder()}
for glyph, row in changes.items():
    for variation in variations.get(glyph, []):
        moved = variation.coordinates[-3]
        if moved and moved[0]:
            region = {tag: tuple(peak) for tag, peak in variation.axes.items()}
            if region not in regions:
                regions.append(region)
            row[regions.index(region)] = row.get(regions.index(region), 0) + moved[0]
rows = [[row.get(index, 0) for index in range(len(regions))] for row in changes.values()]
table = otTables.HVAR()
table.Version = 0x00010000
table.VarStore = builder.buildVarStore(
    builder.buildVarRegionList(regions, tags),
    [builder.buildVarData(list(range(len(regions))), rows, optimize=False)],
)
table.AdvWidthMap = table.LsbMap = table.RsbMap = None
font["HVAR"] = newTable("HVAR")
font["HVAR"].table = table

# Other variation stores name the axes by position: the new one changes nothing there.
for tag in ("GDEF", "MVAR"):
    store = getattr(font[tag].table, "VarStore", None) if tag in font else None
    if store:
        for region in store.VarRegionList.Region:
            still = otTables.VarRegionAxis()
            still.StartCoord = still.PeakCoord = still.EndCoord = 0
            region.VarRegionAxis.append(still)
        store.VarRegionList.RegionAxisCount = len(tags)
if "STAT" in font:
    del font["STAT"]  # describes style names for menus of installed fonts only

font.flavor = "woff2"
font.save(result)
