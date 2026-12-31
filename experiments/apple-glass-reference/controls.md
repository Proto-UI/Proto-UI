# Apple's controls, measured

The Liquid Glass family of Proto UI follows these numbers. They come from Apple's own controls in the iOS 26.2 simulator, light and dark, at 3 pixels per point. In [The parts as apps use them](#the-parts-as-apps-use-them), they also come from macOS 26.7 on a hosted machine at 1 pixel per point (good to 1 pt), light and dark, beside iOS 26.2 simulator measurements at 3 pixels per point, light and dark. The checkbox is the macOS control in the older measurements above that section. One point is one CSS pixel. Nothing here was compared with a real device.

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
| Popover | opened from a toolbar button: 300 wide, radius 34, no arrow, a card with radius 26 lies 16 from the edge; with an arrow the radius is 27, and the arrow is 25.7 wide between its straight sides and 12.5 high, with a tip of radius 3 and a foot of 6 to 9, 1 from the button; both of its sides have as much light at the edge as a straight edge; its shadow is wider and darker than that of a menu |
| Card on hover | no control of its own at Apple; Proto UI gives it the form and the glass of a popover without an arrow, and with a mouse that of the popover on macOS |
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

## The parts as apps use them

Captures `styles`, runs 51716890056 and 51721189441: stock parts of SwiftUI, UIKit and AppKit without any styling, light and dark. iOS 26.2 is the simulator at 3 pixels per point. macOS 26.7 is a hosted machine at 1 pixel per point, so its sizes are good to 1 pt. Sizes are in pt. Text is 17 on iOS and 13 on macOS where nothing else is said.

### Forms and fields

| Part | iOS | macOS |
| --- | --- | --- |
| Grouped form | card 16 from the sides, radius 26, rows 52, text 16 inside | card 20 from the sides, radius 12, rows 37, text 10 inside |
| Colours | page `#f2f2f7`, card white; dark black and `#1c1c1e` | page white, card `#f7f7f7`; dark `#1e1e1e` and `#252525` |
| Divider | 1 high, 16 from both sides, `#e8e8e8`, dark `#38383b` | 1 high, 10 from both sides, `#ebebeb`, dark `#2f2f2f` |
| Header and footer | outside the card; header semibold grey, footer 13 grey | outside the card; header bold black, footer small grey |
| Field in a row | no box, no border; the placeholder is the label | no box, no border; label at the start, value at the end |
| Field alone | on the glass of an alert: capsule 48 high, `#767680` at 12 %, text 15 inside | 24 high with a hairline of `#f3f3f3` on white, dark `#282828` on `#1e1e1e` |
| Placeholder | `#3c3c43` at 30 % | grey |
| Focus | only the blue caret | a row shows only the caret; a field alone gets a blue ring about 4 wide |
| Invalid | the field does not change; the footer turns `#ff383c` | the system has no such state |
| Disabled | buttons, switch and slider fade; text fields and stepper do not | the text fades, the hairline stays |
| Search | glass capsule 48 high, a round glass X of 48 beside it, 12 apart; suggestions are blue rows of 52 | in a toolbar a glass capsule 36 high and 240 wide; in a window like a field, but a capsule |
| One-time code | one normal field, no separate boxes | not captured |

### Choices

| Part | iOS | macOS |
| --- | --- | --- |
| One setting | switch in a row | switch 36 × 16 in a grouped form, otherwise a checkbox |
| Checkbox, radio | do not exist | 16 wide, no border, `#e6e6e6` when off, blue with a white mark when on |
| Several of a list | blue tick at the end of the row; in edit mode a round mark of 22 in front and a grey row | rows with a blue fill |
| One of a list | value with a small double arrow at the end of the row, blue or grey; or rows with a blue tick; the chosen row of the menu has a tick in front | the same with the arrow in a grey circle; alone a grey button 24 high |
| Segmented control | see the table above | 24 high, radius 6, selected part blue |
| Disclosure | a row of 52 with a small arrow at the end, right when closed, down when open; the content follows as rows, 20 further in | a small arrow in front of the label, no box |
| Date | two grey capsules 36 high for day and time, blue text while open; or a wheel in a card, the chosen line on a grey band about 30 high | a field with a stepper; a small calendar with a grey square for the chosen day |
| Calendar | in a card, or on glass below the capsule: days 20 in circles of 44, chosen day blue and semibold on `#0088ff` at 12 %; weekdays 13 semibold grey capitals; month 17 semibold at the start, two arrows at the end; no lines between days | 139 × 148 with small text and a hairline around it |

### Buttons

| Part | iOS | macOS |
| --- | --- | --- |
| Heights | 28, 34, 50, all capsules | 13, 20, 24 as rounded rectangles, 28 and 36 as capsules; radius 6 at 24 |
| Quiet | fill `#e9e9eb`, dark `#262629`, blue label | fill `#ececec`, black label |
| Main | fill `#0088ff`, dark `#0091ff`, white label | fill `#007aff`, white label |
| Delete | the quiet fill with a red label | the quiet fill with a black label; only in alerts pale red, see below |

A Toggle in the form of a button (iOS set `styles`, page `toggles`) has the sizes of a button and no check. Only its fill says that it is on:

| Style | Off | On | Disabled off, on |
| --- | --- | --- | --- |
| Plain | no fill, blue label | `#d1eaff`, dark `#001a2e`, blue label | not captured |
| Quiet | `#e9e9eb`, dark `#262629`, blue label | `#d1eaff`, dark `#001a2e`, blue label | both `#e9e9eb`, gray label |
| Glass | clear glass, black label | `#0088ff` glass, white label | clear glass and `#ececed`, gray label |
| In a toolbar | black symbol on the shared glass | blue circle of 36 in it, white symbol, black in the dark | not captured |
| macOS | `#ececec`, black label | `#007aff`, white label | not captured |

### Layers above the page

