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

1. Take the depth below the edge and the direction inward. Circular corners, such as those of CSS, give both. The continuous corner of Apple takes the depth from its own outline, but the direction from a box with a radius 1.528 times as large. For a capsule, subtract `sink` from the depth of the circular corner.
2. Blur the backdrop, then read it at the place moved by `shift(depth)` along `direction`. The blur has the same width at every depth. The direction is straight inward, except for regular glass from `turn-side` up, which also pulls towards the centre of the shape.
3. For regular glass from `turn-side` up, also read the wide average: a very soft blur of the backdrop, which reaches beyond the shape. Small regular glass uses one number instead: the mean luma under the shape, widened on all sides by `small-margin`.
4. Apply `colour`, then the rim. Outside the shape, regular glass casts a shadow, which also mixes in the wide average.

**Blur first, then shift.** Over grey edges on a 240 × 120 shape, this order leaves 1.0 level of 255 as error, and shifting first leaves 2.5. The passes therefore do not depend on the shape: one blur and one read for clear glass, and a second, coarse blur for large regular glass.

## Outline of a capsule

The capsule of the system is not a box with half circles at its ends. Its outline leaves the long side earlier, by up to 0.4 pt at a height of 50. `sink` states the difference, measured on buttons of 28, 34 and 50 pt; it is off by 0.03 pt at most. Clip, shift and rim all use the corrected depth. An executor that clips with half circles would cut the glass at the right place only on the straight part.

Between a capsule and a rounded box, `sink` changes smoothly, so that nothing jumps while a shape is resized or morphs:

- **Radius:** full where twice the radius is the shorter side, then linear to nothing at 0.8 of it (`capsule-from`).
- **Length:** full from a long side of 1.309 times the shorter one, then linear to nothing at a circle.

Both ends are measured. The way between them is a choice, because no frame shows such a shape.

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
- **Shadow of small glass:** 3 to 5 levels off.
- **Not measured:** press, motion, tint, merging shapes, label colour, and small dark glass over most averages.
