# Liquid Glass optics

`optics.json` holds the numbers of the glass at rest, and `optics.mjs` the formulas that use them. The Web, Flutter and GPUI executors read the files in `generated/`, so that every target draws the same glass. The numbers come from frames of the iOS 26.2 simulator ([how they were taken](../../../experiments/apple-glass-reference/README.md)).

**Status: provisional.** Names and format stay; numbers change with later fits. A match with a picture of the simulator is claimed only where it was measured, below.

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

1. Take the depth below the edge and the direction inward. Circular corners, such as those of CSS, give both. The continuous corner of Apple takes the depth from its own outline, but the direction from a box with a radius 1.528 times as large.
2. Blur the backdrop, then read it at the place moved by `shift(depth)` along `direction`. The blur has the same width at every depth. The direction is straight inward, except for regular glass from `turn-side` up, which also pulls towards the centre of the shape.
3. For regular glass from `turn-side` up, also read the wide average: a very soft blur of the backdrop, which reaches beyond the shape. Small regular glass uses one number instead: the mean luma under the shape, widened on all sides by `small-margin`.
4. Apply `colour`, then the rim, below.
5. Outside the shape, regular glass casts a shadow: the shape, 10 pt larger on every side, moved down and blurred. Large glass also mixes in the wide average; small glass only darkens.

**Tinted glass at rest** is an opaque fill with rim and shadow. `tintFill` lets the backdrop shade light fills, by up to 28 levels. The model leaves out that dark fills get up to 20 levels lighter and that pale tints take its hue.

**Blur first, then shift.** Over grey edges on a 240 × 120 shape, this order leaves 1.0 level of 255 as error, and shifting first leaves 2.5. The passes therefore do not depend on the shape: one blur and one read for clear glass, and a second, coarse blur for large regular glass.

**Keeping the appearance.** Small glass may turn to the look of the other scheme. An executor that does not turn uses the table, the rim and the shadow of its own look over every backdrop.

## Rim

One line of light inside the edge, 1 pt wide, by one rule for every glass, fill and size. `rim` gives its strength, `withRim` lays it over the colour. It keeps the hue: where a plain blend to white makes a blue Button pale, the system makes its edge a purer blue.

| Over | Takes the light from | Reads of the backdrop |
| --- | --- | --- |
| Clear glass | the blurred backdrop that the pixel already has | none more |
| An opaque fill: a tinted or prominent Button, also without glass | the fill; in the light look by the rule of clear glass | none |
| Regular glass | its own colour, and the blurred backdrop `outsideShift` outside the edge | one more, in the outermost point only |

The light may fall below 0. Clamp the result, not the light: a clamped light makes the dark edge of a green fill up to 28 levels too bright.

**Direction of the light.** `rim-angle` is the axis of the light. The strongest lines are where the edge faces it, on both sides: top left and bottom right. The generated functions take the angle as an input, so that a host with a motion sensor can turn it; without one, pass `rim-angle`.

Only the rim depends on it. Shadows point straight down in every frame. How the system maps the tilt of a device to the angle is unknown, because the simulator has no sensor.

There is no glow outside regular glass or tinted fills: next to them, a black page stays at 0 in all eight directions.

## The lens of a held control

`lens` is the glass of a knob under a finger. It is another formula, not another set of numbers, and it is the same in both schemes:

- The backdrop stays **sharp** and nearly in place. Only the outer fifth of the shorter side bends it, by up to half of that side, and a blurred copy takes over there.
- Red and blue read beside the pixel near the edge, by a share of the place turned a quarter, so the colours part along the shape.
- A level is added and the contrast falls a little. Inside the edge, mostly at the top, some light is lost: the gap between the shape and a softly blurred copy of it further down.
- The rim has a dark side, where the edge faces away from the light, and a bright side that reaches round most of the shape. `lens` includes both.
- Below lies one soft grey shadow. All its lengths are shares of the shorter side, so it grows with the knob.

