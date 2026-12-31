# Scene matrix

These frames judge whether our glass is a true copy of the system's. `matrix.py` lists every frame, `scenes.py` draws the backgrounds, `matrix.sh` captures them. All frames come from the iOS 26.2 simulator. A device may differ; that is still open.

Each group changes one property around the same base: a button of 91 × 50, a circle of 56, a bar of 350 × 62 and a panel of 250 × 293, on regular glass at 3 pixels per point. Every group runs in light and dark.

| Group | What changes | Question |
| --- | --- | --- |
| `photo`, `photo-clear` | five photographs from a camera: raccoon, coffee, cat, rocket, gravel; six computed ones: landscape, skin tones, night, foliage, street, flowers | Real content with fine detail; regular and clear glass |
| `page` | chat, list, map, coloured app; chat and list at four scroll offsets | Content of real apps |
| `soft` | two smooth pages of one hue; bare panels, menu, alert, sheet | How much colour a large panel takes from the page |
| `reach` | a blue that begins 0 to 80 points beyond a panel | From how far that colour comes |
| `gradient` | four directions | Which way the glass reads the page |
| `grey` | 40 to 64 in light, 170 to 255 in dark, with a label | Where glass and label turn |
| `hue`, `hue-large` | seven hues at four levels | Colour of small and large glass, and the turn |
| `bars`, `bars-large` | lines of 1 to 8 points, upright and flat | How much fine detail gets through |
| `near` | one edge, from 4 points outside the rim to 24 inside | The lens close to the rim |
| `ladder` | heights from 56 to 120 | Where small glass becomes large glass |
| `circles`, `narrow` | circles of 64 to 112; upright shapes | Which side counts |
| `edge` | shapes at the border of the screen and partly outside | What the glass reads where the page ends |
| `pair`, `over` | two shapes apart and in one container; glass on glass | Neighbours |
| `tint` | six tints over two photographs | Tinted glass |
| `control` | buttons, roles, disabled, switch, slider, segments, popover, alert, sheet, toolbar, search, tab bar, menu | The controls of the system themselves |
| `setting` | more contrast, less transparency, less motion, larger text | What the device settings change |
| `2x` | a screen with 2 pixels per point | Scale |
| `words` | Chinese and Latin, 13 to 34 points, three weights, over four backgrounds | Colour and weight of letters |
| `film-scroll`, `film-jump`, `film-menu` | content that scrolls under the glass; a sudden change of brightness; a menu that opens | How long the turn takes, and its curve |
| `wheel` | 24 hues around the wheel at full strength on small glass, 12 on large | Colour where a channel is cut off at 0 or 255 |
| `light` | lamps and a sun that burn out, snow near white, a cellar near black; regular and clear | The ends of the range |
| `thin` | weights 100, 300 and 700 at 11 to 48 points, Chinese and Latin | Thin strokes on glass |
| `layer` | glass over drawn cards that look like glass, and over the three older blurred materials | Glass on panels |
| `turned` | the device on its side: bare shapes, menu, toolbar, tab bar | Whether the light of the rim turns with the screen |
| `access` | more contrast, less transparency, both, larger text: clear glass, words, alert, bars | What the settings change beyond `setting` |
| `feed` | list, chat and photo page under a navigation bar and a tab bar, at three places | Bars over content |
| `film-feed`, `film-fast`, `film-drift` | the same pages while they scroll; 60 to 1200 points per second under still glass; a loop of 24 computed pictures | Whether the glass follows the page at once |
| `place` | the same small shapes over one grey, in rows from the top of the screen to the bottom, upright and on its side | Whether the place on the screen changes the tone |
| `matrix-held`, `matrix-focus` | switches, slider, segments and buttons under a finger; fields with the cursor; four backgrounds and one blind | Glass that only appears on touch |
| `touch` | nine press points, drags in eight directions by 10 to 200 points, speeds, leaving and coming back; four shapes, four looks; the controls of the system | What light and shape do under a finger |
| `mix` | 201 free combinations of scene, size, corner, kind and tint, three per page | Cases that nobody thought of |

## Blind frames

