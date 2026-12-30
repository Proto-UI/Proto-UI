"""Writes the TrueType file of the native previews: desktop.py Inter-latin.woff2 Inter-latin.ttf"""

import sys

from fontTools.ttLib import TTFont

source, target = sys.argv[1:]
font = TTFont(source, recalcTimestamp=False)
# The website draws the font with `size-adjust: 98%`, which a native engine does not have.
font["head"].unitsPerEm = round(font["head"].unitsPerEm / 0.98)
font.flavor = None
font.save(target)
