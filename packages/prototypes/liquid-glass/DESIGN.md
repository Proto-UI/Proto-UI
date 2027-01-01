# How Liquid Glass parts look, and why

This family follows Apple in shape, spacing and colour, not only in glass. Read this page before you draw a new part or change one.

- Sizes and colours come from Apple's own controls: iOS 26.2 simulator and macOS 26, measured. The iOS numbers are in [controls.md](../../../experiments/apple-glass-reference/controls.md). Do not guess a number.
- "Rule" below is our decision. "Apple" is what the captures or Apple's guidelines show.

## The ideas

| Idea | What it means here |
| --- | --- |
| Content first | Glass is a layer that floats over content: buttons, bars, menus, panels. Content itself (text, forms, tables, lists) has none. See Apple's [Materials](https://developer.apple.com/design/human-interface-guidelines/materials). |
| No boxes | A control shows its place by fill, spacing and grouping, not by an outline. A visible border on a control is the first sign that it is not Apple's. |
| Rows in a card | A form is a card with rows. The label is on the left, the value on the right, a thin line between rows. A field has no box of its own. |
| One main action | One blue fill in a view. Everything else is quiet grey or plain text. |
| Red is text | A destructive action has red text on the quiet fill, not a red button. |
| Corners share a centre | An inner corner is the outer radius minus the distance between the two. Capsules inside panels do this by themselves. A card of form rows keeps its own 26, also inside a popover of 34. |
| Never glass on glass | Commands inside a glass panel are flat. Only the lens of a held control may lie over one other glass, while it is held. |
| Text starts left | Titles and messages of alerts are aligned to the start, not centred. |

## Touch and pointer

Apple uses one language of shapes on both systems and changes the density.

| Part | iOS | macOS |
| --- | --- | --- |
| Text | 17 | 13 |
| Form row | 52 high, text 16 from the card edge | 37 high, text 10 from the card edge |
| Alert | 320 wide, buttons 48 high, all grey (main action too) | 260 wide, buttons 28 high, main action blue |
| Delete in an alert | red text on grey | red text on pale red |
| Menu row | 42 high, no highlight before a press | 24 high, the row under the pointer is blue and everything in it white |
| Field on its own | only in alerts: grey capsule, 48 high, no border | 24 high, nearly invisible hairline, blue ring on focus |
| Search | capsule | capsule |
| Checkbox and radio | do not exist: a switch or a tick at the end of a row | 16, grey fill, no border |
| Tooltip | does not exist | 18 high, small text, no glass |

### Aligned to the eye

**Rule**: align what is seen, not the boxes around it.

- **A mark beside text**: its middle is at the middle of a capital letter of the first line. In five rows of macOS 26.7 the two differ by at most 0.7. Ours differ by at most 0.5.
- **Text of several lines**: the mark stays with the first line.
- **Gap**: macOS leaves 5.5 between a box of 16 and text of 13. We use 6 with text of 14 and 8 with text of 17.
- **A mark in a box**: the middle of its ink is within half a point of the middle of the box.

### Two profiles

**Rule**: the family has an iOS and a macOS profile. Both are the same parts with the same behaviour; only the drawing differs. A part without a macOS form uses its iOS form on both, except checkbox, radio and tooltip, which follow macOS because iOS has none. So far Button, Alert Dialog, Select and all menus have both forms.

- **What selects it**: the system fact `preference.controlProfile`. The main input is a finger (`coarse`): iOS. A pointer (`fine`): macOS. Unknown: iOS.
- **Override**: a page forces one with `data-control-profile` on its root element, as it can force light or dark.
- **In code**: `pointerForm` in `control-profile.ts` adds what differs from the touch form.
- **More than size**: a popover on iOS is a panel with a card of rows. On macOS it is a compact form with an arrow and small fields. Such parts have two drawings, not one drawing with a scale.
- **Why not two libraries**: behaviour, names and accessibility would exist twice and drift apart.
- **Numbers**: a macOS form lands only with numbers measured on macOS. No capture, no macOS form.

## How parts move

These are Apple's springs, written as response / damping and measured on the iOS 26.2 simulator. Our parts do not use all of them yet. The full rules and their errors are in [controls.md](../../../experiments/apple-glass-reference/controls.md).

| Part | Opens or starts | Closes or ends |
| --- | --- | --- |
| Popover from a toolbar button | the button becomes the panel, 0.34 / 0.80 | 0.30 / 0.80 |
| Menu from a button | the button melts into the menu, 0.35 / 0.76 | 0.49 / 0.80 |
| Popover with an arrow | grows out of the tip and fades, 0.345 / 0.80 | 0.37 / 0.85 |
| Alert | shrinks from 1.2 and fades, 0.275 / 1 | only fades, 0.275 / 1 |
| Sheet | slides up, 0.34 / 1 | slides down, 0.34 / 1 |
| Selected part of a tab bar | becomes a clear lens, 0.29 / 0.85 | slides to the tab, 0.41 / 0.88 |

- **Rule**: a panel comes from what opened it. It does not appear beside it.
- **Rule**: a dragged knob or lens stretches with its acceleration, not with its speed.
- **Rule**: two pieces of glass merge by one shared outline, never by one lying over the other.
- **Rule**: with "reduce motion" a panel only fades or appears at once. Apple's popovers and alert drop the growth too, but its menu still melts and its sheet still slides.
- **macOS**: no motion is measured yet, so none of these numbers is a macOS number.

## What Apple says