`matrix.py` draws them with a fixed seed, before the first capture: two of the five photographs from a camera and two of the six computed ones, wherever they appear, one of the two `soft` pages, and 22 of the 67 `mix` pages. The groups from `wheel` to `film-drift` came later, still before the first capture; a second draw hides about a third of each. `place` came after the first trial, with a third draw. Of the gestures of `touch` a third is blind; of part 21, all those over a blind photograph. All blind frames are uploaded apart, as `apple-glass-matrix-blind-*`. Nobody opens them or fits to them. A finished term is scored on them once, and that number is the one to report. A term that gets better on the other frames but not there is not merged.

Report per group: the median, the worst tenth and the worst case. An average alone hides the faults.

## Conditions

- The glass appears half a second after the page. Glass that starts with the page can keep the brightness of the launch screen.
- A picture counts when two shots in a row are equal and the app is still in front. `environment.txt` names the frames that kept changing.
- The app states the settings that reached it. A frame without its setting fails.

## Runners

Parts 1 to 10 hold the frames at 3 pixels per point, about 12 minutes each. Part 11 holds the other screen, part 12 the controls under a finger, part 13 the group `place`, parts 14 to 20 the group `touch`, part 21 the held lens of a tab bar over the photographs. Part 0 is one open frame of every group.

The input `runner` chooses the image, because the pools of macOS machines are often full. `macos-26`, `macos-15`, `macos-26-intel` and `macos-15-intel` all hold the iOS 26.2 simulator and an iPhone 16e. The images of macOS 15 build with Xcode 26.3, the others with their default. `pool.tsv` names the image of every frame.

`macos-26` made all earlier frames and is the reference. Frames from another image count only when part 0 has given equal pixels on both. Until then they only show that the Swift code runs.

## Under a finger

Parts 14 to 17 hold the presses: regular, clear, blue and red glass. Part 18 holds the drags, 19 speed and leaving, 20 the controls of the system. `matrix.py touch PART open|blind` prints the plan; each line is one gesture.

A part gives two films, one with the blind gestures, and next to each a log. The log has the finger, whether the button was activated, and the box and transform of every layer in every frame, on the clock that the film shows as squares. The film is compressed: a flat colour is right within about 2 levels of 255. Compare a press with the same place before the press, in the same film.

Each part starts with one press on every shape, and on two buttons without a visible word, which are only reported. When a shape does not grow under the finger or has the wrong size at rest, the part fails there, before the long run. `matrix.py reacted LOG` is this check; it runs on the long logs too.

## Results so far

- Tone does not depend on the place on the screen. Over `#404040` in light, all circles and buttons upright have 173, from the top edge to 38 points above the bottom edge. The brighter glass of the first trial has another cause.
- The same glass over the same grey can come out in two tones. One of 39 circles had 228 instead of 173, and all 30 on a screen that lay on its side had 228. Over `#a0a0a0` it is 222 and 241; in dark 41 and 35, 97 and 59. A single frame is therefore no proof of a tone.
- Size decides between small and large glass. On the shorter side, 64 (240 × 64) and 65 (86 × 65) are small, 67 (67 × 102) and 68 (240 × 68) are large.
- Fine lines, colours beside the glass and dark pages are where our glass differs most from the frames, apart from the rim.

**Open: what decides between the two tones.** It strikes the sixth or seventh glass of a page more than the others. In the groups `words` and `thin`, six equal glasses lie over one plain colour, and only the sixth ever has the other tone: in 21 of 32 frames. The flip comes and goes between frames that differ in the letters on top alone. The sixth glass of `grey` in light (over `#323232` it has 226, its neighbours 34 and 170) fits this too. No rule from the picture under the glass can predict it, so no constant is fitted to it. Scores are given without the sixth and seventh glass of a page, and beside it with them.

## Not in this matrix

- Light above white. The simulator draws in 8 bits, so `light` only has highlights that burn out.
- Large photographs. Those from a camera are sample images of 451 to 1024 pixels in width, drawn at two or more pixels per pixel, so their finest detail is soft.
- Wide-gamut colour, video under the glass, and any physical device.
