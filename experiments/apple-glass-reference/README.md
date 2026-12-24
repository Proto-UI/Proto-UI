# Apple Liquid Glass reference

Proto UI draws its own Liquid Glass on every target. These pictures show what it is compared with: the effect of the system, over a scene that any renderer can repeat.

`capture.sh OUTPUT_DIRECTORY` needs macOS 26 with Xcode 26. It builds `Reference.swift` for the iOS simulator and saves one PNG per frame. The workflow `apple-glass-reference.yml` runs it by hand on a hosted runner and uploads the frames.

## Scene

All lengths are points; the simulated iPhone 16e has 3 pixels per point.

- 390 × 600, from the top left corner. Squares of 20 × 20: white where row + column is even, otherwise red, yellow, green or blue by column modulo 4. A black line of 1 point starts every 40 points, on top of the squares.
- `-offset` moves the squares to the right. The lines and the glass stay.
- Glass: a capsule of 240 × 56 at (75, 120), a rectangle of 240 × 120 with radius 24 at (75, 220), a circle of 56 at (75, 390).

## Limits

- `scene` and `scene-again`, and `regular-light-0` and its repetition, have to be equal byte for byte. Otherwise the frames are no reference.
- The simulator draws the effect with the GPU of the Mac. It has not been compared with a device.
- Only glass at rest is captured so far. Press, motion and merging shapes are missing.
