---
kind: investigation
status: active
date: 2026-12-24
---

# Liquid Glass on GPUI: where the backdrop comes from

**Decision:** GPUI draws glass over a background that the app states. The part computes its picture on the CPU and paints it as an image. Where nothing is stated, the part paints its opaque fallback and reports why. The blur of the window or of the system never stands in for glass.

## Scope and limits

- The probe is in [`experiments/glass-gpui`](../../experiments/glass-gpui/README.md). It ran on Linux with GPUI 0.3.0, its wgpu renderer and a software driver. Metal and Windows did not run.
- The lens is a stand-in without blur. Nothing here compares a picture with Apple's glass.

## Why not the live backdrop

GPUI 0.3.0 has no element that samples what is painted below it, and no way for an app to add a shader. A live backdrop needs a fork or an upstream change.

## What the probe shows

| Question | Result |
| --- | --- |
| Does the window show the computed pixels? | Yes. No channel differs at scale 1, 1.25, 1.5, 2 and 3, inside the shape and in the shadow |
| Can the check fail? | Yes. An image one device pixel wider than its box changes at least 4,613 channels |
| Which alpha? | Straight. The renderer multiplies by it |
| Who rounds the box? | The layout of GPUI, scroll offsets included |
| Can the label turn with the glass? | Yes, in the same frame, for one more layout of the content in that frame |

| Cost on one thread, not optimized  | Time                  |
| ---------------------------------- | --------------------- |
| New image for 240 × 56 at scale 2  | 7 ms                  |
| New image for 360 × 240 at scale 2 | 29 ms                 |
| A part that does not change        | 0.03 ms for each draw |

Each press step and each frame of a moving part needs a new image. The blur of the real model comes on top.

## The design

1. `glass::scene(source).child(…)` paints a colour, a gradient or an image and states it. The stated source and the painted one cannot differ.
2. A part takes the nearest scene around it. `in-app-backdrop` resolves to that scene, because every glass part of the library asks for it. The result names the requested source and the actual one.
3. The part keeps its image until its size, place, press or source changes.
4. The support element always paints the plate, either glass or `fallback`. A late refusal needs no second layout.
5. GPUI reports neither the transparency nor the contrast preference, so the app can state them. The material contract decides what an unstated one means.
6. The compiler refuses `behind-window` and `adaptive-blur` with a source location.
7. The glass holds the appearance of the scheme and reports `appearance-held`.

Content between the scene and the glass does not show through, and neither does other glass. A part that is painted outside the scene, such as an overlay, falls back.

## Next

1. The support element, with the scene and the refusals.
2. The constants of the optical model as Rust. Until they exist, no part draws glass.
3. The cost with the real blur, with rows on several threads.
4. Frames against the Apple reference.
