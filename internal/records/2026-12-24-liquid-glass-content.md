---
kind: design
status: active
date: 2026-12-24
---

# Content that turns with the glass

**Proposal:** a part states `content: 'follows-glass'`. On the live executor, a second filter layer above the content turns glass and content together, in the compositor and in one frame. Other executors know the average of the backdrop and set the ink directly.

## Scope and limits

- The field belongs to [the grammar note](2026-12-24-liquid-glass-grammar.md). Apple's own ink has no frames yet.
- Results marked _measured_ come from Chrome 158 with a software rasteriser and stand-in colours.

## The problem

Apple's small regular glass turns dark over a dark backdrop: at 56 pt in light, up to grey `0x30`; from `0x40` it is light. In dark it is dark up to `0xe0` and light at `0xf0`. Colour counts too: plain `0000ff` turns light glass dark. At 240 × 120 none of 28 plain colours turns it; sizes in between have no frames. The label has to turn with it, or it becomes unreadable. Executor A cannot read the backdrop, so script never learns when that happens.

## The options

| Option | Glass turns | Label turns | Proof of legibility |
| --- | --- | --- | --- |
| **Second layer above the content** | Yes, inside the graph | Yes, in the same frame | One bound for each of the two states |
| `mix-blend-mode: difference` | Yes | Per pixel, with the inverse of the glass | Fails: middle greys invert to middle greys |
| Label shape as a mask over a graph | Yes | Yes | Holds, but only for text and icons that are redrawn as a mask |
| Script estimates the backdrop from the DOM | From the estimate | From the same estimate | Holds in both states; a wrong estimate gives the wrong look |
| Hold the scheme's appearance | No | No | Holds; deviates from Apple |

## The recommended one

1. Layer 1, under the content, averages the backdrop and decides once for the whole shape. It packs the decision into the level: dark glass from 0.5 to 0.72, light glass from 0.78 to 1.
2. Style draws the content in one dark ink.
3. Layer 2, above the content, reads the packed level and unpacks both: the colour of the glass, and dark or light ink.

_Measured_ with stand-in colours on a part of 120 × 56 (`p11`):

| Backdrop                          | Glass       | Ink   | Contrast            |
| --------------------------------- | ----------- | ----- | ------------------- |
| Grey `00`, `20`, `30`             | Dark        | Light | 16.5, 14.9, 14.0    |
| Grey `40`, `80`, `c0`, `ff`       | Light       | Dark  | 7.2, 10.9, 15.5, 21 |
| Half black, half white            | Light       | Dark  | 4.6                 |
| Dark stripes                      | Dark        | Light | 15.3                |
| Backdrop taken away by the parent | Light plate | Dark  | 15.8                |

- **No state shows a dark label on dark glass.** Both come from one decision. If layer 2 fails alone, the packed level is never below 0.5, and dark ink keeps at least 5.3:1 on it.
- **The label stays real text.** Selection, focus, find in page and the accessibility tree are untouched. The layers take no pointer events.

## Open problems of this way

- **Steps:** each state has 56 of 256 levels before unpacking, so smooth backdrops may show steps. A frame check on a smooth ramp comes before the label counts as done.
- **Hysteresis:** the turn is one hard step without memory. A video near the threshold can flicker.
- **One ink:** a coloured icon or a picture would change colour. That is why the part has to say it.
- **Cost:** a second filter pass, only on parts small enough to turn.

Executor B and native executors read or compute the average and set the ink directly.

## What is measured about Apple

| Fact                                            | State                      |
| ----------------------------------------------- | -------------------------- |
| Small regular glass turns with a plain backdrop | Measured in light and dark |
| The colour of the label on each side            | Open, third capture        |
| Which area of an uneven backdrop decides        | Open, third capture        |
| The size at which the turn stops                | Open, third capture        |
| Hysteresis and duration                         | Open, third capture        |

Until the numbers are accepted, a part holds its scheme's appearance and reports `appearance-held`.

## Contract revision

`C-FEEDBACK-MATERIAL-0001-OWNERSHIP` gains:

> A slot may declare `content: follows-glass`. The foreground remains owned by style: its role supplies one ink per appearance, and the glass selects which of the two is painted, together with its own appearance and in the same frame. The slot introduces no second foreground value. Without the declaration the glass keeps the appearance of the scheme and never turns under the content.

`-GRAMMAR` names the field, `-QUALITY` the report `appearance-held`, and `-LEGIBILITY` requires the bound for each appearance.
