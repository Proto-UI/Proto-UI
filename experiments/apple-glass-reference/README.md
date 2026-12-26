# Apple Liquid Glass reference

Proto UI draws its own Liquid Glass on every target. These pictures show what it is compared with: the effect of the system, over a scene that any renderer can repeat.

`capture.sh OUTPUT_DIRECTORY [rest|controls|stills|refraction|motion|flick|magnet|pointer|parts|trial|behaviour|styles|probe-ios|probe-ipados|probe-macos]` needs macOS 26 with Xcode 26. It builds `Reference.swift` for the iOS simulator and saves one PNG per frame. The workflow `apple-glass-reference.yml` runs it by hand on a hosted runner and uploads the frames.

The numbers taken from Apple's real controls (sizes, colours, corners, refraction and motion) and the rules for a comparison are in [controls.md](controls.md).

## Scene

All lengths are points; the simulated iPhone 16e has 3 pixels per point.

- 390 × 600, from the top left corner. Squares of 20 × 20: white where row + column is even, otherwise red, yellow, green or blue by column modulo 4. A black line of 1 point starts every 40 points, on top of the squares.
- `-offset` moves the squares to the right. The lines and the glass stay.
- Glass: a capsule of 240 × 56 at (75, 120), a rectangle of 240 × 120 with radius 24 at (75, 220), a circle of 56 at (75, 390).

## Pages of shapes

The other frames measure one property at a time. Each shape sits in the middle of its own band of the scene, which is 60 points higher than the shape. `capture.sh` lists the sizes as width, height and radius. The corners are the continuous ones of the system, except where the list says `circular`.

`u` and `v` are the distances from the centre of the shape, `w` and `h` its size. `picture` in `Reference.swift` turns a level between two bytes into a fixed pattern of both.

| Scene | Level | It shows |
| --- | --- | --- |
| `ramp-x` | `127.5 + 110 u / (w / 2 + 10)` | the place in the scene that each pixel shows; blur does not change a ramp |
| `ramp-y` | `127.5 + 110 v / (h / 2 + 10)` | the same, up and down |
| `edge-x`, `edge-y` | black before a slanted line that starts at the rim, white after it | the blur at each depth |
| `waves` | three sines, one per channel | nothing that a model was fitted to: the test of a model |
| six hexadecimal digits | that colour everywhere | the colour of the glass, its rim and its shadow |

## What changes with size, colour, content, neighbours and touch

The set `behaviour` (`behaviour.sh`) changes one property per group. Run `trial` first: it takes three frames and the press, and so finds an error in the Swift code within minutes.

| Frames | Property | Question |
| --- | --- | --- |
| `label-*` | grey behind the glass, with a real label | Output levels, the colour of the label, and where small glass turns from light to dark |
| `patch-*`, `split-*` | how far one colour reaches beyond the shape | Which area decides the turn |
| `turn-height-*`, `turn-width-*` | one side of the shape | The size at which glass stops turning |
| `between-*`, `taller-*`, `sizes-*`, `corners-*` | size, dark scheme | Shift, blur and rim that the set `rest` lacks |
| `capsules-*` | round ends drawn as half circles | The rim on the outline that other targets draw |
| `interactive-*` | interactive glass that nobody touches | Whether it differs from other glass before a touch |
| `tint-*` | tint | Colour of tinted glass, and whether it still turns |
| `pair-*` | gap between two shapes in one container | Where they join |

Films record a page that states its own time: 14 squares at the bottom count steps of 1/60 s from the start, highest bit first, black for 0 and white for 1.

| Film | It shows |
| --- | --- |
| `levels-light`, `levels-dark` | The grey behind the glass moves over the limit, 4 levels every 2 s, up and down: whether the turn sticks and how long it takes |
| `appear` | Glass that enters and leaves with the default animation, every 2 s |
| `merge` | Two circles whose gap goes from 60 points to 0 and back, 10 s each way |
| `press` | A finger on interactive glass: middle, end, large shape, over white, then two drags |

A film is compressed. Read times and shapes from it, and colours from the PNG frames. `press` needs a UI test (`Press.swift`, `project.yml`); if it fails, `environment.txt` says so and the other frames remain.

## The controls of the system

The set `controls` (`controls.sh`) shows buttons, switches, sliders, segments, menu, popover, alert and sheet of iOS, and checkbox, radio button and switch of macOS. `measures-*.jsonl` holds the size and the font that each control states while it runs.

The set `stills` (`stills.sh`) shows fields, form, progress, gauge, date picker, bars, tabs and menus. `stills-*.jsonl` is the view tree of each page: class, frame, radius, colours, font and effect of every view.

The set `refraction` (`refraction.sh`) shows the controls at rest and held, menu rows under a finger, and glass that moves by 1 point per frame, over `refraction.png`. That picture is the background for every target: 390 × 844 points at 3 pixels per point, with thin lines, hard edges, colours and text. Smooth pages hide the refraction. `refraction.py` made it; use the committed file. The set also films the controls in motion (`motion.sh`), at normal speed and with every window ten times slower; a part that the slow film does not slow down runs outside Core Animation.

The set `parts` holds what a renderer of these controls needs:

| Frames | Content |
| --- | --- |
| `hold/*.png` | Slider, switch and button while a finger rests on them, over eight scenes per page. The squares below the scenes give the number of the page; `hold.txt` lists the pages and the boxes of the controls. In a picture, the control that is larger than the others is the one that is held. |
| `growth.mp4` | How the same controls grow and shrink, with the time in every frame |
| `parts-*` | Bare and tinted glass in the boxes of Apple's buttons |

