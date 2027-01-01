# Liquid Glass optics

`optics.json` holds the numbers of the glass at rest, and `optics.mjs` the formulas that use them. The Web, Flutter and GPUI executors read the files in `generated/`, so that every target draws the same glass. The numbers come from frames of the iOS 26.2 simulator ([how they were taken](../../../experiments/apple-glass-reference/README.md)).

**Status: provisional.** Names and format stay; numbers change with later fits. A match is claimed only where it was measured, below.

| File | For |
| --- | --- |
| `generated/optics.ts` | The Adapters: constants, output ranges, and colour matrices for an SVG filter |
| `generated/optics.glsl` | WebGL2 and Flutter, which compiles it to SkSL; constants, and functions for the tables and the rim. The tables are functions, because a Flutter shader has no array to index |
| `generated/optics.wgsl` | Native targets with shaders; the same functions |
| `packages/compiler/support/flutter/proto_optics.{dart,glsl}` | The Flutter support library: the same shader file, and the constants for its Dart code |
| `packages/compiler/support/gpui/src/optics.rs` | The GPUI support crate, which draws on the CPU |

Change `optics.json`, then run `pnpm liquid-glass:optics`. `pnpm check:liquid-glass-optics` compares the generated files and tests the formulas against measured colours.

## One pixel

Lengths are logical pixels. Colours are sRGB-encoded channels from 0 to 1, without conversion to linear light. `side` is the shorter side of the shape.

1. Take the depth below the edge and the direction inward. Circular corners, as in CSS, give both; `sink` subtracts from the depth the flatter outline of the system, as far as each side has room (none for a circle, long sides for a capsule).
2. Blur the backdrop, then read it at the place moved by `shift(depth)` along `direction`. The blur has the same width at every depth. The direction is straight inward, except for regular glass from `turn-side` up, which also pulls towards the centre of the shape.
3. For regular glass from `turn-side` up, also read the wide average: a very soft blur of the backdrop, which reaches beyond the shape. Small regular glass uses one number instead: the mean luma under the shape, widened on all sides by `small-margin`.
4. Apply `colour`, then the rim, below.
5. Outside the shape, regular glass casts a shadow: the shape, 10 pt larger on every side, moved down and blurred. Large glass also mixes in the wide average; small glass only darkens.

**Frosted glass** (panels on macOS) bends nothing and never turns: `withLine`, `frostedShadow`.

**Tinted glass at rest** is an opaque fill with rim and shadow. `tintFill` lets the backdrop shade light fills, by up to 28 levels. Not modelled: dark fills get up to 20 levels lighter, pale tints take its hue.

**Blur first, then shift.** Over grey edges on a 240 × 120 shape, this order leaves 1.0 level of 255 as error, and shifting first leaves 2.5. The passes therefore do not depend on the shape: one blur and one read for clear glass, and a second, coarse blur for large regular glass.

**Keeping the appearance.** Small glass may turn to the look of the other scheme. An executor that does not turn uses the table, the rim and the shadow of its own look over every backdrop.

## Rim

One line of light inside the edge, 1 pt wide, by one rule for every glass, fill and size. `rim` gives its strength, `withRim` lays it over the colour. It keeps the hue: where a plain blend to white makes a blue Button pale, the system makes its edge a purer blue.

| Over | Takes the light from | Reads of the backdrop |
| --- | --- | --- |
| Clear glass | the blurred backdrop that the pixel already has | none more |
| An opaque fill: a tinted or prominent Button, also without glass | the fill; in the light look by the rule of clear glass | none |
| Regular glass | its own colour, and the blurred backdrop `outsideShift` outside the edge | one more, in the outermost point only |

The light may fall below 0. Clamp the result, not the light, or the dark edge of a green fill gets 28 levels too bright.

**Direction of the light.** `rim-angle` is the axis of the light. The strongest lines are where the edge faces it, on both sides: top left and bottom right. The generated functions take the angle, so that a motion sensor can turn it; without one, pass `rim-angle`.

Only the rim depends on it. Shadows point straight down in every frame. How the system maps the tilt of a device to the angle is unknown, because the simulator has no sensor.

There is no glow outside regular glass or tinted fills: next to them, a black page stays at 0 in all eight directions.

## The lens of a held control

`lens` is the glass of a control under a finger, the same in both schemes. The backdrop stays sharp and only its outer fifth bends; red and blue part there. Rim, inner shade and one grey shadow belong to it.

