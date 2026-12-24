# Inter, fitted to Apple's control text

The Liquid Glass family uses the system font on Apple devices. Apple's font may not be distributed, so other devices get Inter, the closest of the seven open fonts measured below.

- Source: npm `@fontsource-variable/inter@5.3.2`, files `inter-latin-opsz-normal.woff2` and `inter-latin-ext-opsz-normal.woff2` (font version 4.001)
- Archive SHA-256: `3f4591ec7f7cf1763ce7afb6dc8c4c351ae7c942f18ec344491acb231b27a409`
- License: SIL Open Font License 1.1 without a reserved font name; full text in `OFL.txt` and at `/fonts/inter-OFL.txt`
- **Changed files**: the optical size axis is fixed at 21 and the weight axis limited to 400–700, with fontTools 4.69.1:

```sh
fonttools varLib.instancer inter-latin-opsz-normal.woff2 opsz=21 wght=400:700 -o Inter-latin.woff2
fonttools varLib.instancer inter-latin-ext-opsz-normal.woff2 opsz=21 wght=400:700 -o Inter-latin-ext.woff2
```

| File | Bytes | SHA-256 |
| --- | --: | --- |
| `Inter-latin.woff2` | 36696 | `993c32a86419bf0155af46a40e2d169d2b49b3cdc80e154a6f358a142993bf03` |
| `Inter-latin-ext.woff2` | 60300 | `896a654d30b067c26123abf34849c3e9a8b6ac174fec91e9ca690389d9bebd6b` |

A browser downloads the second file only for text that uses its letters.

## How it was chosen

Nine words were cut from screenshots of Apple's own controls in the iOS 26.2 simulator (13, 15 and 17 pt; regular, medium and semibold). Chrome drew the same words, and the two pictures were laid over each other. The error is the summed difference divided by the ink of Apple's word; 0 means identical.

- With size, letter spacing and weight free per word, Inter was closest (0.196), before Roboto Flex (0.206), Public Sans (0.209), Geist (0.213), Figtree (0.259), Instrument Sans (0.267) and Hanken Grotesk (0.285).
- One setting must serve every size. Optical size 21 at 98 % gives 0.272 without extra letter spacing. Seven of the nine words are within 1.4 % of Apple's width; "Button" is 2.7 % narrower and "Sheet" 4.8 % wider.

Letter shapes still differ from Apple's, and larger titles were not measured. Chinese text uses the font of the device.
