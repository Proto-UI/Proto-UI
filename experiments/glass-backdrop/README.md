# Glass backdrop probes

Small checks of what a browser shows behind an element, for [the Web backdrop record](../../internal/records/2026-12-24-liquid-glass-web-backdrop.md). Each prints its answer.

```sh
export PUI_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome PROBE_OUT=/tmp/glass-backdrop
node experiments/glass-backdrop/p1-displacement.mjs && python3 experiments/glass-backdrop/p1-displacement.py
```

| Probe | Question                                                                           |
| ----- | ---------------------------------------------------------------------------------- |
| `p1`  | Does `feDisplacementMap` equal the same map evaluated outside the browser?         |
| `p2`  | Does the chain of blur, shift and colour equal its stages?                         |
| `p3`  | Which scopes, ancestors and kinds of content work? What does `foreignObject` lose? |
| `p4`  | What can HTML-in-canvas draw?                                                      |
| `p5`  | How precise are one and two 8-bit maps over a shift of 60 points?                  |
| `p6`  | Relative cost while the page scrolls; a software rasteriser gives no device number |
| `p7`  | A private `::before` layer and nested glass                                        |
| `p8`  | What lies beyond the border of the layer and of the viewport?                      |
| `p9`  | Blur at the edge, with and without a larger layer                                  |
| `p10` | What remains when an ancestor takes the backdrop away?                             |
| `p11` | Can glass and label turn dark with the backdrop inside the compositor?             |

`p1`, `p2` and `p5` save frames that the `.py` file of the same name compares; they need NumPy and Pillow.

`engines.mjs` runs one page of checks in Safari, Firefox and any Chrome through WebDriver.

Take full-page screenshots. A clipped Playwright screenshot shrinks the backdrop and gives wrong pixels.
