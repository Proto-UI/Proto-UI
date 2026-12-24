---
kind: investigation
status: active
date: 2026-12-24
---

# Liquid Glass on Flutter: where the backdrop comes from

**Decision:** two executors run one optical model. Where Impeller runs, the model is a fragment shader in a `BackdropFilter`. For Skia and Flutter Web, the same shader later samples a picture of a background that the app marks. Where neither can run, the part paints its opaque fallback and a located diagnostic says why. A plain `ImageFilter.blur` never stands in for glass.

## Scope and limits

- The probe is in [`experiments/glass-flutter`](../../experiments/glass-flutter/README.md). Its lens only tests the mechanism; nothing here compares a picture with Apple's glass.
- _Run_ means Flutter 3.44.9 in `flutter test`, with Impeller on a software Vulkan driver and with Skia. No device and no browser ran. _Read_ means the source of that SDK and its engine.
- Timings on a software driver say nothing about a device, so none are given.

## Where a backdrop shader runs

| Platform | Impeller | Basis |
| --- | --- | --- |
| `flutter test` | Only with `--enable-impeller`; otherwise `ImageFilter.shader` throws `UnsupportedError` | Run |
| iOS | Always | Read |
| Android | From API 29, except on Vivante GPUs | Read |
| macOS | Only when the app sets `FLTEnableImpeller` | Read |
| Windows | Only when started with `--enable-impeller=true` | Read |
| Linux | Built for Vulkan and OpenGL; the default was not established | Read |
| Web | Never: `isShaderFilterSupported` is false and the constructor throws | Read |

`ImageFilter.isShaderFilterSupported` gives the answer while the app runs. The compiler cannot know it.

## What the filter does

| Question | Result, all run |
| --- | --- |
| Rim and shadow outside the part | They need a filter region that is larger than the part, and ancestors that do not clip it |
| Coordinates | Pixels of the whole bound texture, not of the part |
| A moved part | The part passes its global box each frame; with an old box the lens stays behind |
| Glass over glass | The upper one refracts the lower one |
| Inside `Opacity` or an anti-aliased clip | Works |
| Inside `Clip.antiAliasWithSaveLayer` | The rest of that layer turns transparent. A built-in blur does the same |

On the OpenGL backend the y axis of the texture is flipped, and the shader has to correct it. That comes from the documentation; it did not run.

## A backdrop that parts share

Each `BackdropFilter` copies what lies behind it. Below one `BackdropGroup`, filters with its key read a single copy, taken before the first of them. The test draws two parts once with a copy each and once with the shared one, and counts the pixels that differ by more than 8 of 255 levels.

| Two parts | Pixels that differ, of 120,000 | Reason |
| --- | --- | --- |
| Apart | 0 | Both see the same backdrop |
| Overlapping | 6,433 | The upper one does not refract the lower one |
| Apart, with content painted between them | 3,486 | The second one misses that content |

- A glass part takes the key of the nearest group and never creates a group, because only the app knows whether its parts overlap.
- Shapes that melt into each other need one filter that draws them all. Two filters cannot see each other's edge, with or without a group.

## A preference that Flutter cannot report

Flutter reports high contrast, but not whether the user asks for less transparency. The owner of the project decided that such a host shows glass. The part tells the application what it does not know, in a notice that is separate from a refusal. A stated wish for less transparency gives the opaque fallback.

## The captured picture

`RenderRepaintBoundary.toImageSync` takes a picture of the background, and a `CustomPaint` gives it to the shader as a sampler.

- With Impeller, no pixel differs by more than 8 levels from the backdrop filter. With Skia, fewer than 20 of 120,000 do.
- The app has to wrap its background in a boundary, and the background is painted once more.
- Content that is not in the boundary does not show in the glass.

## Pictures for tests

`matchesGoldenFile` always writes one pixel per logical pixel. For the scale of a device, a test calls `RenderRepaintBoundary.toImage(pixelRatio: …)` and compares that image.

## Next

1. Print the shared optical model as a Flutter shader and pass it the part's global box.
2. Compare its frames with the reference frames.
3. Add the captured picture for Skia and the Web.
