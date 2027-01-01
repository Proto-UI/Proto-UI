# Precision during refresh

The host chooses the maximum density after material admission. Full, balanced and economy sample at 1, 0.75 and 0.5 of the allowed linear resolution. The default is fixed full precision. The source rectangle, layout, nominal blur radius, focus, text, hit regions and preference checks keep their logical units. A refusal still shows the opaque fallback. Lower precision can soften narrow highlights.

## Configure the adaptive policy

The performance section of `optics.json` generates the host constants. Three consecutive over-budget samples lower precision by one step. Forty-five below 75% of budget raise it by one step up to the chosen ceiling. A sample between these thresholds interrupts either streak. Changing policy resets the decision. No refresh timer runs for calibration.

| Host | Selection | Feedback signal |
| --- | --- | --- |
| React, Vue 3, Vue 2 and Web Components with the shared material sink | Set `data-glass-quality="balanced"` or `"economy"` and optionally `data-glass-adaptive="on"` on the document root. Remove both for defaults. Custom providers can supply `quality()` and `adaptive()`. | Time spent preparing and submitting a fresh surface, with an 8 ms budget. This excludes asynchronous GPU time. For live CSS filters the host controls mask sampling only. |
| GPUI | Install `glass::Performance { quality: glass::Quality::Balanced, adaptive: true, ..Default::default() }.state(cx)`. | CPU drawing time per new picture. The default budget is 8 ms. Zero disables tuning. |
| Flutter | Wrap a subtree with `ProtoGlassPerformance(quality: ProtoGlassQuality.balanced, adaptive: true, child: ...)`. | Engine raster time against the display interval. Without timings the requested precision stays fixed. |

## What the renderers reuse

The Web executor generates centre weights ahead of time and plans up to 12 pairs of linear samples per blur direction once per quantized kernel. The bounded plan cache stores no scene data. A changed source still invalidates the blurred pixels. On Flutter, surfaces sharing an image, radius and precision can share the derived image. GPUI prepares the interpolation weights before the inner pixel loop.

## Measure synchronous frame cost

Run `node experiments/glass-refresh/revisions.mjs` from the repository root, optionally followed by a trusted baseline commit with the same direct canvas API. Check out that commit in a separate, clean Git worktree with its locked dependencies installed first. The probe bundles each worktree from its own sources, including shader and optics imports.

The probe alternates two images, verifies both colours and fences each frame with a pixel read. It measures synchronous draw completion including readback. Use a fixed browser and GPU for comparisons. It does not measure presentation latency.
