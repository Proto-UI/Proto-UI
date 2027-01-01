---
kind: design
status: active
date: 2026-12-24
---

# Liquid Glass on the Web: where the backdrop comes from

**Decision:** one optical model with two executors. Executor A runs the model as an SVG filter graph through `backdrop-filter` on a private layer; it sees ordinary page content and works in Chromium. Executor B runs it as a WebGL shader over a source that the app states. Where neither can run, the part paints its opaque fallback and reports which part, which engine and why. Plain CSS blur never stands in for glass.

## Scope and limits

- Web only. GPUI and Flutter share the portable data of the grammar note.
- The probes are in [`experiments/glass-backdrop`](../../experiments/glass-backdrop/README.md). Results marked _measured_ come from Chrome 158 with a software rasteriser. Firefox and Safari facts come from their bug trackers until the hosted run replaces them.
- `spec/**` stays authoritative. This record proposes contract changes and makes none.

## Why no glass shows today

| Cause | Where |
| --- | --- |
| No provider ships: `materialProvider` and `createVisualSink` are optional and unset | `packages/compiler/src/emit/typescript-local.ts`, `packages/adapters/*/src/adapt.ts` |
| Page content is never a source; only a canvas that is a direct child of the scope is | `packages/adapters/base/src/material/source.ts` |
| One pixel under 4.5:1 refuses the whole part | `program.ts`, `rendered-contrast-unsafe` |
| Sources over 1,048,576 pixels are refused, reported as `source-scope-unavailable` | `source.ts` |
| Safari lacks `prefers-reduced-transparency` and Firefox has it behind a flag, so it reads `unknown` and the policy refuses | `preferences.ts`, `shared-policy.ts` |

## Sources of backdrop pixels

| Option | Shows | Does not show | Verdict |
| --- | --- | --- | --- |
| Filter graph through `backdrop-filter: url()` | All content behind the part, live, cross-origin included | Nothing to scripts: the result is unreadable. Chromium only | Executor A |
| Stated source into WebGL | The full model with readable pixels | Content that nobody stated; cross-origin media without CORS | Executor B |
| `foreignObject` copy | Self-contained markup | HTTP images, iframes, canvases; 15 to 20 ms per 500 rows (_measured_) | Rejected |
| Element Capture | A tab capture | Needs a permission prompt; desktop Chrome only | Rejected |
| HTML-in-canvas | Live DOM as a texture | Elements outside the canvas: `InvalidStateError` (_measured_) | Later, opt-in |

### Browser status on 2026-12-24

