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
| Corners share a centre | An inner corner is the outer radius minus the distance between the two. Capsules inside panels do this by themselves. |
| Never glass on glass | Commands inside a glass panel are flat. |
| Text starts left | Titles and messages of alerts are aligned to the start, not centred. |

## Touch and pointer

Apple uses one language of shapes on both systems and changes the density.

| Part | iOS | macOS |
| --- | --- | --- |
| Text | 17 | 13 |
| Form row | 52 high, text 16 from the card edge | 37 high, text 10 from the card edge |
| Alert | 320 wide, buttons 48 high | 260 wide, buttons 28 high |
| Delete in an alert | red text on grey | red text on pale red |
| Menu row | 42 high, no highlight before a press | 24 high, the row under the pointer is blue |
| Field on its own | does not occur in apps | 24 high, nearly invisible hairline, blue ring on focus |
| Search | capsule | capsule |
| Checkbox and radio | do not exist: a switch or a tick at the end of a row | 16, grey fill, no border |
| Tooltip | does not exist | 18 high, small text, no glass |

**Rule**: all parts use the iOS form and sizes. A denser form for a fine pointer is planned, not built. Checkbox and radio follow macOS because iOS has none.

## Where we differ on purpose

- Text has a contrast of at least 4.5:1. Apple's placeholder and secondary text are paler.
- Keyboard focus always shows a ring. Apple shows only the caret in a form.
- With "more contrast" or forced colours, flat shapes get an outline and the main action a stronger blue.
- The red of a flat delete button is darker than Apple's in light mode, for the same contrast.

## State of each part

"Yes" means that it follows Apple's form. It does not say that every pixel is equal.

| Part | Follows | What is missing |
| --- | --- | --- |
| Button, Switch, Slider, menus, Select | yes | details in controls.md |
| Alert Dialog, Dialog, Popover | yes | popover arrow |
| Drawer (sheet) | partly | 8 from the screen edges, round close and confirm buttons, rows in one card |
| Input, Textarea, Number Field, Input OTP | no | still boxes with a border; they become rows, or a grey fill when alone |
| Field, Fieldset, Form | partly | the card is right, its rows are not |
| Autocomplete, Combobox, Command, filter of Data Table | no | become a search capsule |
| Accordion, Tree, Collapsible | no | nested boxes become rows with a chevron |
| Checkbox and Radio Group | partly | rows in a card |
| Calendar, Date Picker | partly | outline of the arrows and of the panel |
| Toolbar, Tabs, Toggle, Toggle Group | partly | outlines; selected part |
| Navigation Menu, Hover Card, Tooltip, Toast | no | not reviewed against a capture |

Parts that Apple does not have take the nearest pattern: Accordion the disclosure rows of a form, Command and Combobox the search field with its list, Input OTP a row of grey fills.

## When you change a part

1. Look at Apple's own control first. If there is no capture, make one with [the capture tool](../../../experiments/apple-glass-reference/README.md).
2. Put both side by side, light and dark. List what differs.
3. Change the number here or in controls.md in the same change.