For a small lens there are more scenes, by the distance from its centre: `steep-x`, `steep-y` and `hues` rise by 3 or 4 levels per point, `cut-x` and `cut-y` are edges that lean by 1 in 5, `lines-x`, `lines-y` and `dots` repeat every 8 points. `demo:light` and `demo:dark` are the scene of the website. The slider appears with its track and without it, because the glass may treat the track differently from the page.

The set `matrix` holds the many scenes that a copy of the effect is judged by. [matrix.md](matrix.md) lists them, with the frames that stay blind.

## The parts as apps use them

The set `styles` shows what the parts look like where people meet them: fields inside a form, a sheet with a title, a popover with a small form. `Styles.swift` and `StylesMac.swift` use the parts of the system without any styling. The workflow runs one job for iOS and one for macOS. `styles-mac.sh OUTPUT_DIRECTORY` takes the macOS pictures and needs no simulator.

Each page gives one picture per look, and a file of the same name with the view tree. `PAGES`, or the input `pages`, takes some pages only. The picture of macOS shows the whole screen, because menus and popovers are windows of their own; it lies over one plain colour.

## Full-spectrum probe

The sets `probe-all`, `probe-ios`, `probe-ipados` and `probe-macos` probe every category of control, not only glass buttons. Dispatch `apple-glass-reference.yml` with `set: probe-all` to run three `macos-26` jobs in parallel, each uploading its own artifact (`apple-probe-ios`, `apple-probe-ipados`, `apple-probe-macos`); `probe-ios`, `probe-ipados` and `probe-macos` can also be run on their own.

| Set | Runner | Content |
| --- | --- | --- |
| `probe-ios` | iPhone 16e simulator | `ProbeAll.swift` pages (`probe-fields`, `probe-buttons-all`, `probe-controls-all`, `probe-overlays-*`) driven by `ProbeAllTouch` (`ProbeAllTouch.swift`): lossless `plain` and `refraction` rest pairs in light and dark, ~60 pt/s finger-glide sweeps with mid-glide PNGs, press-and-drag magnetic pulls, `LAYERS` 60 Hz logs and `.mp4` films. |
| `probe-ipados` | iPad simulator (pointer) | `ProbeAllPointerTouch` smooth `hover()` sweeps with 15/50/85% stops plus press-and-drag over fields, every button style, switches, sliders, segments, bars, menus and overlays. |
| `probe-macos` | native macOS 26 (`probe-mac.sh`) | `ProbeMac.swift` pages `fields`, `buttons`, `controls`, `navigation` and `overlays` compiled straight with `swiftc` (no Xcode project or simulator; `PAGES` filters pages). Drives the real cursor with `CGEvent` HID taps (plus `NSEvent` fallback when Accessibility/EventTap permission is missing) and records hover, 450 ms press and `(+80, -20)` drag PNGs, 60 Hz layer logs and a 60 fps `.mov` per page. |

Commands and analysis:

- iOS: `capture.sh OUTPUT_DIRECTORY probe-ios` or `probe-ipados`. iPadOS uses an iPad simulator and a hardware keyboard stays connected so fields do not push form rows around.
- macOS: `probe-mac.sh OUTPUT_DIRECTORY` (or `capture.sh OUTPUT_DIRECTORY probe-macos`). With `SKIP_ANALYZE=1` and `ANALYZER_PYTHON` set, the summary can be run afterwards.
- `fit/analyze_probe.py OUTPUT_DIRECTORY` (Python 3, NumPy, Pillow) reads the `<page>-<scheme>-<backdrop>-rest.png` pairs, `-hover-`/`-glide-`/`-pressed-`/`-dragged-` PNGs, `.jsonl` control boxes (`frame` in top-left screen points, `scale` in pixels per point) and `motion-*.log` / `*.layers.log` `at` records. It writes `probe-summary.json`, a three-table `probe-summary.md` and side-by-side amplified diff heatmaps under `heatmaps/` covering translucency (`refraction` minus `plain`), hover/finger-glide glow (`dL_interior`, `dL_rim`) and magnetic pull/swell, rise and settle times.
- `python3 -m unittest discover -s experiments/apple-glass-reference/fit -p 'test_*.py'` checks `analyze_probe.py` on synthetic fixtures.

## Fit

The set `magnet` pulls the finger away from a held part, and its log holds the place, size and transform of every layer for each display frame. `fit/layers.py` turns that log into one table per gesture. `flick` lets go of a moving knob and films the light under a finger. `fit/stretch.py` checks the rule for the shape of the knob against its log. `pointer` moves the pointer of an iPad over the controls and has not run yet.

`fit/` holds the tools that turned the frames into numbers. They need Python with NumPy and Pillow, and count colours from 0 to 255. They are kept as they were used, for whoever continues the fit.

| File | Use |
| --- | --- |
| `render.py`, `model.py`, `glass.json` | The CPU reference: draws the glass over any scene. `glass.json` holds the numbers. `internal/models/liquid-glass` is the version that the executors use |
| `pages.py`, `judge.py` | The scenes of the set `rest`, and the error per shape and region. `GLASS_REST` and `GLASS_FIRST` name the folders of the frames |
| `parts.py FRAMES [NAME-PART ...]` | The same for the button sizes of the set `parts` |
| `collect.py FRAMES OUT.npz` | Sorts the pictures of held controls by page and control |
| `analyze_probe.py OUT` | Summarizes the `probe-*` captures into `probe-summary.json`, `probe-summary.md` and `heatmaps/` (see [Full-spectrum probe](#full-spectrum-probe)) |
| `simplex.py` | Searches the numbers with the smallest error |

## Limits

- `scene` and `scene-again`, and `regular-light-0` and its repetition, have to be equal byte for byte, and so have the two equal `waves` pages. Otherwise the frames are no reference.
- The simulator draws the effect with the GPU of the Mac. It has not been compared with a device.
- Glass over glass and glass that scrolls are missing.
