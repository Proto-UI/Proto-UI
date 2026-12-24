---
kind: design
status: active
date: 2026-12-24
---

# The record that every glass executor takes

**Proposal:** one input record and one set of constants serve the Web, Flutter and GPUI executors and the CPU reference. An executor adds only the place of the part on the screen.

## Scope and limits

- The authored fields are in [the grammar note](2026-12-24-liquid-glass-grammar.md). This record is internal: authors never see it.
- The Flutter facts come from the Flutter lane, which ran 3.44.9 or read its source. The GPUI facts come from the GPUI lane, which read the source of 0.3.0 and has run nothing yet.

## Input

```ts
/** sRGB-encoded channels from 0 to 1. All blending happens on these encoded values. */
type Rgb = readonly [number, number, number];

type StatedSource =
  | { kind: 'color'; color: Rgb }
  | { kind: 'gradient' | 'image'; width: number; height: number; pixels: unknown };

type GlassInput = {
  /** Relative to the part. One entry today. Several entries need the merging of `joins`, which is a proposal. */
  shapes: readonly { x: number; y: number; width: number; height: number; radius: number }[];
  /** Device pixels per logical pixel, without the transforms of ancestors. */
  scale: number;
  variant: 'regular' | 'clear';
  scheme: 'light' | 'dark';
  /** The final style fill when the part asks for tint. */
  tint: Rgb | null;
  /** The opaque plate below the glass. */
  fallback: Rgb;
  /** The foreground role in both schemes, as the theme states it. */
  ink: { light: Rgb; dark: Rgb };
  content: 'follows-glass' | 'held';
  /** The stated source and the origin of the part in it, in logical pixels; null on a live executor. */
  stated: { source: StatedSource; origin: { x: number; y: number } } | null;
  press: { strength: number; contact: { x: number; y: number } | null } | null;
};
```

| Rule | Text |
| --- | --- |
| Coordinates | Logical pixels, origin at the top left of the part. `press.contact` uses the same ones; the producer converts the normalized contact of the contract |
| Rounding | The host first rounds the box to device pixels; `shapes` and `stated.origin` carry the rounded box in logical pixels. `scale` can be a fraction |
| Placement | No field: the executor maps the part to device pixels on every frame |
| Radius | One number, clamped by the producer to half of the shorter side; a part with different corners is refused |
| Scheme and inks | The theme passes them, or the app does when it has its own theme; a missing one is refused with a located diagnostic |
| Preferences | The app may state a preference that the host cannot report. An unstated one stays `unknown`, and the refusal names it |
| Shapes | The specification states the largest number, because a Flutter shader has a fixed layout |

## Output of the stated-source executor

- **Pixels:** sRGB, 8 bits per channel, straight alpha. The shape is opaque; shadow and rim outside it carry alpha.
- **Content:** only the stated source shows through. Other content between source and glass, and other glass, do not. No host can detect that case, so the contract has to say it.

## Facts and refusals

```ts
type GlassFacts = {
  executor: 'live-backdrop' | 'stated-source';
  /** Whether the host can read the average below the shape. */
  readable: boolean;
};
```

The space painted outside the shape, for shadow and rim, is a derived value: the specification gives it from variant and shape, so it is known before layout.

| Refusal | Known | Result |
| --- | --- | --- |
| The target has no executor | At compile time | Located diagnostic; the build fails for that part |
| This engine has none, such as Flutter on Skia | At run time | The part paints `fallback` and reports one code once |

The run-time codes are a closed set: `engine-unsupported`, `source-unavailable`, `source-too-large`, `scheme-missing`, `corners-unequal`, `preference`.

## Constants

One data file of the optics lane holds the constants. Generators print it for the CPU reference, the filter graph, GLSL, the Flutter shader and Rust. It follows these rules:

- **Tables** are closed forms or short, evenly spaced lists, each with its range and tolerance. A Flutter shader reads only numbers and pictures of 8 bits.
- **Blur** is a function: kernel, sigma in logical pixels and how sigma varies across the shape. A Flutter shader receives either the sharp or the blurred backdrop, never both.
- **Order** of blur, shift and colour is stated, because another order gives another picture.

## Open

| Question | Why it matters |
| --- | --- |
| Hysteresis or a turn over time | A live executor cannot read the backdrop, so it can only compute from the present frame |
| Glass and content that turn together on Flutter and GPUI | A second filter above the content is unproven on Flutter; on GPUI the content must be laid out after the glass has its bounds |
| `unknown` transparency preference | Flutter and GPUI always report it, and so do Safari and Firefox; the policy refuses it today. A separate contract change decides |
