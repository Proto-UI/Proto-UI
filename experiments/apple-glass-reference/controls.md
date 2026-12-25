# Apple's controls, measured

The Liquid Glass family of Proto UI follows these numbers. They come from Apple's own controls in the iOS 26.2 simulator, light and dark, at 3 pixels per point. One point is one CSS pixel. The checkbox is the macOS control. Nothing here was compared with a real device.

Change a number only with a new capture, and write down which one.

## How to compare

- Put our control beside Apple's: same background, same size, light and dark, and held if it can be touched. List the visible differences.
- Glass needs **two** backgrounds. A smooth one shows colour, shadow and size. A complex one with thin lines, text and hard colour edges shows the refraction. A match on a smooth background says nothing about refraction.
- Motion is compared frame by frame against a recording, not by eye.
- A test page or a calculation is not the website. Say which one was compared.

## Where glass is used

| Use | Parts |
| --- | --- |
| Glass at rest | buttons, toggles, bars, menus, popovers, dialogs, sheets, toasts |
| Glass only while touched | knob of switch and slider, selected part of a segmented control |
| No glass | checkbox, radio, text fields, calendar, tables, accordion, progress, meter, tooltip |

## Sizes and colours

| Control | Measured |
| --- | --- |
| Button | 28, 34 or 50 high; side padding 10, 12 or 20; label 15, 17 or 17 regular; icon buttons are circles |
| Disabled button | label `#c4c4c4` light, `#444444` dark; prominent `#ececed` with `#b7b7b8`, dark `#2a2a2c` with `#575758` |
| Switch | track 63 × 28; knob 37 × 24, inset 2, travel 22; off `#57575d` at 35 % light, `#e5e5ef` at 31 % dark; disabled and on `#99e3ac`, dark `#18692c` |
| Slider | track 6 high, `#151515` at 11 % light, white at 10 % dark; knob white 37 × 24, soft shadow, no border |
| Segmented control | track 32, selected part 28, inset 2; track `#808088` at 13 % light, `#767683` at 24 % dark; selected white, dark `#c1c1cc` at 47 % |
| Checkbox | 14, 16 or 18; radius 4, 5 or 6; no border; off `#e6e6e6`, dark `#343434`; on `#0077f9`, dark `#077dff` |
| Menu | 250 wide, radius 32, rows 42 |
| Popover | opened from a toolbar button: 300 wide, radius 34, no arrow, a card with radius 26 lies 16 from the edge; with an arrow the radius is 27; its shadow is wider and darker than that of a menu |
| Alert | 320 wide, radius 34; title 17 semibold and text 15, both left, 30 from the edge; flat grey buttons 48 high in medium weight, 16 from the edge, 8 apart; a delete button has red text on the same grey |
| Sheet | 8 from the edges; radius 37 at the top, 40 at the bottom |
| Text field on its own, as in an alert | capsule 48 high, radius 24, text 17 and 15 from the edge, no border; fill `#767680` at 12 %, dark 24 %; no ring on focus, only the caret; disabled looks the same |
| Text field with `roundedBorder`, not used by this family; apps use rows of a grouped form instead | 34 high, radius 5, text 7 from the edge, 17 regular; border one pixel at 3x, `#cccccc`, dark `#333333`; fill white, dark black; disabled `#fafafa`, dark `#050505`, with the same text |
| Stepper | capsule 94 × 32, `#eeeeef`, dark `#121213`, on a dark form row `#2c2c2f`; divider 1 × 24 |
| Grouped form | page `#f2f2f7`, dark black; card 16 from the sides, radius 26, white, dark `#1c1c1e`; rows 52; dividers `#e8e8e8`, dark `#38383b`, 16 from both sides of the card |
| Page behind alert and sheet | 80 % of its brightness in light, 52 % in dark; the glass shows this darker page |

| Colour  | Light     | Dark      | Stronger, for more contrast |
| ------- | --------- | --------- | --------------------------- |
| Primary | `#0088ff` | `#0091ff` | `#1e6ef4`, dark `#5cb8ff`   |
| Red     | `#ff383c` | `#ff4245` | `#e9152d`, dark `#ff6165`   |
| Green   | `#34c759` | `#30d158` |                             |