| Part | iOS | macOS |
| --- | --- | --- |
| Alert | 320 wide, radius 34, no icon | 260 wide, radius about 26, no icon |
| Its text | left, 30 inside: title 17 semibold, text 15 at 60 %, first line 22 below the edge | left, 22 inside: title 13 bold, text 13 in the same black |
| Its buttons | 48 high, 16 from the edges, 8 apart; three are stacked, Cancel last | 28 high, 16 from the edges, 8 apart; three are stacked, 6 apart, Cancel last |
| Their colours | all `#767680` at 12 %, the main one too; Delete has red text | main blue, Cancel grey, Delete `#f5c3c4` with `#ff383c`, dark `#4f2020` with `#f01e14` |
| Dialog with actions | a popover at its source, 240 wide, buttons 208 × 48, title centred; no Cancel, the page is not darkened | looks like an alert with a centred title; has Cancel |
| Sheet | half height: glass, 8 from the edges; full height: solid page colour, 47 from the top. X and blue tick, both round and 44 wide, title between them | solid, radius about 24, title above, bar below with Cancel and the blue button at the end, 24 high |
| Popover with a form | card inside, 16 from the edge; from a toolbar button without an arrow | an arrow 25 wide and 11 high with sides of 45° and a tip of radius 4, 2 from the button; corners of 20; fields without a card, 16 inside |
| Menu | see [Menu rows](#menu-rows) | rows 24, 5 above and below, one column of icons, tick in front of the icon, blue under the pointer |
| Tooltip | does not exist | 18 high, square corners, small text, no glass |

### Lists and progress

| Part | iOS | macOS |
| --- | --- | --- |
| Plain list | rows 52, no card, divider from the text to the edge | rows 24, divider in the whole width |
| Table | does not exist | header 28 with small text, rows 24, every second row grey with radius 5 to 6, chosen row blue |
| Sidebar | not captured | glass panel 8 from the window edge, rows 32, chosen row grey |
| Progress bar | 4 high, no border | 6 or 8 high, no border |
| Empty page | large grey icon, bold title, grey text, blue text button, all centred | not captured |

On macOS the alert, popover, menu, sidebar and toolbar are glass. The sheet and the tooltip are not.

## Menu rows

Positions from Apple's own layout, `stills-menu-*` captures, iOS 26.2. The menu is 250 wide. The numbers count from its left edge.

| Part | Position |
| --- | --- |
| Rows | 42 high; the first starts 10 below the top edge, the last ends 10 above the bottom edge |
| Label | 28; 40 in every row of a menu that has a tick; 32 further when its section has icons |
| Tick | own column in front of the label: box 13.3 wide and 12.3 high at 13.3 |
| Icon | about 17 wide, its middle 24 in front of the label |
| Submenu arrow | 9.3 × 12.7, ends 26.3 before the right edge |
| Section header | 13 medium, 2 below the top padding or the line, 28.5 high; `#3c3c43` at 60 %, in dark `#ebebf5` at 60 % |
| Line between sections | from 24 to 226, 1 high, with 10 above and below; black at 8 %, white at 8 % in dark |

A chosen row has only the tick: no fill and no colour. A red row is red in label and icon, also without a fill.

Colours without loss, read from the darkest or brightest pixels of the text:

| Text     | Light, page picture | Light, plain page | Dark, page picture | Dark, plain page |
| -------- | ------------------- | ----------------- | ------------------ | ---------------- |
| Normal   | `#0a0a0a`           | `#0a0a0a`         | `#f6f6f7`          | `#f6f6f6`        |
| Disabled | `#6d7072`           | `#717171`         | `#a3a9af`          | `#9f9f9f`        |
| Red      | `#f3323b`           | `#fd3539`         | `#ff5963`          | `#ff4a4d`        |

The system mixes text with what is behind the glass, so one fixed colour cannot match all four pictures. Proto UI uses `#f8343a` and `#ff525a` for red and its secondary label colour for disabled rows.

Beside Apple's picture, Proto UI's menu has the same place and size, 250 × 293. The ink of the labels "One" and "Two" is within 0.3 pt, the top of "Three" 0.7 pt lower, the tick within 1 pt. One row with a place for a tick moves the labels of its whole menu. The row with the tick keeps the same inset as the others; `inset` adds the 32 for a section with icons.

### On macOS

macOS 26.7.3, `popup` set, pages `pointed` and `sections`, one point is one pixel. The hosted Mac starts with "reduce transparency" on, which draws menus as flat grey. `styles-mac.sh` turns it off first and prints the state. Colours of macOS glass from captures before that change show the flat form.

| Part | Apple | Proto UI before | Proto UI now |
| --- | --- | --- | --- |
| Row, padding, line | 24, 5, zone 11 with a line of 1 | the same | the same |
| Label from the panel's edge | 16.5 without a tick in the menu, 23 with one | 23 in both | 16, 23 |
| Radius of panel and row | 13 and 8, concentric | 13 and 8 | 13 and 8 |
| Shortcut | 13, as the label, on the right | 15 in two demos | 13 |
| Ink of labels | black at 85 %, white at 85 % | 100 % | 85 % |
| Ink of shortcut, header, disabled row | black at 26 %, white at 25 % | `#626267`, `#aeaeb2` | 26 % |
| Line | black at 10 %, white at 14 % | 8 % | 12 % |
| Row under the pointer, light | `#2088f5` to `#48a1ff`, mixed with the glass | `#0064e1` | `#3494fa` |
| Row under the pointer, dark | `#1355b8` to `#1f67d3` | `#0052d2` | `#195ec5` |
| Everything in that row | white, also the tick and the shortcut | shortcut stays grey | white |

White on that blue reaches 3:1 and the faint inks 2:1. They stand only where the page can tell that nobody asked for more contrast. All others keep the strong blue and the secondary label colour.

#### Pop-up button on macOS

A pop-up button 192 wide with six rows in two sections, the first row chosen, page `sections-busy`. Places are x, y from the window, sizes in points.

| Part | Apple | Proto UI before | Proto UI now |
| --- | --- | --- | --- |
| Button | 416, 317, 192 × 24 | 28 high | 416, 317, 192 × 24 |
| Menu | 404, 288, 192 × 213 | below the button, 4 away | 405, 288, 192 × 213 |
| Rows, from the top | 317, 341, 365, 424, 448, 472 | below the button | the same |
| Label of the chosen row, x | 427 | 23 from the edge of the panel | 428, as the button's own label |
| Button while the menu is open | its end sticks out by 12 on the right | visible | not drawn |

The menu lies on the button with the chosen row where the button has its label. Its width is that of the button or of its longest row, not of the button plus the indent. Proto UI takes the button away, because its glass does not draw over text that lies just below it.

#### Glass of menus and popovers on macOS

macOS draws these panels with another glass than iOS: the backdrop is blurred twice as much, nothing bends at the edge, and the edge is one even line instead of a light from the top left. The material asks for it as `variant: 'frosted'`; the menus, Select and Popover use it in their pointer form. Measured on macOS 26.7.3 over the coloured wallpaper (`pointed`, `sections`) and over lines, text and colour fields (run 52685532699, pages `pointed-busy`, `short-busy`, `sections-busy`, `popover-busy`), one point is one pixel. Levels of 255:

| Region | Apple | Proto UI before | Proto UI now |
| --- | --- | --- | --- |
| Blur, sigma | 10 (8 to 12 fit almost as well) | 2.2 to 4.6 | 10 |
| Bend at the edge | none | up to 60 pt | none |
| Body, light: difference (rms) | – | 3.6 to 6.8, two-row menu 12 | 1.4 to 3.4 |
| Body, dark: difference (rms) | – | 2.6 to 5.7, two-row menu 31 | 1.3 to 4.5 |
| Line inside the edge, light | 17 brighter than the glass, all round | bright only at two corners, 5 to 9 off | 2 to 4 off |
| Line inside the edge, dark | 60 to 70 brighter, all round | 14 to 46 off | 3 to 9 off |
| Line outside the edge | black, 14 % light and 84 % dark | none | the same |
| Shadow | 6 down, sigma 11, black 22 % light and 28 % dark | 8 down, sigma 12, 12 % and 16 % | as Apple |

The two-row menu is only 58 high. Before, it was small glass and took one tone from the mean of its backdrop. Apple's keeps the look of the large panels, so frosted glass has no small form and never turns.

Known differences: beside the inner line of a popover a second pixel is 5 levels brighter. The outer line of a light popover is black at 28 %, which Proto UI draws like the one of a menu. The row under the pointer has one even colour in a menu, but it differs between menus with the mean of the backdrop, by up to 20 levels in red. Proto UI takes the middle.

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

On the website the panels (menu, popover, dialog, sheet) are cut by the same rule. CSS has it as `corner-shape: superellipse(1.55)` in a box of 1.37 times the radius, which is within 0.5 % of the radius of this rule. Measured on the open iOS menu: at most 0.2 pt beside Apple's edge, 0.5 pt with circular corners. Chrome 139 and later draw it; other browsers, GPUI and Flutter keep circular corners. The macOS menu was captured at 1x, which is too coarse to tell the two apart; it uses the same shape.

The edge of the dark alert is hard to find on the darkened page, so that row is uncertain.

## Refraction

Our formulas, calculated on a CPU, against Apple's glass over hard black and white edges. Error in levels of 255, rms:

| Glass          | Shape     | Outer 10 pt | Rim, outer 1.5 pt |
| -------------- | --------- | ----------- | ----------------- |
| Regular, light | 240 × 120 | 0.8 to 1.1  | 5.3 to 6.0        |
| Regular, light | 120 × 56  | 0.9 to 1.4  | 7.4 to 7.5        |
| Clear, light   | 240 × 120 | 0.7 to 1.0  | 2.9 to 3.4        |
| Clear, light   | 120 × 56  | 3.2 to 5.4  | 5.8 to 7.0        |

The constants were fitted on these scenes. For all shapes the fit used the ramps, edges and plain colours, and these pictures: `waves` page 2 of clear, regular light and regular dark, the small shapes of `waves` pages 1 and 3 of regular light, and the capsule of the first dark frame. The table shows that the formulas describe Apple's glass, not that they hold for every background. No dark frames over hard edges exist yet.

## Two pieces of glass that merge

Pieces of glass in one `GlassEffectContainer` flow into each other when they come close. The outline follows a smooth union of their two distance fields, without a number of our own. `a` and `b` are the distances to the two outlines in pt, negative inside, and `na`, `nb` their directions (gradients of length 1):

```text
k = spacing * (1 - dot(na, nb)) / 2
h = max(k - abs(a - b), 0)
distance = min(a, b) - h * h / (4 * k)      // min(a, b) where k is 0
```

`spacing` is the value of the container. The direction term is 1 where two outlines face each other, and gets smaller where they turn away. Without it the neck becomes too thick.

| Shapes, spacing | Neck, largest error | The same without the direction term | Outline, typical / largest error |
| --- | --- | --- | --- |
| Two circles of 56, 20 | 0.4 pt | 4.1 pt | 0.18 / 1.0 pt |
| Two circles of 56, 40 | 0.4 pt | 10.6 pt | 0.17 / 1.6 pt |
| Two capsules of 140 × 44, 20 | 0.4 pt | 4.5 pt | 0.16 / 0.9 pt |
| Two capsules of 140 × 44, 40 | 0.4 pt | 11.1 pt | 0.15 / 1.4 pt |

- **When the neck appears**: at a gap of half the spacing, 10 pt for 20 and 20 pt for 40, for circles and capsules alike. The outlines bulge towards each other already before that, from a gap equal to the spacing.
- **Width of the neck, circles, spacing 40**: 40.8 pt at a gap of 0, 30.4 at 10, 20.0 at 16, 14.2 at 18.
- **Closing and opening**: the same. In a film at 6 pt/s the neck appears and breaks at the same gap, and its error stays within 0.6 pt. Faster movements are not measured.
- **How it was fitted**: with a free size and a free power of the direction term, the circles give 1.005 · spacing and 0.95. The rule rounds both to 1. The capsules were not used for the fit.
- **Largest errors of the outline**: at the pointed tips, where the outline is nearly vertical.
- **Light and refraction**: the rim, the shadow and the bent picture follow the merged outline. This is seen in the film and not measured.
- **Dark**: not checked.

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

In a segmented control the glass passes over the labels. The selected label is medium (UIKit states 0.23), the others are regular (0), all at 13 pt. Letters are bent and split into colours only in the outermost part of the glass. They keep their size, unlike those of a tab bar. When the glass is half over the T of "Two" (part 20 of the matrix, 0.49 s after the touch, lens in the middle at 132 pt), the T is a short dark dash that rises to the right, and "wo" outside is not bent. The label under the lens turns medium during the drag; ours does so at the lift.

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

Two soft shadows change with the white, on the same springs. Both are the same in light and dark:

| Shadow | Colour | Down | Blur, as in CSS | Off by |
| --- | --- | --- | --- | --- |
| White knob, 37 × 24 | black, 13 % | 0.75 pt | 10.5 pt | 0.5 levels |
| Held knob, 58 × 37 | grey 106 of 255, 21 % | 7 pt | 11.6 pt | 0.3 to 0.5 levels on plain backdrops |

The grey darkens a white page and lightens a black one.

The glass itself is `lens` in the [optical model](../../internal/models/liquid-glass/README.md), fitted with [`knob.py`](fit/knob.py) to a knob of 58 × 37 over smooth, coloured and cut backdrops. Difference in levels of 255: 0.2 to 1.0 inside, 0.6 to 3.2 in the band near the edge, 11 to 25 in the outermost line, and 6 to 8 inside over hard black and white edges. Known differences:

- The system knows the track of the control as a layer of its own. Its blue lightens the dark side of the rim by about 30, 75 and 110 levels in red, green and blue over white, and still by 0, 37 and 74 over black. It also colours the shadow by up to 10 levels. Ours sees only the finished backdrop, so that side stays neutral.
- While the white comes back after a release, the system also blurs what lies under it.

The knob of a **switch** has the same glass, but shows everything behind it smaller about its own middle, the track as well as the page. Full, at 1.58 times its size, that is 0.77 in height and 0.88 in width. While it grows or shrinks, the share of the height is in proportion to the growth: 0.40 at 0.53 of the growth, 0.46 at 0.57, 0.64 at 0.83, 0.87 at 1.10. The width loses about half as much. The slider shows its backdrop at full size. At rest the knob of the switch has no shadow. Over the grid of the set `refraction`, the mean difference is 5.9 levels for a switch that is on and 10 to 11 for one that is off; without this rule it was 11.5 and 24.

### Lens of a held segment

The held segment and the held tab are a thinner glass than the knobs. The numbers come from the slow film of the tab bar (set `tabs`, 465 light and 525 dark frames) and the held stills of the segment over `refraction.png`. [`segment.py`](fit/segment.py) still fits the older form with three rays, so it does not give the last two columns. The program for them is not in the repository yet.

|  | Knob of slider and switch | Held segment, 44 pt | Held tab, 72.5 pt |
| --- | --- | --- | --- |
| Band that bends | 0.195 of the shorter side | 5.6 pt | 6.1 pt |
| Shift at the edge | 0.486 of the shorter side | 8.3 pt | 21 pt |
| Colour inside | lifted by 0.098, gain 0.87 | lifted by 0.005, gain 0.961 | the same |
| Light lost inside the edge | 11 % | 7.6 % | none |
| Rim line | one light and one dark side | as clear glass | as clear glass |
| What it shows | slider full size, switch 0.88 wide and 0.77 high | 0.965 wide and 0.81 high | 0.96 wide and 0.888 high |

**The tone inside is one rule for both sizes.** It was read at the edge of the held tab, over photographs (part 21 of the matrix). The light around the finger is brightest at the finger and falls off over the bar, so the bar beside the lens cannot simply stand for the bar under it. In every scene, that light was fitted as a smooth function of the distance to the finger, together with the step from outside to deep inside the lens. The error is that of the step, in levels of 255:

|  | Scenes | Lift 0.04, gain 0.935 (before) | Lift 0.005, gain 0.961 | No tone at all |
| --- | --- | --- | --- | --- |
| Open, typical (rms) | 28 | 10.1 | 8.4 | 10.2 |
| Open, median | 28 | 6.6 | 2.8 | 4.7 |
| Blind, typical (rms) | 16 | 5.6 | 4.0 | 5.4 |
| Blind, median | 16 | 4.2 | 2.8 | 4.2 |

The blind frames were scored once, after the rule was fixed. The gain is almost all in dark, where the lens was too bright: 6.9 before and 4.3 now, against 3.9 and 3.6 in light. The mean error of single pixels does not change (2.82 before and now), because the texture of the photographs is most of it. A free fit of the open frames gives gain 0.954 and lift 0.003.

**The colours are seven rays**, k = −3 to 3, not three. Ray k reads at `x + k·f·sx·y` and `y + k·f·sy·x` from the middle of the lens. For the tab sx is 0.059 and sy 0.014, for the segment 0.041 and 0.

The factor f is 1 up to half of 13.9 pt (segment: 7.7 pt) from the edge and falls to 0 at its end.

Red takes 0.04, 0.04, 0.03, 0.35, 0.13, 0.20 and 0.22 of the rays, blue the same in reverse, green 0.02, 0.06, 0.15, 0.54, 0.15, 0.06 and 0.02. The light and the dark film, fitted apart, agree. With three rays several depths fitted equally well.

Over a white page the upper edge goes from the page's 253 through 248, 239 and 231 to 228, in levels of 255 and steps of a third of a point. The formula of the knob gave 173, 6, 92 and 177 there. Inside, the page shows as a strip above and below the track.

**The rim line** is lit on both sides, brightest top left and bottom right, and gone at the other two corners. At 1630 ms the rule of clear glass gives it without a new number. In dark, over the inside of the lens, the round ends are 36 to 100 levels brighter in Apple's film and 35 to 86 in ours, in light 9 to 37 and 4 to 29. Ours was lit from bottom right only. Read from the tab; the segment uses the same rule.

Still different: faint curved lines inside the two round ends.

After the finger lifts, the slider knob does not stop at once:

| Speed at the lift | Way after the lift | End against the finger |
| ----------------- | ------------------ | ---------------------- |
| At rest           | 15–25 pt           | 0 ± 2 pt               |
| 260–330 pt/s      | 22–34 pt           | −6.5 to 0 pt           |
| 650–970 pt/s      | 51–73 pt           | +24 to +30 pt          |
| 1000–1500 pt/s    | 121–184 pt         | +77 to +88 pt          |

During a drag the knob stays 20–25 pt behind the finger, and it catches up after the lift. A formula is still open: one spring for all releases misses by up to 56 pt.

### Lens of a tab bar

A touched tab bar lifts its selected part to clear glass, and this lens moves to the tab. The numbers come from the layers of a bar with three tabs, 86 pt apart, in the iOS 26.2 simulator: 16 taps and 10 drags. The fits use 3 taps and 5 drags, the others check them.

| Change | Response | Damping | Start after touch or lift | Largest error, fit / others |
| --- | --- | --- | --- | --- |
| Tap: lens slides to the tab | 0.37 s | 0.90 | 40–150 ms | 2.6 / 5.7 pt |
| Release at rest: lens slides to the nearest tab | 0.41 s | 0.88 | 20–135 ms | 0.5 / 1.9 pt |
| Touch: grey fill fades out | 0.28 s | 0.96 | 30–80 ms | 0.06 / 0.06 |
| Release: grey fill fades in | 0.26 s | 0.98 | 40–80 ms | 0.06 / 0.06 |
| Touch: icons and labels under the glass grow | 0.24 s | 1.0 | 30–85 ms | 0.003 / 0.012 |
| Release: they shrink | 0.26 s | 0.97 | 40–85 ms | 0.008 / 0.003 |

- **Size**: 94 × 54 at rest, 116 × 73.5 when held, without the stretch. It grows with 0.29 / 0.85 and shrinks with 0.33 / 0.81. These are the middles of a fit for each of the 10 drags, 0.25–0.33 and 0.31–0.37. Their largest error is 1.1 pt.
- **Content**: icons and labels grow by 1.16 in all three tabs, and only the lens shows the grown ones.
- **Tap**: a tap is enough to lift the lens. It is largest after 0.2–0.25 s and has lost half of the growth after 0.33 s, also on the tab that is already selected.
- **Place under a resting finger**: the lens is exactly under the finger, counted in the bar. The held bar is 5.5 % wider and moved by its pull, so on the screen the lens is up to 6 pt further out than the finger.
- **Place during a drag**: the lens repeats the way of the finger 0.054 s later, through one low pass of 0.049 s. So it is about 0.1 s behind at a steady speed. Largest error: 4.8 pt in the fit, 3.6 pt in the others. The spring of a tap, 0.37 / 0.90, led by the finger says the same without a new number: 1.5 pt of typical error over the slow and middle drags.
- **Release in motion**: the spring takes over the place and the speed of the lens. Largest error 2.5 pt, but 6.6 pt after the quickest drag, 172 pt in 0.2 s.
- **Which tab**: the one nearest to the lens. Released at 0.4 and 1.45 of the way it went back, at 0.6 and 1.55 it went on. The speed did not carry it further: a quick drag of 0.3 s that ended in the middle between tab 2 and 3 went back to tab 2, because the lens was still behind the finger.
- **Stretch in a drag**: the rule of the dragged knob above also holds here, with the same numbers. In the 10 drags σ reaches 0.196. The typical error is 0.01–0.02, the largest 0.058, and 0.109 after the quickest drag.
- **The area does not stay the same here**: when the lens is long and flat, it loses area, up to 12 %. At 1.14 of the width it has 0.77 of the height, where the rule expects 0.88. When it is short and tall, the area stays within 3 %.
- **Stretch on a tap**: no formula. The width goes from 0.85 to 1.21 and the height from 0.71 to 1.11, and two taps in the same direction begin with opposite signs. The simulator lost up to 0.2 s of frames at the start of a tap.

**Ours.** Place, size and the growth of the labels follow the table. One spring leads the lens to a tab and behind the finger, and another takes its place and speed over at the lift.

**Over `refraction.png`** (set `tabs`, light and dark, run 52692843168), at the same time steps as ours:

- Apple's lens is clear. In the middle the bar keeps its brightness, within 3 levels.
- Where the lens passes over the edge of the bar, a band of about 7 pt shows the sharp page with strong colour fringes. It is what lies beyond the edge of the bar in a picture that is 0.888 as high.
- That picture begins at full size and shrinks as the lens grows, so the band opens from nothing.
- The held bar is lit by the finger, and the lens shows the lit bar.
- Inside the lens and without the labels, our film differs from Apple's by 17.6 levels in light and 17.8 in dark, as the mean of 17 time steps. Before the rays it was 29.0 and 33.1. Most of the rest lies in the outer 8 pt and in time steps without a frame of Apple's.
- The mark at rest changes the bar by about 23 levels in light and 31 in dark, also where the bar is dark. A flat fill cannot do that. Ours is 9 % black and 18 % white, within 8 levels.
- The lens grows out of the translucent mark and turns back into it. It does not turn transparent on the way: the bent band gets narrower at full strength and is gone about 80 ms after the grey begins to come back, while the grey is at half. So ours takes the bend, the rays, the tone and the rim times the share that the grey leaves open, and draws the grey over them.
- At equal widths of the lens this lowers the mean difference around it from 18.8 to 17.3 levels, over 18 frames of the slow film, light and dark, up and down, and in no frame is it higher. A picture that is at its smallest from three quarters of the growth on is part of that: 17.7 without it. The rest is mostly text of the page, which lies a little differently. A bend with the square of the share was no better (17.6).
- The light segment does the same under its opaque white (part 20 of the matrix, one lift): the bend and the rim go while the white is hardly there, then the white closes over an almost unbent picture.
- The blue of the selected tab is (0, 110, 229) in light and (67, 210, 252) in dark. Over a plain page it was #007ef5 and #1bacff, so it depends on what lies behind.
- **Labels under the lens**: blue inside its outline, black or white outside. At its round ends they come from further in, over the outer 12.9 pt and by up to 15.7 pt: `15.7 · (1 − (1 − t^1.62)^(1/1.62))`, with `t` from 0 to 1 at the edge. This is fitted to the icons and letters at both ends of the frames at 900 and 1830 ms, light and dark; the squared error of the coverage is 0.049 without a bend, 0.041 with that of the page, 0.021 with our earlier 13 pt and 0.017 now.
- The ends of the lens keep this shape while it grows. Ours drew the bend for the resting mark and stretched it with the lens, which took the arc off the star. At equal places of the lens the mean error at the ends is now 12.9 to 13.7 levels; it was 13.1 to 14.8.
- Their colours part as those of the page do, sideways in proportion to the height above the middle. Ours draws three rays, one for the middle and one for the three on each side, and gives each colour its share of all three. One ray for each colour, as before, made a rainbow of a thin stroke at the end, where Apple's is almost black. In light and dark at 900, 1633 and 1833 ms the mean error at the ends of the lens fell from 12.2 to 11.4 levels, most in dark (15.5 to 13.5 and 13.7 to 11.3), and rose nowhere.
- They are blurred by 0.5 pt in ours. That is by eye: less gives stepped edges, and the 0.8 pt of an earlier fit hid the colours. In the letter T at 1830 ms the spread of the colour is 14 to 20 levels in Apple's film, 6 to 18 in ours and was 3 to 13. The mean error fell from 17 and 18 to 15 and 17 at the right end, but rose from 22 and 20 to 26 and 23 at the left, where the bent T has another shape.
- The labels end with the bar: its own edge mirrors none of them.
- Ours draws a label that the lens touches 1.16 times as large and shrinks its part outside again, so the letters inside stay sharp.
- The light on a held bar lifts black icons from 18 to 30 levels in Apple's film and from 0 to 27 in ours.
- On one time axis with Apple, our lens is off by this much during the drag, typical and largest: tab 1 to 3 slowly 0.9 and 2.6 pt, tab 1 to 1.4 0.4 and 1.5, tab 3 to 1.6 1.9 and 4.2, tab 3 to 1 in 0.4 s 3.4 and 13.5, tab 1 to 3 in 0.2 s 5.3 and 13.8. The large ones last a few frames.
- The simulator answers a touch and a lift about 60 to 80 ms late, and ours does not copy that. Shifted by 60 ms, the place after a lift is within 1.1 pt of Apple's in the slow drags, and the width within 2.3.
- Behind a finger our lens stretches with the speed of its own spring, by the numbers of the knob and with the same area. Over six of the drags the mean error of the width in the drag fell from 0.7–4.2 pt to 0.3–1.4 pt, and that of the height from 0.6–4.4 pt to 0.5–2.4 pt.
- Still different: after a quick drag that ends between two tabs, ours takes the tab nearest to the hand, Apple's the one nearest to the lens.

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
- In the light look the label drops to 75 % opacity under a full spot, at once, and returns after the release. With 17 % white in it, it fits black and white labels within about 7 levels. In the dark look the label does not change.
- Both follow the strength of the spot. A black label over white (set `magnet`, run 52746851778) rises to 97 on a button of 82 pt and to 36 on one of 240 pt. With the finger 100 pt away it falls to about 50 and 19. A row of a menu of 250 pt goes from 8 to 37, then to about 22.

`packages/core/src/touch.ts` holds all of these numbers and marks each as measured, fitted or guessed.

A tinted button has a lit rim 1 pt wide. It follows the rim rule of clear glass, applied to the fill. With `c` as a channel of the fill, in levels of 255:

|       | Rim colour                 | Error, rms / max |
| ----- | -------------------------- | ---------------- |
| Light | `225 + 1.53 c - 1.38 luma` | 1.2 / 2.9        |
| Dark  | `38 + 3.0 c - 1.65 luma`   | 0.8 / 2.6        |

The result stops at 255 but may fall below 0. The strength is that of every other rim. Measured in lossless frames for blue, red and green. The rule needs no backdrop, so it also fits a flat button.

Outside a regular or tinted button there is no light, only the shadow. Over black the pixels outside are black in all eight directions. The held knob is different: a [grey shadow](#knob-from-white-to-glass-and-back) lies below it.

### Panels: open and close

Measured on the iOS 26.2 simulator with the set `panels`, light and dark. A simulator may differ from a device. Every spring here is written as in SwiftUI (response, damping).

#### Popover from a toolbar button

**The button itself turns into the panel.** Its glass leaves the bar, grows, moves and becomes the panel. While the popover is open, there is no button in the bar. The page is not darkened. Light and dark move the same way.

The button is 44 × 44 with its middle at 352, 69. The panel is 300 × 190 with its middle at 230, 152.

Opening, from the start of the spring:

| ms  | Middle   | Size      | Radius | Label of the button | Content |
| --- | -------- | --------- | ------ | ------------------- | ------- |
| 0   | 352, 69  | 44 × 44   | 22     | 1                   | 0       |
| 33  | 349, 80  | 62 × 62   | 31     | 0.84                | 0.03    |
| 67  | 339, 101 | 86 × 84   | 42     | 0.54                | 0.28    |
| 100 | 312, 121 | 130 × 108 | 54     | 0.3                 | 0.57    |
| 133 | 283, 136 | 186 × 135 | 58     | 0.13                | 0.78    |
| 167 | 259, 145 | 236 × 159 | 47     | 0.04                | 0.91    |
| 200 | 244, 150 | 270 × 175 | 40     | 0                   | 0.98    |
| 250 | 232, 153 | 296 × 187 | 35     | 0                   | 1       |
| 300 | 229, 153 | 303 × 191 | 33     | 0                   | 1       |
| 500 | 230, 152 | 300 × 190 | 34     | 0                   | 1       |

Closing, by a tap outside and by a command alike:

| ms  | Middle   | Size      |
| --- | -------- | --------- |
| 0   | 230, 152 | 300 × 190 |
| 33  | 250, 148 | 258 × 166 |
| 67  | 286, 126 | 182 × 123 |
| 100 | 316, 103 | 120 × 87  |
| 133 | 336, 86  | 78 × 63   |
| 167 | 347, 75  | 54 × 50   |
| 200 | 352, 70  | 44 × 44   |
| 250 | 354, 68  | 40 × 42   |
| 400 | 352, 69  | 44 × 44   |

Both tables are computed from these rules, which were fitted to the layers:

- **Closing** is one spring, 0.3 / 0.8, for place and size. The vertical place follows 17 ms late. Largest error over 7 gestures: 5.5 pt of the width, 3.9 of the height, 3.2 across, 9 down. In an eighth gesture the simulator dropped frames, and it is not counted.
- **Opening** starts as a small drop and has two targets. For the first 33 to 50 ms it moves toward a drop of 81 × 81 at 335, 135, then toward the panel.
- The size on the screen is a scale times a box. The scale goes from 0.23 to 1 with 0.3 / 0.8. The box goes from 190 × 190 to 81 × 81 and then to 300 × 190. After the change of the target the spring is 0.34 / 0.8, and it starts with 1.15 times its speed.
- Largest error of this over 8 openings: 3.6 pt across, 2.6 down, 10 of the width, 9.4 of the height; root mean square 0.9 to 2 pt. The first logged frame is left out, because its time is uncertain.
- **One spring for each value is worse**: across 0.355 / 0.80, down 0.32 / 0.81, width 0.39 / 0.77, height 0.41 / 0.79. It misses by up to 16 pt of the place, 19 of the width and 29 of the height.
- **Radius while opening**: the smaller of half the height and `34 + 54 · (1 − f)`, where `f` is the share of the width that is done. It comes from the film: 9 frames, largest error 4 pt. While closing, the corners become round as half the height within 50 ms; no better fit yet, error up to 10 pt.

What happens inside:

- **Label of the button**: it grows with the glass, gets blurred and fades out with 0.3 / 0.8 from the first frame (largest error 0.05).
- **Content of the panel**: it is laid out in its final size, scaled to the width of the glass, and fades in with 0.3 / 0.8, 20 ms later (largest error 0.15; while closing 0.07).
- **A third, blurred copy** lies between both. It is strongest after about 70 ms, at 0.35 while opening and 0.45 while closing, and gone after 250 ms. We could not read its blur radius.
- **Glass**: the strength of the bend stays the same (34.7 and 34.5 in Apple's own unit). In the film the glass looks denser while it moves: the page shows through only from about 130 ms on.

The lift of the finger and the first frame of the motion are 100 to 180 ms apart in the simulator. That is not a value to copy.

#### Popover with an arrow, alert and sheet

These three use springs of the system, and their constants can be read from the layers. In a recording ten times slower, the formulas miss the real layers by at most 1.2 pt and 0.005 of the opacity. Light and dark are the same, a tap outside and a command are the same.

| Panel | Change | Spring | What moves |
| --- | --- | --- | --- |
| Popover with an arrow | open | 0.345 / 0.80 | scale 0.01 to 1 around the tip of the arrow, height of the box 100 to 203, opacity 0 to 1 |
| Popover with an arrow | close | 0.373 / 0.85 | the same way back |
| Alert | open | 0.275 / 1.00 | scale 1.2 to 1 around its middle, opacity 0 to 1 |
| Alert | close | 0.275 / 1.00 | only the opacity, 1 to 0; the size stays |
| Sheet, medium | both | 0.344 / 1.00 | the middle moves down by 450 pt, out of the screen and back; no fade, no change of size |

- **Popover with an arrow**: the button stays where it is and does not turn into the panel. The height of 203 has the arrow in it. Only the height of the box changes, the width stays 300, so the arrow keeps its shape. Without the arrow the box grows from 87.5 to 190.5; Proto UI hides 54 % of the height at first, for a panel of any height.
- **Sheet**: Apple stores the spring as mass 3, stiffness 1000, damping 500 for 0.5 s. On the screen it moves like 0.344 / 1. The sheet comes from 8 pt further left. The radius of its upper corners goes from 33.3 to 41.5 with the same spring.
- **Darkened page**: alert and sheet lay black over the page, 20 % in light and 48 % in dark, with the spring of the panel. No popover darkens the page.
- **Content and glass**: the content moves and fades with its panel. It has no blur or delay of its own.

#### Menu from a button

The button turns into the menu, but not as one shape that grows. Two pieces of glass move at the same time and melt into each other: the button shrinks to a drop, and the menu grows out of a drop at the same place. Closing runs the other way.

Measured frame: button 81.7 × 50.3 with its middle at y 428.5, menu 250 × 146 with its middle at y 380.7. The middle in x stays at 195. The page is not darkened.

| Piece | Change | Spring | Scale | Own box, before the scale | Middle in y |
| --- | --- | --- | --- | --- | --- |
| Menu | open | 0.354 / 0.76 | 0.10 to 1 | 250 wide, height 250 to 146 | 428 to 380.7 |
| Button | open | 0.354 / 0.76 | 1 to 0.25 | 50.3 high, width 81.7 to 50.3 (own spring) | 428.5 to 416.2 |
| Menu | close | 0.490 / 0.80 | 1 to 0.10 | 250 wide, height 146 to 250 | 380.7 to 428 |
| Button | close | 0.490 / 0.80 | 0.25 to 1 | 50.3 high, width 50.3 to 81.7 | 416.2 to 428.5 |

- **Drops**: the menu starts as a square of 25 pt, the button ends as a square of 12.6 pt.
- **Width of the button on opening**: its own spring, 0.214 / 1.00, error up to 1.3 pt.
- **Fade of the menu**: the opacity of its rows is the progress of the spring, from 0 to 1. On closing it runs back.
- **Fade of the button**: its label fades 1.5 times as fast as the spring and is done at two thirds of the way, error 0.025.
- **Errors with these fixed springs**: 8 openings and 8 closings, light and dark. The scale misses by 0.017 at most, which is 4.3 pt of the width of the menu. In 11 of the 16 runs of the menu it misses by less than 0.008, which is 2 pt. Only the start time is free in each run.

While the menu opens and closes, the pieces also swing upwards or downwards. This swing comes on top of "Middle in y". It is not a spring that I could fit: a formula from the speed of the main spring misses by up to 9 pt. So here are the values, in pt, minus is upwards. The brackets hold the range of 8 runs.

| ms after the start | Menu opens           | Menu closes          | Button on closing |
| ------------------ | -------------------- | -------------------- | ----------------- |
| 17                 | not seen             | -9.4 (-11.3, -7.5)   | 0.2 (0.2, 0.3)    |
| 33                 | not seen             | -18.4 (-20.0, -17.2) | 0.6 (0.5, 0.7)    |
| 50                 | -10.0 (-10.4, -9.4)  | -26.7 (-27.6, -20.3) | 1.3 (1.2, 1.5)    |
| 83                 | -21.4 (-21.9, -18.3) | -30.0 (-31.0, -21.8) | 3.7 (2.9, 4.0)    |
| 117                | -24.7 (-29.6, -20.2) | -23.3 (-24.7, -16.3) | 6.3 (4.0, 7.5)    |
| 150                | -20.4 (-26.7, -16.1) | -15.4 (-16.6, -10.2) | 7.6 (4.3, 9.9)    |
| 200                | -10.0 (-18.2, -7.5)  | -6.6 (-7.2, -4.3)    | 7.0 (3.6, 10.0)   |
| 267                | -1.1 (-4.2, -0.5)    | -1.7 (-2.1, -1.1)    | 4.2 (2.0, 6.3)    |
| 350                | 1.1 (0.9, 1.2)       | -0.3 (-0.3, -0.2)    | 1.4 (0.6, 2.4)    |

- **Button on opening**: it has no swing.

Later the same change was filmed at a tenth of its speed, with a second pair of sizes: a picker button of 96.6 × 34.3 and a menu of 250 × 314 that lies over it (`motion-popup-slow`, 4 openings and 2 closings). There the pictures show every step, and these values fit:

| Part | Open | Close |
| --- | --- | --- |
| Size of the menu | spring 0.34 / 0.75 | spring 0.49 / 0.80 |
| Middle of the menu | spring of its own, 0.27 / 0.54 | the size plus a push away from the button, up to 24 pt after 33 ms |
| Size of the rows | ahead of the menu: 0.93 of their size at 100 ms, 1.09 at 167 ms | not measured |
| Corner radius of the menu | a circle until about 120 ms, 34 pt from about 255 ms | not measured |
| Blur that melts the outlines | sigma 16 pt at 33 ms, 20 pt from 100 to 200 ms, 11 pt at 300 ms, 4 pt at 400 ms | 16 pt at 33 ms, 20 pt at 67 ms, 13 pt at 150 ms, 3 pt at 300 ms |
| Band at the edge that bends the rows | 20 pt at 0 ms, 47 pt at 100 ms, 33 pt at 167 ms, 25 pt at 200 ms, 9 pt at 300 ms | under 3 pt |
| Blur of the rows, on the screen | sigma 2.6 pt at 100 ms, 1.1 pt at 167 ms, 0.6 pt at 200 ms, not seen from 250 ms | not measured |
| Strength of the ink of the rows | 0.5 at 100 ms, 0.8 at 133 and 167 ms, 0.9 from 200 ms | not measured |

- **Fill of the drop**: the glass is not clear from its first frame. Until 33 ms the drop has one even colour, in light near white, (240, 236, 240) over the lines and (248, 236, 253) over the wallpaper, in dark (62, 53, 59) and (41, 29, 50). That is about the mean of what the glass shows later at this place, 0.55 of the way to white in light and 0.15 to black in dark. Over a black field the light glass has 224 at 50 ms, 213 at 67, 207 at 100 and 200 at rest, so the fill has 0.5, 0.3 and 0.15 of its strength left. Proto UI had 204 at 50 ms without it and has 221 now.
- **Outline**: the edge is the zero line of the distances to both pieces together, blurred with that sigma. This model follows the edge in the film by 0.2 to 0.6 pt, and by up to 2 pt before 70 ms.
- **Place**: the lower edge of the menu ends at the lower edge of the button. The button was just below the middle of the screen; that the menu takes the side with more room is a guess from that.
- **Ours**: the size is off by up to 3 pt, the place by up to 5 pt while it opens and 9 pt while it closes (`packages/modules/feedback/test/anchor-morph.test.ts`).
- **Bent rows**: near the edge a place shows the rows from further in, by `reach * (1 - sqrt(1 - near²))`, where `near` goes from 0 at the inner side of the band to 1 at the edge. Letters are pulled to the edge and appear a second time there, turned over. They have no colour fringes. The width of the band is Apple's own number from the layers. The reach is not: 28 pt was chosen from 20, 28, 36 and 60 by the look of the film, less when the band is narrower than that.
- **First moments**: Apple's first picture is already on the way, and the label stays in the drop, blurred, for about 40 ms. Ours does both.
- **Open differences**: At 33 ms our drop is wider at its foot. At 67 ms our rows are paler.

#### With "reduce motion"

| Panel | Open | Close |
| --- | --- | --- |
| Popover from a toolbar button | appears at once, no fade | fades in place, about 0.2 / 1.00 (error 0.03, once 0.09) |
| Popover with an arrow | only the fade, same spring | only the fade, same spring |
| Alert | only the fade, same spring | the same as without the setting |
| Sheet | the same as without it | the same as without it |
| Menu from a button | the same as without it | the same as without it |

So the sheet still slides, and the menu still grows out of the button. In 16 runs of the menu the scale misses by 0.039 once and by at most 0.025 otherwise. The setting "prefer cross-fade transitions" was not switched on.

### A sheet under a finger, and two sheets

Capture set `sheets`, iPhone 16e with iOS 26.2, `motion-sheets.log`: the layer of the sheet in every frame and each event of the finger. In a screen of 390 x 844 the upper edge lies at 393.6 for the medium height and at 47 for the large one.

| Drag                       | Finger | The sheet at release | Goes to |
| -------------------------- | ------ | -------------------- | ------- |
| Up, slow, finger rests     | -60    | 347                  | medium  |
| Up, slow, finger rests     | -120   | 279                  | medium  |
| Up, slow, finger rests     | -260   | 137                  | large   |
| Down, slow, finger rests   | +180   | 546                  | medium  |
| Down from large, slow      | +260   | 305                  | medium  |
| Up, 513 pt/s at release    | -90    | 317                  | medium  |
| Up, 80 in 133 ms           | -80    |                      | medium  |
| Up, 80 in 100 ms           | -80    |                      | large   |
| Up, 80 in 67 ms            | -80    |                      | large   |
| Down, 385 pt/s at release  | +90    | 455                  | medium  |
| Down, 2180 pt/s at release | +423   | 613                  | closed  |

- The finger moves 12 to 36 before the sheet starts, that way is not made up for. Then the sheet follows 1 : 1. Below medium it moves down as a whole, between medium and large only its upper edge moves.
- The rest place nearest to the sheet wins. A speed of 513 pt/s did not carry it over the middle, so the speed counts for less than 0.19 s of way. A pull of 80 in 100 ms (800 pt/s) did, from about 350 to beyond 220, which needs more than 0.13 to 0.16 s, depending on the unmeasured place at release. Proto UI uses 0.16 s. The free scroll of iOS would be 0.5 s.
- It goes to its place with a spring of 0.344 / 1.00 and keeps the speed of the finger.
- Three flicks closed it. After the release it goes on with a spring of 0.34 to 0.36 / 0.80 to 461 below medium, 11 below the edge of the screen, and passes that by 6, which nobody sees. Fit within 0.6 pt.
- The width grows evenly with the height, from 374 at medium to 390 at large, and the room of 8 to the edges closes with it.
- Its glass goes about half way between the two: solid at 186 on the way up, glass until 234; on the way down solid at 216, and at 229 the fill starts to fade over the glass, with a spring of 0.344 / 1.00. Solid it is 241, 240, 245 in light and 27, 26, 29 in dark.
- A second sheet of medium height on a medium one: the first stays where it is, both are the same box. A large one over a medium one: the same.
- A large sheet over a large one: the first gets 32 narrower (0.918) and keeps its upper edge at 47; the second one stops at 57.5. Both use the same spring. While the second one is pulled down by 81, the first goes from 0.918 to 0.924.
- The page behind the sheets keeps its size and place in every case. Only the dimming changes.

### Notification banner

Capture set `sheets`, iPhone 16e with iOS 26.2: `motion-banners.mp4` (60 frames per second) and `motion-banners.log`. The system draws the banner in another process, so there are no layer values; the numbers below are the edges of the banner in the film, at 3 px per pt. Times count from the first frame in which the way of the spring starts.

| Part | Apple | Toast before | Toast now |
| --- | --- | --- | --- |
| Place at rest | 8 from both sides, 40 from the top, 374 wide | 368 wide | 368 wide |
| Height with one and two lines of text | 65.7 and 78.3 | 82 and 102 | 60 and 78 without an icon |
| Insets | 14 to the icon, 12 to the text above and below | 16 and 14 | 14 and 12 |
| Icon | 38 x 38, centred on the card, 12 before the text | 16, at the first line | 16, centred, 12 before the text |
| Title | 15/18 semibold | 14/20 semibold | 15/18 semibold |
| Text | 15/18, full label colour, no gap to the title | 14/20, secondary colour | 15/18, full label colour |
| Stem of the title and of the text | 1.67 and 1.29 |  | 1.90 and 1.31 with Inter; the system font on a device of Apple |
| Length of "the banner to be shown" | 162 |  | 166.7 with Inter |
| Enters | from beyond the edge, narrow, full height, blurred | 92 % of its size, fades in | from 173 above its place, 0.38 of its width, 5 higher than at rest, blurred |
| Spring | 10.7 past its place and 14 past its width once, 0.6 and 0.7 past on the way back: response 0.60, damping 0.68 | CSS curve of 380 ms | 0.60 / 0.68 |
| Width | the same spring, about 80 ms later: 0.74 of 374 at 228 ms, 0.85 at 278, 0.93 at 325, 0.97 at 351, 1.01 at 403, 1.02 at 621 | with the size | 0.73, 0.84, 0.93, 0.97, 1.00, 1.02 at the same times |
| Height | 5 more than at rest on its way in; from 0.3 s after the start it gives that back on the same spring | with the size | the same |
| Blur | standard deviation about 0.08 of the way that is left: 3.8 at 46, 2.0 at 27, 0.5 at 12 | none | 13 at the start of the way, with the spring of the place |
| Leaves | up, with its width, height and sharpness: after 46 ms 0.93 of its width and 0.85 of its height, after 96 ms 0.79 of its width with a blur of 5.2 to 5.8; it is out of sight after about 125 ms | up with its width | 0.41 / 1.00 over 126, to 0.50 of its width and 0.02 of its height, blur 12; for a next one it stays in the pile, which covers it |
| Pull of 30 away from its edge in 1 s | moves 10 | follows 1 : 1 | gives in less and less |

The place, width and height of the banner were fitted together to three entrances in the dark (messages 3 and 7 and one more). An earlier fit to 17 later frames of one entrance had the way at 126 and the start at 0.46 of the width; it misses the first frames, in which the banner is faster. With a way of 173 the error over all edges is 1.0 instead of 1.9 px. The wait of the width is the likely reading, not a proven one: a slower spring without a wait fits the later frames nearly as well. An earlier table gave 187 of 374 for the first frame. That was the length of the dark part of a blurred text; the outline of the card is 277.

Beside the film with the same picture behind it, on one clock and over three entrances, the centre of Toast is off by 0.3 to 0.5 px on average (before 1.2 to 1.4), its lower edge by 0.6 to 1.0 (2.2 to 3.3), its height by 0.6 to 0.7 (1.8 to 2.3) and its width by 2.0 to 2.8 (4.2 to 6.4). Over two exits the lower edge is off by 2.3 to 2.8 (2.8 to 3.4) and the width by 1.6 to 2.4 (3.6 to 7.0). The way out has only seven frames in a film, so its values are less sure.

The blur costs nothing that can be measured: with two cards in the pile, a frame of the first 250 ms runs 3.5 ms of script with and without it, and the gaps between frames are the same (medians 138 to 176 ms with blur, 139 to 163 ms without, software WebGL).

The film shows no pile: the notifications on the lock screen were taken away before the test came there. The step of 12, the 6 % per card and the springs of the pile (0.42 / 0.86) are ours.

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
| Selected fill, light / dark | 235 / 53 | 229 / 59, a middle between this and the picture with hard edges |
| Selected ink, light / dark | #007ef5 / #1bacff | #007ef5 / #38c4ff, as `primary-bar`; see [the picture with hard edges](#lens-of-a-tab-bar) |
| Other ink, light / dark | 25 / 243 | 0 / 243 |

The two captures give different widths and the reason is unknown.

An open menu keeps its size while a row is held. The menu of the recording is 250 x 146. All its labels go paler and the held row turns grey. The table compares it with ours:

| Open menu, held | Apple | Ours |
| --- | --- | --- |
| Light, diameter / strength | 160 / 0.50 | 160 / 0.30, from the table for long shapes |
| Pull, 80 pt to the right | 2.66 at its middle, top edge stays | none: the host places the menu with the same CSS property |
| Labels | all paler, the red one too | all but red and grey ones |

A sheet of 374 x 442 grows by 0.87 % while a finger is on it or on its grabber, 3.2 wide and 3.8 high. It overshoots by 5 % of that and settles within 0.25 s. After the release it is back at its rest size in 0.17 s and does not pass it. Its text keeps its opacity. Ours takes the growth on both the sheet and its grabber (`DrawerHandle`). It has no light, because Apple's changes grey glass by only about 4 of 255, while our light for other parts brightens the whole shape and fades the text. The sideways pull, 0.33 for 80, is left out too.

An alert of 320.5 x 152.6 (`motion-magnet-Alert.log` and `motion-magnet-Alert.mp4`, 6 drags of 100 pt starting on the Continue button) behaves as one rigid body: the buttons inside never stretch or shift relative to the panel (`|Continue.w - Cancel.w| = 0.000 pt`), while the whole glass panel swells by 1.50 % (fitted press spring 0.30 s / 0.62, release 0.34 s / 0.65, rms 0.0003), shifts lightly towards a dragged finger (+0.51 pt horizontally, -0.17 pt vertically -> `pull: 0.45`), and glows under the fingertip (160 pt spot diffusing on drag). In light mode, pressing a flat alert button brightens it towards white from 208 to 229 over 238 glass (`rgb(0 0 0 / 0.12)` -> `rgb(0 0 0 / 0.04)`), matching dark mode where pressing also brightens towards white. Ours matches this on `AlertDialogContent` and `DialogContent` via `asHeldDialog` / `asHeldDialogPart` and light `fill-pressed`.

**Not built: hold to open.** Apple's menu button opens its menu after 0.5 s of holding. The finger can then slide to a row and let go to choose it. Ours opens when the finger lets go of the button, and a row needs a press of its own.

Controls may also move towards a mouse that only hovers, on macOS and on iPadOS. That is an assumption. The two platforms are recorded separately, and nothing is built before the recordings show it.

### A menu that changes side

This is our own rule. We have no example from Apple: the page behind an open menu does not scroll in the recordings. When an open menu no longer fits on its side of the trigger, it moves to the other side with a spring (response 0.35, damping 1). It follows the trigger while it moves. It opens in place without a slide, and it returns only when the first side has 16 px to spare. The numbers are chosen, not measured. The rule lives in the shared positioning, so every popup has it.

### Every control has these states

Compare all of them, light and dark: at rest, under the pointer, held, dragged, just released, selected, focused by the keyboard, disabled. The held and dragged states need the complex background too.

### Seen, but not fitted

The recording has only about ten different frames per second during these movements.

- **Slider, after a quick release**: the way is in the table above, the formula is open.
- **Tab bar**: the stretch of the lens on a tap. Place, size and fade are fitted, see "Lens of a tab bar".

## Still missing

- A formula for the vertical swing of the menu, and its outline while it melts out of the button.
- How the popover, the menu and the alert move on macOS. Nothing is recorded yet.
- A menu over a complex background, and a menu row under a finger.