The last column is the goal. Not every part was checked against it.

| Topic | Statement | Rule for this family |
| --- | --- | --- |
| [Materials](https://developer.apple.com/design/human-interface-guidelines/materials) | No Liquid Glass in the content layer, except controls while they are touched; use it sparingly | glass only on parts that float |
| [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) | One or two prominent buttons per view; a destructive action is never the primary one | one blue fill, red is text |
| [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) | Controls: iOS 44, at least 28; macOS 28, at least 20 | the area that reacts is 44 for a finger, also when the drawing is smaller |
| [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts) | Up to three buttons; Cancel at the start of a row or at the bottom of a stack | the same |
| [Toggles](https://developer.apple.com/design/human-interface-guidelines/toggles) | On iOS a switch only in a row of a list; elsewhere a button that stays on | the same for demos and forms |
| [Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers) | One at a time, none out of another, none for a warning | the same for demos |
| [Motion](https://developer.apple.com/design/human-interface-guidelines/motion) | People can cancel it and need not wait for it | a new command starts from the current place and speed |

## Where we differ on purpose

- Delete in a macOS alert keeps the grey fill. Apple's red on pale red has a contrast below 3:1.
- Text has a contrast of at least 4.5:1. Apple's placeholder and secondary text are paler.
- Keyboard focus always shows a ring. Apple shows only the caret in a form.
- With "more contrast" or forced colours, flat shapes get an outline and the main action a stronger blue.
- The red of a flat delete button is darker than Apple's in light mode, for the same contrast.

## State of each part

"Yes" means that it follows Apple's form. It does not say that every pixel is equal.

| Part | Follows | What is missing |
| --- | --- | --- |
| Button, Switch, Slider, menus, Select | yes | details in controls.md |
| Alert Dialog, Dialog, Popover | yes | whole-panel +1.50 % swell, pull (0.45) and press light on Alert/Dialog + light white-brightening flat buttons; the popover arrow is part of the glass outline, and the box grows from 46 % of its height |
| Drawer (sheet) | partly | sheets on top of each other, round close and confirm buttons, rows in one card; 8 from the screen edges below full height, solid at full height, leaves from the hand on 0.344 / 0.80; sheet + grabber handle swell +0.87 % while held |
| Input, Textarea, Number Field, Input OTP | yes | focus shows a ring, Apple only the caret; a plain Input has no row form, use Field; the editing surface is ordinary nonmaterial paint |
| Field, Fieldset, Form | yes | switches, choices and codes as rows |
| Autocomplete, Combobox, Command, filter of Data Table | no | become a search capsule; Trigger and Content own the glass while inline editors, Command content and filtered table stay ordinary nonmaterial paint |
| Accordion, Collapsible | yes | the time the arrow takes to turn (0.2 s) is not measured |
| Tree | yes | iOS: a card of rows with the arrow at the end; macOS: 24 high rows on the page with the arrow before the name; the turning time of the arrow is not measured |
| Checkbox and Radio Group | the macOS form: 16, grey fill, no border, no glass | on iOS rows with a tick at the end |
| Calendar, Date Picker | partly | outline of the arrows and of the panel; Calendar is ordinary nonmaterial content and only a Date Picker popup owns glass |
| Toggle | yes | a Button that stays on: only its fill changes, no check |
| Toolbar | yes | borderless 44px touch / 36px pointer bar, 36px / 28px concentric inner buttons, red-text destructive |
| Toggle Group | yes | sliding glass lens while held or moving; flat blue on macOS |
| Tabs | yes | borderless glass track, flat selected segment (grey on iOS, blue on macOS or prominent), 62px tab bar |
| Tooltip | yes | macOS form: 18 high, square corners, 11/14 small text, opaque (no glass) |
| Toast | partly | borderless glass banner (26px iOS / 18px macOS fine) on all visible front and behind stacked cards, 12px notification deck stack, borderless translucent inner capsules, a spring for place, width, height and opacity as the iOS 26.2 banner (0.60 / 0.68, out 0.41 / 1.00), swipe with its speed, tap to spread; a macOS 26 SwiftUI `.glassEffect` probe rendered to our fine spec (not a system Notification Center banner) confirmed 368pt width, 18pt continuous corners, 14×12 padding, 13pt semibold title and 13pt body, and 12pt card gap; the springs of the system's pile are still not measured |
| Navigation Menu, Hover Card | no | not reviewed against a capture |

Parts that Apple does not have take the nearest pattern: Accordion the disclosure rows of a form, Command and Combobox the search field with its list, Input OTP a row of grey fills. Meter is a flat content-layer gauge: Track and Indicator declare no material surface.

## When you change a part

1. Look at Apple's own control first on **both iOS and macOS**. If there is no capture (including press-and-drag motion, not only taps/clicks), make one with [the capture tool](../../../experiments/apple-glass-reference/README.md).
2. Put both side by side, light and dark, testing rest, hover, press, press-and-drag deformation/follow, and release. List what differs.
3. For menus, dialogs, and commands, follow classic full Apple HIG wording and typography conventions: append an ellipsis (`…`, U+2026) when an action requires specific user input (`Open…`, `Find…`, `Print…`), is performed in a separate window or dialog (`Settings…`, `Customize Toolbar…`), or _always_ presents a dangerous confirmation alert (`Restart…`, `Log Out…`); omit it for immediate actions (`New`, `Duplicate`, `Close`) or opening an informational panel (`About`, `Get Info`).
4. Change the number here or in controls.md in the same change.