A **thin** lens (held segment or tab) bends a band of 6 px and parts it into seven rays, by the share its fill leaves open. Fit: [`controls.md`](../../../experiments/apple-glass-reference/controls.md#knob-from-white-to-glass-and-back).

## Output range

`LIQUID_GLASS_RANGES` holds the lowest and highest value for every backdrop, without the rim. It is calculated in steps of 1/8, not measured.

| Glass               | Channel   | Luma         |
| ------------------- | --------- | ------------ |
| Clear, both schemes | 0.07 to 1 | 0.07 to 1    |
| Regular light       | 0.29 to 1 | 0.61 to 1    |
| Regular dark        | 0 to 0.79 | 0.04 to 0.68 |

Small regular glass turns: light glass becomes dark over a dark backdrop, and dark glass becomes light over a very bright one. Its label then stands on the other range. The shorter side decides: 240 × 64 and 86 × 65 turn, 67 × 102 and 240 × 68 do not. `turn-side` is 66, the middle.

Light glass is still dark over a grey of luma 0.188 and already light over pure red, luma 0.212. Dark glass is still dark over a grey of 0.878 and light over yellow, 0.928.

## Known errors

RMS difference to the simulator, of 255:

| Frame                           | Inside | Edge band, 1.5 to 20 pt | Outer 1.5 pt |
| ------------------------------- | ------ | ----------------------- | ------------ |
| Clear 240 × 120, checks         | 3.5    | 7.6                     | 7.4          |
| Clear 56 × 56, waves            | 0.9    | 0.9                     | 5.5          |
| Regular light 240 × 120, checks | 4.0    | 2.4                     | 7.6          |
| Regular light 56 × 56, checks   | 3.0    | 2.2                     | 8.1          |
| Regular light 240 × 260, waves  | 2.9    | 3.4                     | 9.3          |
| Regular dark 240 × 120, checks  | 2.6    | 2.1                     | 12.8         |
| Regular dark 56 × 56, checks    | 2.3    | 1.7                     | 11.1         |

These shapes were not used to fit a number, except 240 × 260, for `lens-pull` and the colour of large glass.

- **Rim:** 1 pixel in 100 of the outer 1.5 pt is off by 25 to 35 levels on clear and light glass, and by 40 to 50 on dark glass. The table holds for the outline of the system; circular corners add an error of their own there.
- **Rim of opaque fills:** root mean square 1.2 in the light look and 0.8 in the dark look, at most 2.9, over the blue, red and green system tints. The light rule was not fitted to any fill.
- **Capsules:** the rim of the simulator differs by 20 to 36 levels, because the system flattens the long sides before the round ends.
- **Colour of large glass:** fitted to 267 shapes with a shorter side of 67 to 300 pt, over 16 groups of backdrops, on the inside of the shape. It is 4 to 6 levels off over a dark page with fine text.
- **Shadow:** 0.4 to 1.0 levels off around small glass, 1.3 to 1.9 around large light and 1.6 to 2.0 around large dark glass. Around small light glass it drops at once where the backdrop gets brighter than a mean luma of about 0.951. Not measured: whether that change is animated or held back over a moving backdrop.
- **Not measured:** press, motion, pressed tint, merging shapes, label colour, and the contrast of small dark glass over averages below 0.42 or above 0.85.

## Precision during refresh

The host chooses the maximum density after material admission. Full, balanced and economy sample at 1, 0.75 and 0.5 of the allowed linear resolution. The default is fixed full precision. The source rectangle, layout, nominal blur radius, focus, text, hit regions and preference checks keep their logical units. A refusal still shows the opaque fallback. Lower precision can soften narrow highlights.

The performance section of `optics.json` generates the host constants. Three consecutive over-budget samples lower precision by one step. Forty-five below 75% of budget raise it by one step up to the chosen ceiling. A sample between these thresholds interrupts either streak. Changing policy resets the decision. No refresh timer runs for calibration.

| Host | Selection | Feedback signal |
| --- | --- | --- |
| React, Vue 3, Vue 2 and Web Components with the shared material sink | Set `data-glass-quality="balanced"` or `"economy"` and optionally `data-glass-adaptive="on"` on the document root. Remove both for defaults. Custom providers can supply `quality()` and `adaptive()`. | Time spent preparing and submitting a fresh surface, with an 8 ms budget. This excludes asynchronous GPU time. For live CSS filters the host controls mask sampling only. |
| GPUI | Install `glass::Performance { quality: glass::Quality::Balanced, adaptive: true, ..Default::default() }.state(cx)`. | CPU drawing time per new picture. The default budget is 8 ms. Zero disables tuning. |
| Flutter | Wrap a subtree with `ProtoGlassPerformance(quality: ProtoGlassQuality.balanced, adaptive: true, child: ...)`. | Engine raster time against the display interval. Without timings the requested precision stays fixed. |

The Web executor generates centre weights ahead of time and plans up to 12 pairs of linear samples per blur direction once per quantized kernel. The bounded plan cache stores no scene data. A changed source still invalidates the blurred pixels. On Flutter, surfaces sharing an image, radius and precision can share the derived image. GPUI prepares the interpolation weights before the inner pixel loop.

Run `node experiments/glass-refresh/revisions.mjs` from the repository root, optionally followed by a trusted baseline commit with the same direct canvas API. The probe alternates two images, verifies both colours and fences each frame with a pixel read. It measures synchronous draw completion including readback. Use a fixed browser and GPU for comparisons. It does not measure presentation latency.
