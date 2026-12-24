# Apple Liquid Glass reference

Proto UI draws its own Liquid Glass on every target. These pictures show what it is compared with: the effect of the system, over a scene that any renderer can repeat.

`capture.sh OUTPUT_DIRECTORY` needs macOS 26 with Xcode 26. It builds `Reference.swift` for the iOS simulator and saves one PNG per frame. The workflow `apple-glass-reference.yml` runs it by hand on a hosted runner and uploads the frames.

The numbers taken from Apple's real controls (sizes, colours, corners, refraction and motion) and the rules for a comparison are in [controls.md](controls.md).

## Scene

All lengths are points; the simulated iPhone 16e has 3 pixels per point.

- 390 × 600, from the top left corner. Squares of 20 × 20: white where row + column is even, otherwise red, yellow, green or blue by column modulo 4. A black line of 1 point starts every 40 points, on top of the squares.
- `-offset` moves the squares to the right. The lines and the glass stay.
- Glass: a capsule of 240 × 56 at (75, 120), a rectangle of 240 × 120 with radius 24 at (75, 220), a circle of 56 at (75, 390).

## Pages of shapes

The other frames measure one property at a time. Each shape sits in the middle of its own band of the scene, which is 60 points higher than the shape. `capture.sh` lists the sizes as width, height and radius. The corners are the continuous ones of the system, except where the list says `circular`.

`u` and `v` are the distances from the centre of the shape, `w` and `h` its size. `picture` in `Reference.swift` turns a level between two bytes into a fixed pattern of both.

| Scene | Level | It shows |
| --- | --- | --- |
| `ramp-x` | `127.5 + 110 u / (w / 2 + 10)` | the place in the scene that each pixel shows; blur does not change a ramp |
| `ramp-y` | `127.5 + 110 v / (h / 2 + 10)` | the same, up and down |
| `edge-x`, `edge-y` | black before a slanted line that starts at the rim, white after it | the blur at each depth |
| `waves` | three sines, one per channel | nothing that a model was fitted to: the test of a model |
| six hexadecimal digits | that colour everywhere | the colour of the glass, its rim and its shadow |

## Limits

- `scene` and `scene-again`, and `regular-light-0` and its repetition, have to be equal byte for byte, and so have the two equal `waves` pages. Otherwise the frames are no reference.
- The simulator draws the effect with the GPU of the Mac. It has not been compared with a device.
- Only glass at rest is captured so far. Press, motion and merging shapes are missing.