- WebKit [245510](https://bugs.webkit.org/show_bug.cgi?id=245510) is open; patches such as [84737](https://github.com/WebKit/WebKit/pull/84737) have not landed.
- Firefox [1961378](https://bugzilla.mozilla.org/show_bug.cgi?id=1961378) is open. [1896740](https://bugzilla.mozilla.org/show_bug.cgi?id=1896740) carries a `feDisplacementMap` shader patch.
- `CSS.supports` reportedly answers yes in Firefox although nothing is drawn. An engine is therefore admitted by its frames and named in a list.
- HTML-in-canvas [lists shipping in Chrome 157](http://www.mail-archive.com/blink-dev@chromium.org/msg17593.html).

## What the filter graph can carry

All rows are _measured_.

| Question | Result |
| --- | --- |
| Shift of 60 pt at scale 2 and 3 | Equal to the same 8-bit map evaluated outside the browser, 0 difference |
| Sampling | Nearest pixel, plain sRGB levels with `color-interpolation-filters="sRGB"` |
| One map against the exact shift, scale 3 | mean 2.97, p99 15, maximum 21 of 255 |
| Coarse and fine map, scale 3 | mean 0.82, p99 12, maximum 64 |
| Either one, scale 2 | mean 0.74, p99 10.4, maximum 17 |
| Blur at the edge, layer as large as the shape | Wrong: the input is mirrored at the layer's border |
| Blur at the edge, layer 40 px larger with `clip-path` | Equal to a true blur at all five sampled points |
| Input beyond the viewport | Mirrored at the viewport edge |

The tail of the shift error is not judged yet. The optics lane sets the tolerance, and A counts as `self-optical` in an engine only after its full-page frames meet it against the CPU reference. The specification names the primitives first; the model is never bent to the filter.

## Rules for the private layer

- The filter sits on a `::before` layer. With filters on the roots, nested glass does not see the outer glass; with layers it does.
- `MaterialSurface` owns only inline paint on the root today and treats a root backdrop as competing paint. Both change.
- A document-level `url(#id)` does not resolve inside a shadow root. A `data:` filter works there, and so does a filter in the same root.
- On an ancestor, `opacity` below 1, `filter`, `mask`, `clip-path`, `mix-blend-mode`, `backdrop-filter` and `will-change: opacity` remove the backdrop without any event. Transforms and rounded `overflow: hidden` are harmless.
- `transition-opacity` on the Dialog content root sits above the layer, so that fade has to move into the layer.

## Losing the backdrop in mid-life

An ancestor can start a fade at any time, and no event reports it. The graph therefore ends by drawing its result over the part's opaque fallback colour (`feFlood` under the glass, inside the filter). Without a backdrop only that plate remains, and no script takes part.

| Ancestor effect | Without the plate | With the plate |
| --- | --- | --- |
| `opacity: .99`, `filter`, `mask`, `clip-path`, `will-change: opacity` | See-through | Opaque plate |
| Fade to `.8`, sampled at 0, 1, 500 and 1000 ms | See-through from 0 ms | Plate from 0 ms, fading with the ancestor |
| Fade cancelled | Glass again | Glass again |

The plate is the slot's existing opaque fallback, which the legibility rule already covers. The change from glass to plate is one hard step, so a parent that fades often should fade the layer instead. Probe: `p10`.

## What a user writes

Nothing. Compiled parts with material already import `@proto.ui/compiler/support/material`, which injects the default preferences; the default provider goes to the same place, so other parts gain no bytes. Adapters load it on the first declared material slot. `materialProvider` stays as an override.

## Legibility

No contract owns the 4.5:1 pixel rule. `C-FEEDBACK-MATERIAL-0001-SAFETY` speaks of "unsafe/unknown contrast", which the policy reads as the user preference. `C-LIQUID-GLASS-MAIN-COMMAND-TINT-0001-EVIDENCE` already limits its region to the interior content.

The rule does not conflict with Apple's frames: 14 pt inside the edge, regular glass keeps at least 12.5:1 under black text in light and 5.01:1 under white text in dark. Clear reaches 4.42:1.

Accepted wording for `C-FEEDBACK-MATERIAL-0001-LEGIBILITY`:

- Colour: the final composite against the resolved foreground.
- Area: the part's own content boxes, without rim and shadow.
- Statistic: the minimum.

The numbers wait for the output range of the new colour transform. Executor A cannot read pixels, so there the rule is a proof over every possible backdrop, as `styleTintEnvelope` does today.

## Pixel limit

The limit bounds a path that copies the source to the CPU, checks each alpha, reads the result back and encodes a PNG per part and frame. Executor A copies nothing. Executor B uploads the shape plus its blur radius: about 0.44 million pixels for 240 × 120 at scale 3, against 2.1 million for the scene. The device's largest texture is then the only bound.

## How a picture reaches the screen (2026-12-30)

Until now each picture was read back from WebGL, encoded as PNG, decoded and set as the background of the part. The next picture waited for that. Glass now draws onto a canvas under the content of its part, in the same frame. Nothing is read back.

Three moving panels of 360 × 86, _measured_:

| Machine | PNG background | Canvas layer |
| --- | --- | --- |
| Hosted Mac, Chrome 159 with Metal | 15 updates per second, 40.1 ms script per frame | 42 updates per second, 0.5 ms |
| Container without a graphics card, scale 2 | 12 updates per second, 47.6 ms | 56 updates per second, 15.3 ms |

Rules of the layer:

- It has the lowest level, so content with a negative level stays above it. The picture has the edge of the shape already, so nothing clips it again.
- A framework that sets new text drops it. An observer puts it back before the next paint.
- `position` and `isolation` are lent to the part, not owned: a positioned panel may write its own at any time.
- A part that scrolls, cuts inside a border or takes no children keeps the PNG background.
- Web Components treat it as their own visual node, never as slot content.

The shader is one program for each kind of glass, and the blur reads two texels with one sample. Both leave the pixels within 2 of 255.

## Glass that leaves its scene (2026-12-30)

Executor A now runs. A part uses it when only the browser knows what lies behind: the part is over the page instead of the scene, or text lies between the scene and the part. Every other part stays with executor B. `live-glass.ts` decides, `live-filter.ts` holds the model as a filter.

| Difference from the model, levels of 255 | Root mean square inside | At the rim |
| ---------------------------------------- | ----------------------- | ---------- |
| Regular 120 × 56, dark                   | 1.4                     | 10.3       |
| Regular 240 × 120, light                 | 5.9                     | 6.7        |
| Frosted 240 × 120, dark                  | 7.2                     | 15.0       |

_Measured_ over text and coloured rows in Chromium at scale 2. The rim lies within 1.5 device pixels. Most of the rest comes from the backdrop that the browser cuts at the box: a wide blur has less to read near the edge.

- The filter sits on the part itself, not on a layer of its own. Glass inside other glass therefore keeps its opaque fallback, as before.
- A private layer 40 px larger than the part brings the inside of large glass to 3.9 and of frosted glass to 4.2, and the rim to 4.7 and 6.4. It also filters more than twice the area of a toast. The part keeps its own box until that is worth its price.
- A part on its way in passes the edge of its scene. The two executors differ a little, so the picture stays until the part rests. This way a toast changes no more than once.
- A counts as `self-optical` in Chromium with these numbers. `live-glass.browser.test.ts` holds them, and the change between both executors in every frame.
- Three moving panels on a hosted Mac: 26 updates per second, against 42 for executor B. That is why B stays first.
- The shadow keeps the colour that it had over the scene. A part that never was over one gets the shadow of a middle grey.
- Safari and Firefox draw no such filter and keep the opaque fallback.

## Portable interface

The record that every executor takes, and the facts it returns, are in [the grammar note](2026-12-24-liquid-glass-grammar.md).

## Held

| Question | Waits for |
| --- | --- |
| A as the default, also over a scene | The speed of B, and the edge that a larger layer gives |
| A separate `unsupported` value for the transparency query | Its own contract change, together with B on Safari and Firefox |
| A flip of small glass with its backdrop | The proposal in [the grammar note](2026-12-24-liquid-glass-grammar.md) |
| Dimming or lift under content on clear glass | A comparison with and without it; Apple's exact picture stays the target |

## Next

1. Run the probes in Safari, Firefox and GPU Chrome on a hosted Mac.
2. State the lowest proven Chromium version, WebView included.
3. Decide [the grammar](2026-12-24-liquid-glass-grammar.md) that the portable input follows.
4. Build the provider core with A behind an explicit option.
5. Let B resolve simple CSS backdrops by itself: colour, gradient, readable image.