The red text of a menu row is mixed with what is behind the glass; see [Menu rows](#menu-rows). The red of a filled button is `#ff383c`, measured without loss.

White on the normal primary colour has a contrast of about 3.5:1. That is Apple's choice. It does not meet WCAG AA for normal text, so a page that asks for more contrast gets the stronger colour.

## Menu rows

Positions from Apple's own layout, `stills-menu-*` captures, iOS 26.2. The menu is 250 wide. The numbers count from its left edge.

| Part | Position |
| --- | --- |
| Rows | 42 high; the first starts 10 below the top edge, the last ends 10 above the bottom edge |
| Label | 28; 40 in every row of a menu that has a tick; 32 further when its section has icons |
| Tick | own column in front of the label: box 13.3 wide and 12.3 high at 13.3 |
| Icon | about 17 wide, its middle 24 in front of the label |
| Submenu arrow | 9.3 × 12.7, ends 26.3 before the right edge |
| Line between sections | from 24 to 226, 1 high, with 10 above and below; black at 8 %, white at 8 % in dark |

A chosen row has only the tick: no fill and no colour. A red row is red in label and icon, also without a fill.

Colours without loss, read from the darkest or brightest pixels of the text:

| Text     | Light, page picture | Light, plain page | Dark, page picture | Dark, plain page |
| -------- | ------------------- | ----------------- | ------------------ | ---------------- |
| Normal   | `#0a0a0a`           | `#0a0a0a`         | `#f6f6f7`          | `#f6f6f6`        |
| Disabled | `#6d7072`           | `#717171`         | `#a3a9af`          | `#9f9f9f`        |
| Red      | `#f3323b`           | `#fd3539`         | `#ff5963`          | `#ff4a4d`        |

The system mixes text with what is behind the glass, so one fixed colour cannot match all four pictures. Proto UI uses `#f8343a` and `#ff525a` for red and its secondary label colour for disabled rows.

Beside Apple's picture, Proto UI's menu has the same place and size, 250 × 293. The ink of the labels "One" and "Two" is within 0.3 pt, the top of "Three" 0.7 pt lower, the tick within 1 pt. Not matched yet: only rows that can be chosen keep the tick column, so other rows of such a menu start 12 pt too far left.

On a phone a submenu opens over its parent, at the row that was tapped. Its first row repeats that row in semibold with the arrow turned down; a line and the items follow. The parent stays visible behind it, a little smaller and with faded text. Proto UI does not do this yet.

## Text

Apple devices use their system font. Others get Inter, fitted to the text of these controls. Method and errors: `apps/www/src/styles/assets/font/inter/README.md`.

## Corners

Apple's corners are not circles. Each side of a corner sinks below the circular corner by up to 1.62 % of the radius, as far as the side has room. One rule covers rectangles, capsules and circles. Checked on shapes that were not used for the fit (rms, in pixels at scale 3):

| Shape         | Radius | This rule | Circular corner |
| ------------- | ------ | --------- | --------------- |
| Menu          | 32     | 0.2       | 0.8             |
| Sheet, bottom | 39.75  | 0.2       | 1.0             |
| Sheet, top    | 36.75  | 0.4       | 1.1             |
| Alert, light  | 33.5   | 0.5       | 0.9             |
| Alert, dark   | 33.5   | 1.4       | 1.8             |

The edge of the dark alert is hard to find on the darkened page, so that row is uncertain.

## Refraction

Our formulas, calculated on a CPU, against Apple's glass over hard black and white edges. Error in levels of 255, rms:

| Glass          | Shape     | Outer 10 pt | Rim, outer 1.5 pt |
| -------------- | --------- | ----------- | ----------------- |
| Regular, light | 240 × 120 | 0.8 to 1.1  | 5.3 to 6.0        |
| Regular, light | 120 × 56  | 0.9 to 1.4  | 7.4 to 7.5        |
| Clear, light   | 240 × 120 | 0.7 to 1.0  | 2.9 to 3.4        |
| Clear, light   | 120 × 56  | 3.2 to 5.4  | 5.8 to 7.0        |

The constants were fitted on these scenes. The table shows that the formulas describe Apple's glass, not that they hold for every background. No dark frames over hard edges exist yet.

## Motion

### Button

Held, a button grows by about 16 pt in width, for all four measured widths, and its height grows in the same proportion. The factor is therefore `1 + 16 / width`. The label grows with it.

| Button | At rest      | Held         | Factor |
| ------ | ------------ | ------------ | ------ |
| Round  | 60.7 × 47.3  | 76.6 × 59.7  | 1.26   |
| Small  | 73.7 × 50.3  | 89.6 × 61.2  | 1.22   |
| Medium | 82.0 × 50.3  | 98.0 × 60.1  | 1.20   |
| Wide   | 240.0 × 50.3 | 255.4 × 53.5 | 1.06   |

All of these are wider than high. For a control that is higher than wide, the longer side is an assumption.

Both movements are springs, written as in SwiftUI:

| Movement | Response | Damping ratio | Wide button |
| -------- | -------- | ------------- | ----------- |
| Press    | 0.26 s   | 0.62          | 0.30, 0.64  |
| Release  | 0.42 s   | 0.36          | 0.38, 0.60  |

A press goes 1.2 to 2 pt too far. After a release the button is 4 to 5 pt narrower than at rest for a moment, 0.26 to 0.28 s after the finger has left. The wide button only goes 1.5 pt below.

The size comes from the layers of the simulator's own process, about every 16 ms, over 24 gestures. Two fits made separately agree. One press fits badly, because its frames have a gap. The simulator drops frames, so each gesture has gaps. An earlier film with about 10 different frames a second had given 0.37 s and 0.34 for the release, which these values replace.

### Dragged knob

The glass knob of a slider changes its shape with its **acceleration**, not with its speed. When it speeds up to the right, it becomes longer and flatter. When it brakes, or speeds up to the left, it becomes shorter and taller. At a steady speed it goes back to the held shape. The area stays the same within 1 %.

The width is multiplied by e^σ and the height by e^−σ:

1. Follow the middle of the knob with two equal low passes of 0.085 s, 0.028 s late. The second derivative of that is the acceleration `a`, positive to the right.
2. The target is 0.0000526 · `a` (`a` in pt/s²), limited to ±0.148.
3. σ follows the target with a spring: response 0.437 s, damping 0.42.

Measured on 40 drags on the iOS 26.2 simulator in two recordings, and fitted on 14 of them. `fit/stretch.py` repeats the check.

| Drags | Largest stretch | Largest error of σ | Largest error of the width |
| --- | --- | --- | --- |
| The 14 of the fit | 0.157 | 0.033 | 2 pt |
| 6 others of the same recording | 0.141 | 0.024 | 1.4 pt |
| 18 of the second recording | 0.144 | 0.039 | 2.3 pt |
| 2 in which the simulator dropped frames | 0.180 | 0.256 | not usable |

The typical error (root mean square) is 0.005, or 0.3 pt. The end of the blue fill stays in the middle of the knob, sharp, and only its edge bends the picture.

In a segmented control the glass passes over the labels. A label under the glass is semibold, the others stay medium. Letters are bent and split into colours only in the outermost part of the glass.

Apple states the same in words: sliders "now preserve momentum and stretch when they are moved" ([Build a UIKit app with the new design](https://developer.apple.com/videos/play/wwdc2025/284/)).

### Knob from white to glass and back

All values are springs, from the layers of the running simulator. "Start" counts from the touch or from the lift. The size is the square root of the area against the white knob.

| Change                                | Response    | Damping   | Start    | Largest error |
| ------------------------------------- | ----------- | --------- | -------- | ------------- |
| Slider and switch, grow on touch      | 0.25 s      | 0.54–0.62 | 0–35 ms  | 0.02          |
| Slider and switch, white fades out    | 0.26 s      | 0.60      | 10–20 ms | 0.08          |
| Slider and switch, shrink on release  | 0.50 s      | 0.69      | 5–35 ms  | 0.009         |
| Slider and switch, white fades in     | 0.50 s      | 0.70      | 25–55 ms | 0.04          |
| Switch, knob slides 22 pt             | 0.27–0.28 s | 1.1       | 20–40 ms | 0.2 pt        |
| Segment, held, grows                  | 0.23–0.33 s | 0.8–1.15  | 30–40 ms | 0.006         |
| Segment, white fades out              | 0.26 s      | 1.0       | 35 ms    | 0.01          |
| Segment, shrinks, white fades in      | 0.25–0.30 s | 0.86–0.98 | 25–70 ms | 0.04          |
| Segment, tapped, slides one part over | 0.41–0.44 s | 0.87–0.90 | 30 ms    | 1.5 pt        |

- The slider knob grows from 37 × 24 to 58 × 37 (factor 1.55), the switch knob by 1.58. Both overshoot. The fade has the same spring as the size, so the white is gone after 0.1 s.
- A switch that is tapped quickly first grows to glass. It shrinks only about 0.1 s after the lift, so even a tap shows the glass.
- The selected segment of 96 × 28 grows to 121 × 44 when it is held. A tap on another part turns the selected part to glass, slides it and turns it white again. The labels stay in place under it.
- In 1 of the 40 slider releases the white came back late, because the simulator dropped frames. Its error of 0.14 is not in the table.

After the finger lifts, the slider knob does not stop at once:

| Speed at the lift | Way after the lift | End against the finger |
| ----------------- | ------------------ | ---------------------- |
| At rest           | 15–25 pt           | 0 ± 2 pt               |
| 260–330 pt/s      | 22–34 pt           | −6.5 to 0 pt           |
| 650–970 pt/s      | 51–73 pt           | +24 to +30 pt          |
| 1000–1500 pt/s    | 121–184 pt         | +77 to +88 pt          |

During a drag the knob stays 20–25 pt behind the finger, and it catches up after the lift. A formula is still open: one spring for all releases misses by up to 56 pt.

### Light

Apple describes three effects of light that our model does not have yet ([Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/)):

- "In some cases, the lighting responds to device motion." The model has a fixed axis from top left to bottom right. The simulator has no motion sensor, so how Apple turns the tilt into an angle cannot be measured there. On the Web, iOS gives the tilt only after the user has allowed it, and the question must follow a tap. So the app asks, never the library.
- On touch the glass glows: "Starting right under your fingertips, the glow spreads throughout the element and onto any Liquid Glass elements nearby." First numbers follow below.
- The shadow is stronger over text and weaker over a solid light background. Not measured yet.

The glow starts where the finger is, not in the middle of the control. It follows the finger, in most gestures 32 to 56 ms behind, and stops at the edge of the control when the finger leaves it. Our recording touches the middle of a blue button. There the fill is mixed with white, 40 % at the finger and 30 % near the ends, within the first 0.1 s. After the release it becomes even and fades: 21 % after 0.11 s, 13 % after 0.24 s, 6 % after 0.5 s, gone after 0.66 s. The recording has only about 10 frames a second here, so these are first values. The blue also turns slightly to cyan, which a mix with white does not reproduce.

Later recordings give a rule for the light. It mixes the fill with white. `r` is the distance from the middle of the light and `R` half of its diameter:

```
white = even + spot * strength * exp(-(r / R)^2 / (2 * 1.1^2))
spot  = 0.37 - 0.15 * (base / 255)^2
```

`base` is one channel of the glass at rest, so each channel gets its own share. All values were measured over grey.

| Glass          | even  | Base to colour at the finger         | Error, of 255 |
| -------------- | ----- | ------------------------------------ | ------------- |
| Regular, light | 0.265 | 202 to 230                           | 0.6           |
| Regular, dark  | 0.085 | 87 to 160                            | 0.6           |
| Clear          | 0.13  | 151 to 199                           | 0.6           |
| Blue, red      | 0     | blue (0, 137, 254) to (95, 180, 253) | 1.0           |

- The errors are those of the fit for each glass.
- `even` does not depend on the width of the shape, only the spot gets weaker.
- The diameter is 1.5 times the shorter side at rest, at most 160 pt, and grows with the button.
- A tinted button also changes its fill while held, in the light look over grey from (0, 120, 232) to (0, 137, 254) and over white from (0, 135, 252) to (0, 152, 254), in the dark look from (8, 146, 251) to (0, 164, 254). A gain of 1.125 on each channel fits green and blue within 2 levels. It stays 0.67 s after the release and then goes at once. Only blue was compared.
- The rule was fitted over grey. Over white, with the brighter fill, it gives (94, 185, 255) at the finger. Apple's film shows (93, 188, 254).
- The light is part of the body: the place under the finger moves outwards as the button grows. Nine places agree within 0.5 pt.
- The strength follows the longer side: 1 up to 82 pt, 0.30 at 154 pt, 0.295 at 240 pt. Between them we interpolate, which is a guess.
- Once the finger is about 68 pt from the pressed point, the diameter goes to 4 times and the strength to half. They do not go back when the finger returns. This was measured on bars, a menu and a sheet: about 1.6 times after 0.15 s and 3.8 times after 0.45 s. A spring of 0.5 s that begins 0.08 s late gives both values. The delay rests on these two values alone.
- In the light look the label drops to 75 % opacity at once and returns after the release. With 17 % white in it, it fits black and white labels within about 7 levels. In the dark look the label does not change.

`packages/core/src/touch.ts` holds all of these numbers and marks each as measured, fitted or guessed.

A tinted button has a lit rim 1 pt wide. It follows the rim rule of clear glass, applied to the fill. With `c` as a channel of the fill, in levels of 255:

|       | Rim colour                 | Error, rms / max |
| ----- | -------------------------- | ---------------- |
| Light | `225 + 1.53 c - 1.38 luma` | 1.2 / 2.9        |
| Dark  | `38 + 3.0 c - 1.65 luma`   | 0.8 / 2.6        |

The result stops at 255 but may fall below 0. The strength is that of every other rim. Measured in lossless frames for blue, red and green. The rule needs no backdrop, so it also fits a flat button.

Outside a regular or tinted button there is no light, only the shadow. Over black the pixels outside are black in all eight directions. The held knob is different: below it lies a grey layer of about 17 % that fades out within about 14 pt.

### Optical centring

The capitals of a button label are centred in the capsule within 0.2 pt. With the shipped Inter ours are centred too, except at a height of 28 px, where they sit up to 0.4 px high. A first comparison showed 1 pt, but that picture was drawn with a substitute font. Compare the capitals, not the line box, and check which font the picture was drawn with.

### Haptics

Apple states that "components like switches, sliders, and pickers automatically play haptic feedback on supported iPhone models" ([Playing haptics](https://developer.apple.com/design/human-interface-guidelines/playing-haptics)). It names no moment and no strength, and says nothing about segmented controls, menus or the deformation of a knob. A simulator cannot vibrate, but it can log when UIKit asks for it. That log is planned.

Proto UI has no haptic feedback yet. If it gets one, these rules hold:

- Only an input of the user on this part may cause it. Mounting, a value set by the app and a finished task stay silent.
- It is never the only sign of a change, because many hosts cannot play it. Playing nothing is then a normal result.
- The author names a meaning, such as a changed selection, not a duration or a strength.
- Each library decides for itself. A shared base must not make every library vibrate.

### Pull towards the finger

While a button is held and the finger moves 100 pt away, the button follows a little. It becomes longer along the pull and thinner across it.

| Button | Pull  | Middle moves | Along the pull | Across  |
| ------ | ----- | ------------ | -------------- | ------- |
| Small  | Right | 1.9 pt       | +1.9 pt        | −1.3 pt |
| Round  | Right | 1.6 pt       | +1.6 pt        | −1.3 pt |
| Small  | Up    | 1.5 pt       | +1.5 pt        | −2.2 pt |
| Medium | Up    | 1.6 pt       | +1.6 pt        | −2.5 pt |
| Round  | Up    | 1.4 pt       | +1.4 pt        | −1.8 pt |

Both ends move: with a pull to the right the near edge goes 2.9 pt and the far edge 1.0 pt. The wide button moves by 0.8 pt to the right and 0.5 pt upwards.

The pull fits this rule, per axis. `d` is the way of the finger since the press, `side` the side at rest, `edge` the way from the pressed point to the edge of the held shape:

```
pull = side * give * (0.000094 * min(d, edge) + 0.00041 * max(d - edge, 0))
```

Six pulls by about 100 pt on the 74 and 82 pt buttons agree within 0.1 pt. That the slope changes at the edge, and not after half the side, was seen on a menu pressed 20 pt from its right edge and pulled by 80: 2.66 pt measured, 2.12 with the edge, 0.60 with half the side.

| Shape at rest    | `give`, x / y | Way back, response / damping |
| ---------------- | ------------- | ---------------------------- |
| 74 x 50, 82 x 50 | 0.98 to 1.06  | 0.42 s / 0.36                |
| Circle of 56     | 0.92 / 0.94   | 0.42 s / 0.36                |
| 240 x 50         | 0.34 / 0.33   | 0.38 s / 0.60                |
| 44 x 160         | 0.36 / 0.38   | 0.38 s / 0.60                |

66 of the 133 drags were kept out of the fit and agree with it. Between 82 and 160 pt nothing is settled. The body moves by the pull and stretches along it, and its area stays the same. The spring is response 0.42 s, damping 0.7. The body keeps its speed when the finger lets go, so after a flick the pull still grows for a moment. Size and place come back together.

Other controls differ. The knob of a slider loses about 20 pt of the way when the drag begins. Then it follows the finger along the rail and does not leave it across. This comes from two gestures. The selected part of a segmented control covers the full distance, 76 to 88 ms behind the finger. The knob of a switch stops at its end.

A bar answers as one body, whichever of its parts is held. The numbers are from the bars recording in the iOS 26.2 simulator, with a drag of 100 pt to the right. The error is ours against Apple's layer over the held phase, in Chromium:

| Bar           | At rest  | Growth, Apple / ours | Pull, Apple / ours | rms of middle / width |
| ------------- | -------- | -------------------- | ------------------ | --------------------- |
| Toolbar group | 154 x 44 | 16.1 / 15.9          | 1.00 / 0.84        | 0.10 / 0.27           |
| Tab bar       | 274 x 62 | 14.4 / 14.2          | 0.83 / 0.77        | 0.14 / 0.23           |

The toolbar and the tab bar of the demos have other sizes, 158 x 48 and 366 x 44, so they do not grow by the same height. A held icon of the group fades to 0.14 at once. The icon of a held tab does not fade: the selected part becomes clear glass, grows from 94 x 54 to 115 x 74.5 and follows the finger. Ours does not do that yet.

The tab bar at rest, from the stills in the iOS 26.2 simulator over plain white and black, against `variant="bar"` of Liquid Glass Tabs in Chromium over the same grounds:

| Tab bar at rest | Apple | Ours |
| --- | --- | --- |
| Bar, three tabs | 278 x 62 in the stills, 274 x 62 in the recording | 274 x 62 |
| Tab, distance to the next | 96.7 x 54, 86.7 in the stills; 94 x 54, 86 in the recording | 94 x 54, 86 |
| Middle of icon / label from the middle of the tab | -7 / +14 | -7 / +13 |
| Glass, light / dark | 253 / 19 | 252 / 19 |
| Selected fill, light / dark | 235 / 53 | 234 / 52 |
| Selected ink, light / dark | #007ef5 / #1bacff | the same, as `primary-bar` |
| Other ink, light / dark | 25 / 243 | 0 / 243 |

The two captures give different widths and the reason is unknown. No still of Apple's bar lies over a picture, so ours over one is not compared.

An open menu keeps its size while a row is held. The menu of the recording is 250 x 146. All its labels go paler and the held row turns grey. The table compares it with ours:

| Open menu, held | Apple | Ours |
| --- | --- | --- |
| Light, diameter / strength | 160 / 0.50 | 160 / 0.30, from the table for long shapes |
| Pull, 80 pt to the right | 2.66 at its middle, top edge stays | none: the host places the menu with the same CSS property |
| Labels | all paler, the red one too | all but red and grey ones |

A sheet of 374 x 442 grows by 0.87 % while a finger is on it, 3.2 wide and 3.8 high. It overshoots by 5 % of that and settles within 0.25 s. After the release it is back at its rest size in 0.17 s and does not pass it. Its text keeps its opacity. Ours takes the growth. It has no light, because Apple's changes grey glass by only about 4 of 255, while our light for other parts brightens the whole shape and fades the text. The sideways pull, 0.33 for 80, is left out too. Apple's sheet also grows when the finger is on its grabber. Ours grows only when the finger is on the sheet itself, not on a part inside it.

**Not built: hold to open.** Apple's menu button opens its menu after 0.5 s of holding. The finger can then slide to a row and let go to choose it. Ours opens when the finger lets go of the button, and a row needs a press of its own.

Controls may also move towards a mouse that only hovers, on macOS and on iPadOS. That is an assumption. The two platforms are recorded separately, and nothing is built before the recordings show it.

### A menu that changes side

This is our own rule. We have no example from Apple: the page behind an open menu does not scroll in the recordings. When an open menu no longer fits on its side of the trigger, it moves to the other side with a spring (response 0.35, damping 1). It follows the trigger while it moves. It opens in place without a slide, and it returns only when the first side has 16 px to spare. The numbers are chosen, not measured. The rule lives in the shared positioning, so every popup has it.

### Every control has these states

Compare all of them, light and dark: at rest, under the pointer, held, dragged, just released, selected, focused by the keyboard, disabled. The held and dragged states need the complex background too.

### Seen, but not fitted

The recording has only about ten different frames per second during these movements.

- **Slider, after a quick release**: the way is in the table above, the formula is open.
- **Tab bar**: how the lens moves on a tap and between two tabs. The set `droplets` records it.

## Still missing

- Fits for the menu, popover, alert and sheet. The gestures are recorded.
- A menu over a complex background, and a menu row under a finger.
- A focused or invalid text field, the calendar and progress.
