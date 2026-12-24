# Liquid Glass optics

`optics.json` holds the numbers of the glass at rest, and `optics.mjs` the formulas that use them. The Web, Flutter and GPUI executors read the files in `generated/`, so that every target draws the same glass. The numbers come from frames of the iOS 26.2 simulator ([how they were taken](../../../experiments/apple-glass-reference/README.md)).

**Status: provisional.** Names and format stay; numbers change with later fits. A match with a picture of the simulator is claimed only where it was measured, below.

| File | For |
| --- | --- |
| `generated/optics.ts` | The Adapters: constants, output ranges, and colour matrices for an SVG filter |
| `generated/optics.glsl` | WebGL2 and Flutter; the tables are functions, because a Flutter shader has no array to index |
| `generated/optics.wgsl`, `generated/optics.rs` | GPUI and other native targets |

Change `optics.json`, then run `pnpm liquid-glass:optics`. `pnpm check:liquid-glass-optics` compares the generated files and tests the formulas against measured colours.

## One pixel

Lengths are logical pixels. Colours are sRGB-encoded channels from 0 to 1, without conversion to linear light. `side` is the shorter side of the shape.

1. Take the depth below the edge and the direction inward. A box with circular corners gives both; subtract `sink` from its depth. For a radius below half of `side`, take the direction from a box with a radius 1.528 times as large, but not more than half of `side`.
2. Blur the backdrop, then read it at the place moved by `shift(depth)` along `direction`. The blur has the same width at every depth. The direction is straight inward, except for regular glass from `turn-side` up, which also pulls towards the centre of the shape.
3. For regular glass from `turn-side` up, also read the wide average: a very soft blur of the backdrop, which reaches beyond the shape. Small regular glass uses one number instead: the mean luma under the shape, widened on all sides by `small-margin`.
4. Apply `colour`, then the rim.
5. Outside the shape, regular glass casts a shadow: the shape, 10 pt larger on every side, moved down and blurred. Large glass also mixes in the wide average; small glass only darkens.

**Tinted glass at rest** is simpler: the fill is the tint itself, opaque, and only the rim (`withTintRim`) and the shadow make it glass. The backdrop moves the fill by 1 or 2 levels of 255 in light and by up to 11 in dark; the model leaves that out.

**Blur first, then shift.** Over grey edges on a 240 × 120 shape, this order leaves 1.0 level of 255 as error, and shifting first leaves 2.5. The passes therefore do not depend on the shape: one blur and one read for clear glass, and a second, coarse blur for large regular glass.

## Outline

A rounded rectangle of the system has no circular corners, and its capsule has no half circles. The outline leaves the straight side earlier. `sink` states the difference as one rule with three constants: each side of a corner sinks by up to 1.62 % of the radius, as far as the side has room. A capsule has room on its long sides only, and a circle has none. Nothing jumps while a shape is resized or morphs.

The constants come from capsule buttons of 28, 34 and 50 pt. These shapes were not used for them; only their radius was read from the frame:

| Shape                | Radius  | Rule, px at scale 3 (rms) | Circular corner |
| -------------------- | ------- | ------------------------- | --------------- |
| Menu                 | 32 pt   | 0.2                       | 0.8             |
| Sheet, lower corners | 40 pt   | 0.2                       | 1.0             |
| Sheet, upper corners | 37 pt   | 0.4                       | 1.1             |
| Alert                | 33.5 pt | 0.5                       | 0.9             |

Clip, shift and rim all use the corrected depth. An executor that clips with circular corners cuts the glass at the wrong place beside the straight sides.

**Flat fills and clips in CSS.** Largest distance to the rule:

| Form | Box, radius 34 | Capsule of 50 |
| --- | --- | --- |
| `border-radius: r` | 0.55 pt | 0.40 pt |
| `border-radius: 1.033r` for a box | 0.46 pt |  |
| `border-radius: 1.383r; corner-shape: superellipse(1.56)` for a box | 0.16 pt |  |
| `border-radius: 1.157r / r; corner-shape: superellipse(1.13)` for a capsule |  | 0.23 pt |

The error grows with the radius. The box needs a side of at least 2.77 times the radius; a shorter one has less room, and other numbers fit it. An outline in `clip-path` can follow the rule exactly.

## Output range

`LIQUID_GLASS_RANGES` holds the lowest and highest value for every backdrop, without the rim. It is calculated from the formulas in steps of 1/8, not measured.

| Glass               | Channel   | Luma         |
| ------------------- | --------- | ------------ |
| Clear, both schemes | 0.07 to 1 | 0.07 to 1    |
| Regular light       | 0.31 to 1 | 0.61 to 1    |
| Regular dark        | 0 to 0.79 | 0.07 to 0.45 |

Small regular glass turns: light glass becomes dark over a dark backdrop, and dark glass becomes light over a very bright one. Its label then stands on the other range. At a shorter side of 56 it turns, at 120 it does not; nothing between has been measured.

## Known errors

Root mean square difference to the simulator in levels of 255:

| Frame                           | Inside | Edge band, 1.5 to 20 pt | Outer 1.5 pt |
| ------------------------------- | ------ | ----------------------- | ------------ |
| Clear 240 × 120, checks         | 3.5    | 8.8                     | 10           |
| Clear 56 × 56, waves            | 0.9    | 0.9                     | 7            |
| Regular light 240 × 120, checks | 3.0    | 2.3                     | 11           |
| Regular light 56 × 56, checks   | 3.0    | 2.2                     | 13           |
| Clear 240 × 56, waves           | 1.4    | 1.3                     | 9            |
| Regular light 240 × 56, waves   | 1.8    | 1.4                     | 14           |
| Regular light 240 × 260, waves  | 4.1    | 3.9                     | 11           |
| Regular dark 240 × 120, checks  | 2.5    | 2.6                     | 17           |
| Regular dark 56 × 56, checks    | 2.3    | 1.7                     | 18           |

These shapes were not used to fit a number; only `lens-pull` was also tried on 240 × 260 before it was chosen. The fit used the ramps, edges and plain colours, and these pictures: `waves` page 2 of clear, regular light and regular dark, the small shapes of `waves` pages 1 and 3 of regular light, and the capsule of the first dark frame.

- **Rim:** up to about 20 levels off in its outermost pixel row over strong colours, more on dark glass.
- **Capsules:** with half circles instead of `sink`, the outer 1.5 pt are 20 to 31 levels off.
- **Shorter side 80:** the colour is 5 to 6 levels off; the sizes between 56 and 120 are not measured well enough.
- **Shadow:** 0.4 to 1.0 levels off around small glass, 1.3 to 1.9 around large light and 1.6 to 2.0 around large dark glass. Around small light glass it drops at once where the backdrop gets brighter than a mean luma of about 0.951. Not measured: whether that change is animated or held back over a moving backdrop.
- **Rim of tinted glass:** within 2 levels in light and 4 in dark in the middle of the top edge of buttons 28, 34 and 50 pt high. Only blue and red were available, so another tint may differ more.
- **Not measured:** press, motion, pressed tint, merging shapes, label colour, and small dark glass over most averages.
