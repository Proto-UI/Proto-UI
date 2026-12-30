# Inter, fitted to Apple's control text

The Liquid Glass family uses the system font on Apple devices. Apple's font may not be distributed, so other devices get Inter, the closest of the seven open fonts measured below.

- Source: npm `@fontsource-variable/inter@5.3.2`, files `inter-latin-opsz-normal.woff2` and `inter-latin-ext-opsz-normal.woff2` (font version 4.001)
- Archive SHA-256: `3f4591ec7f7cf1763ce7afb6dc8c4c351ae7c942f18ec344491acb231b27a409`
- License: SIL Open Font License 1.1 without a reserved font name; full text in `OFL.txt` and at `/fonts/inter-OFL.txt`
- **Changed files**, with fontTools 4.69.1: Inter's optical size axis is fixed at 21 and the weight axis limited to 400–700; then `spacing.py` adds a new optical size axis that changes only the space between letters:

```sh
fonttools varLib.instancer inter-latin-opsz-normal.woff2 opsz=21 wght=400:700 -o latin.woff2
fonttools varLib.instancer inter-latin-ext-opsz-normal.woff2 opsz=21 wght=400:700 -o latin-ext.woff2
python3 spacing.py latin.woff2 Inter-latin.woff2
python3 spacing.py latin-ext.woff2 Inter-latin-ext.woff2
```

| File | Bytes | SHA-256 |
| --- | --: | --- |
| `Inter-latin.woff2` | 38140 | `83063d1366bb0a3164ef1caf48f55c087010ee96f26f3a119f39844f2a9cd188` |
| `Inter-latin-ext.woff2` | 62704 | `fd63153864334359e1265bf4596cc258edb4d8e2fe0ee4ba805a9c7eb7c37237` |

A browser downloads the second file only for text that uses its letters.

The native previews need TrueType. `desktop.py` writes `Inter-latin.ttf` from the first file, with fontTools 4.69.1 or later. It changes the units per em from 2048 to 2090, which is the `size-adjust: 98%` of the website:

```sh
python3 desktop.py Inter-latin.woff2 Inter-latin.ttf
```

The file has 151040 bytes and the SHA-256 `13fc14977b06e98c7b1286bd70682da63e24209afd6bf56bde141460be504bdc`. Browsers never request it.

## How it was chosen

Nine words were cut from screenshots of Apple's own controls in the iOS 26.2 simulator (13, 15 and 17 pt; regular, medium and semibold). Chrome drew the same words, and the two pictures were laid over each other. The error is the summed difference divided by the ink of Apple's word; 0 means identical.

- With size, letter spacing and weight free per word, Inter was closest (0.196), before Roboto Flex (0.206), Public Sans (0.209), Geist (0.213), Figtree (0.259), Instrument Sans (0.267) and Hanken Grotesk (0.285).
- One setting must serve every size. Optical size 21 at 98 % gives 0.272 without extra letter spacing. Seven of the nine words are within 1.4 % of Apple's width; "Button" is 2.7 % narrower and "Sheet" 4.8 % wider.

Letter shapes still differ from Apple's. Chinese text uses the font of the device.

## Space between letters

Apple's font sets small text wider and large text tighter; the fixed cut had one spacing for all sizes. The browser picks the optical size from the text size, so the spacing follows by itself. It is not a `letter-spacing` of the theme, because that would also move Apple's own font, which is spaced already.

"Liquid Glass" in three weights and eight menu labels were measured in the iOS 26.2 simulator and in Chrome, both at 3x. Width of "Liquid Glass" in points, regular weight:

| Text size | Apple | Before | After |
| --------- | ----: | -----: | ----: |
| 13        |  71.6 |   69.2 |  72.2 |
| 15        |  81.0 |   79.9 |  81.9 |
| 17        |  90.1 |   90.6 |  90.6 |
| 20        | 104.2 |  106.6 | 104.9 |
| 28        | 144.5 |  149.3 | 145.9 |
| 34        | 174.3 |  181.2 | 176.4 |

Medium and semibold are within 0.7 % after the change and were up to 4.4 % off. Of the menu labels, "Fruits" (13, medium) stays 1.8 % narrow and the others are within 1.2 %.

`ascent-override: 98.5%` moves 13 px text down by the one pixel that Chrome's rounding took from it: the rows of a macOS menu then stand on Apple's lines. Text of 15, 17 and 20 px keeps its place.

A development machine can map `-apple-system` to an installed Inter (fontconfig). Its screenshots then show that font, about 5 % wider, and not these files.
