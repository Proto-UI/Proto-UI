# Liquid Glass optics

`optics.json` holds the numbers of the glass at rest, and `optics.mjs` the formulas that use them. The Web, Flutter and GPUI executors read the files in `generated/`, so that every target draws the same glass. The numbers come from frames of the iOS 26.2 simulator ([how they were taken](../../../experiments/apple-glass-reference/README.md)).

**Status: provisional.** Names and format stay; numbers change with later fits. A match with a picture of the simulator is claimed only where it was measured, below.

| File | For |
| --- | --- |
| `generated/optics.ts` | The Adapters: constants, output ranges, and colour matrices for an SVG filter |
| `generated/optics.glsl` | WebGL2 and Flutter; the tables are functions, because a Flutter shader has no array to index |
| `generated/optics.wgsl` | Native targets with shaders |
| `packages/compiler/support/gpui/src/optics.rs` | The GPUI support crate, which draws on the CPU |

Change `optics.json`, then run `pnpm liquid-glass:optics`. `pnpm check:liquid-glass-optics` compares the generated files and tests the formulas against measured colours.

## One pixel

Lengths are logical pixels. Colours are sRGB-encoded channels from 0 to 1, without conversion to linear light. `side` is the shorter side of the shape.

1. Take the depth below the edge and the direction inward. Circular corners, such as those of CSS, give both. The continuous corner of Apple takes the depth from its own outline, but the direction from a box with a radius 1.528 times as large.
2. Blur the backdrop, then read it at the place moved inward by `shift(depth)`. The blur has the same width at every depth.
3. For regular glass from `turn-side` up, also read the wide average: a very soft blur of the backdrop, which reaches beyond the shape. Small regular glass uses one number instead, the mean luma under the shape.
4. Apply `colour`, then the rim. Outside the shape, regular glass casts a shadow, which also mixes in the wide average.

**Blur first, then shift.** Over grey edges on a 240 × 120 shape, this order leaves 1.0 level of 255 as error, and shifting first leaves 2.5. The passes therefore do not depend on the shape: one blur and one read for clear glass, and a second, coarse blur for large regular glass.

## Output range

`LIQUID_GLASS_RANGES` holds the lowest and highest value for every backdrop, without the rim. It is calculated from the formulas in steps of 1/8, not measured.

| Glass               | Channel   | Luma         |
| ------------------- | --------- | ------------ |
| Clear, both schemes | 0.07 to 1 | 0.07 to 1    |
| Regular light       | 0.31 to 1 | 0.61 to 1    |
| Regular dark        | 0 to 0.79 | 0.07 to 0.45 |

Small regular glass turns: light glass becomes dark over a dark backdrop, and dark glass becomes light over a very bright one. Its label then stands on the other range. At a shorter side of 56 it turns, at 120 it does not; nothing between has been measured.

## Known errors

Root mean square difference to the simulator in levels of 255, over frames that were not used for the fit:

| Frame                           | Inside | Edge band, 1.5 to 20 pt | Outer 1.5 pt |
| ------------------------------- | ------ | ----------------------- | ------------ |
| Clear 240 × 120, checks         | 3.5    | 8.8                     | 25           |
| Clear 56 × 56, waves            | 0.9    | 0.9                     | 21           |
| Regular light 240 × 120, checks | 3.0    | 6.6                     | 13           |
| Regular light 56 × 56, waves    | 10.7   | 10.7                    | 13           |
| Regular dark 240 × 120, checks  | 2.5    | 6.6                     | 23           |
| Regular dark 56 × 56, checks    | 2.2    | 1.6                     | 17           |

- **Rim:** its place is right, its colour over a strongly coloured backdrop is not.
- **Edge band of large regular glass:** an unexplained coloured difference near the edge.
- **Small regular light glass over strong colours:** too far off as a whole.
- **Shadow:** 2 to 6 levels off over coloured backdrops.
- **Not measured:** press, motion, tint, merging shapes, label colour, and small dark glass over most averages.