Fitted to the held slider knob, 58 × 37, over smooth, coloured and cut backdrops ([`knob.py`](../../../experiments/apple-glass-reference/fit/knob.py)). Difference in levels of 255: 0.2 to 1.0 inside, 0.6 to 3.2 in the band near the edge, 11 to 25 in the outermost line. Over hard black and white edges it is 6 to 8 inside. Other sizes were not compared yet.

Two known differences, both seen over the control itself:

- The system knows the track of the control as a layer of its own. Its blue lightens the dark side of the rim by about 30, 75 and 110 levels in red, green and blue over white, and still by 0, 37 and 74 over black. It also colours the shadow by up to 10 levels. The lens sees only the finished backdrop, so its dark side stays neutral.
- While the white comes back after a release, the system also blurs what lies under it.

## Output range

`LIQUID_GLASS_RANGES` holds the lowest and highest value for every backdrop, without the rim. It is calculated from the formulas in steps of 1/8, not measured.

| Glass               | Channel   | Luma         |
| ------------------- | --------- | ------------ |
| Clear, both schemes | 0.07 to 1 | 0.07 to 1    |
| Regular light       | 0.29 to 1 | 0.61 to 1    |
| Regular dark        | 0 to 0.79 | 0.04 to 0.68 |

Small regular glass turns: light glass becomes dark over a dark backdrop, and dark glass becomes light over a very bright one. Its label then stands on the other range. The shorter side decides: in the iOS 26.2 simulator, shapes of 64 (240 × 64) and 65 (86 × 65) turn, shapes of 67 (67 × 102) and 68 (240 × 68) do not. `turn-side` is 66, the middle.

Light glass is still dark over a grey of luma 0.188 and already light over pure red, luma 0.212. The limit lies between them. Dark glass is still dark over a grey of 0.878 and light over yellow, 0.928.

## Known errors

Root mean square difference to the simulator in levels of 255:

| Frame                           | Inside | Edge band, 1.5 to 20 pt | Outer 1.5 pt |
| ------------------------------- | ------ | ----------------------- | ------------ |
| Clear 240 × 120, checks         | 3.5    | 7.6                     | 7.4          |
| Clear 56 × 56, waves            | 0.9    | 0.9                     | 5.5          |
| Regular light 240 × 120, checks | 4.0    | 2.4                     | 7.6          |
| Regular light 56 × 56, checks   | 3.0    | 2.2                     | 8.1          |
| Regular light 240 × 260, waves  | 2.9    | 3.4                     | 9.3          |
| Regular dark 240 × 120, checks  | 2.6    | 2.1                     | 12.8         |
| Regular dark 56 × 56, checks    | 2.3    | 1.7                     | 11.1         |

These shapes were not used to fit a number, except 240 × 260: `lens-pull` was tried on it, and the colour of large glass was fitted to it. The fit used the ramps, edges and plain colours, and these pictures: `waves` page 2 of clear, regular light and regular dark, the small shapes of `waves` pages 1 and 3 of regular light, and the capsule of the first dark frame.

- **Rim:** 1 pixel in 100 of the outer 1.5 pt is off by 25 to 35 levels on clear and light glass, and by 40 to 50 on dark glass. The table holds for the outline of the system; circular corners add an error of their own there.
- **Rim of opaque fills:** root mean square 1.2 in the light look and 0.8 in the dark look, at most 2.9, over the blue, red and green system tints. The light rule was not fitted to any fill.
- **Capsules:** the rim of the simulator differs by 20 to 36 levels, because the system flattens the long sides before the round ends. A half circle, as CSS draws it, has not been compared yet.
- **Colour of large glass:** fitted to 267 shapes with a shorter side of 67 to 300 pt, over 16 groups of backdrops, on the inside of the shape. It is 4 to 6 levels off over a dark page with fine text.
- **Shadow:** 0.4 to 1.0 levels off around small glass, 1.3 to 1.9 around large light and 1.6 to 2.0 around large dark glass. Around small light glass it drops at once where the backdrop gets brighter than a mean luma of about 0.951. Not measured: whether that change is animated or held back over a moving backdrop.
- **Not measured:** press, motion, pressed tint, merging shapes, label colour, and the contrast of small dark glass over averages below 0.42 or above 0.85.
