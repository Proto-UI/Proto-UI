# Slider Values

Import `sliderValuesRoot`, `sliderValuesTrack`, `sliderValuesThumb`, `sliderValuesIndicator`, `sliderValuesLabel` and `sliderValuesValue` from `@proto.ui/prototypes-base/slider`. The `asSliderValues*` hooks compose the same parts. They belong to `SLIDER_VALUES_FAMILY` and do not mix with the parts of the scalar `sliderRoot`, which is the Slider for one number. CLI workspace generation accepts `base-slider-values`; it is not a component choice of an installed release.

## Composition and values

- `value` and `defaultValue` are lists of finite numbers: `defaultValue: [20, 80]` with two Thumbs (`index: 0` and `index: 1`). A Thumb without an index takes its place among the other Thumbs.
- The Root keeps the list in the order of its owner and does not round, clamp or space it. The Thumbs show a sorted copy.
- Each value needs exactly one Thumb. Missing, doubled or unknown indices disable indexed edits until they are repaired. `[]` has no slot, so render no Thumb. A Thumb without a slot stays where it is and is disabled.
- Without `defaultValue` the list starts as `[min]`. Later defaults are ignored.
- A present `value` controls the Root; `null` and `undefined` are no value. When the owner goes, its last values stay.
- Limits that make no sense (`min > max`, `step: 0`, …) disable the group. `ready` is then false, `diagnostic` names the reason, and both reads give `[]`. Repaired limits show the values again.

The Track is optional for keyboard use. For pointers the Thumbs go inside one Track, which owns the contact. A press on the Track seeks the nearest Thumb that can be edited, the lower one of two equals. A press on a Thumb keeps its value, and the travel moves it from there. A press on a disabled or read-only Thumb does nothing.

The Indicator spans from the first to the last value, or from `min` to the value of a one-item list. `startIndex` and `endIndex` choose another stretch. Value shows the sorted list.

Inside a Field the Root reports the list, its creation values, its policy and the focus of the group. The FieldLabel focuses the first enabled Thumb, and a step between two Thumbs is no blur. The Field hears one report per turn, after the owner had its turn, and only when the values really changed.

## Events and methods

`valueChange` and `valueCommit` carry `{ value, activeThumbIndex, reason }`, and `value` is always a list. The owner hears of a request after the Root followed it. A controlled Root does not write the values itself: an owner that keeps its `value` refuses the request. What a callback returns or throws changes no value.

- `getValue()` gives the list of the owner, `getDisplayValue()` the sorted one. `values` and `displayValues` are the same as read-only States.
- `requestValues(list)` asks for a whole list, without sorting or spacing it.
- `requestThumbValue(index, value)` moves one slot between its neighbours. `requestKeyboardValue(index, key, shift?)` does what the key does and completes at once.
- `beginInteraction(index?)` starts an interaction, `requestInteractionValue(value)` moves its slot, and `commitValue()` completes the last request once. This also holds when the owner did not answer, or when the value came back to the start.
- `cancelInteraction()` drops the completion and restores nothing. `resetValue()` asks for the creation values. It also works while the group is disabled or read-only.

A change of the limits, the policy, the number of values, the orientation, the direction, the collision mode or the mapping of the active slot ends the interaction.

## Numbers

Keys count from `min` in steps before they add one. Home and End go to the neighbour minus or plus the smallest distance, or to the end of the range. `largeStep` is absolute (10 by default), and `minStepsBetweenValues` may be a fraction. Keys never push a neighbour: a request that would break the distance is refused, and `diagnostic` says `minimum-distance`.

`thumbCollisionBehavior` applies to pointers and to `requestInteractionValue`:

- `push` moves the neighbours to keep the distance. When the Thumb comes back they stay where they were pushed.
- `none` stops at the neighbour.
- `swap` changes places with one neighbour per sample, and the others return to where the interaction began. The Track moves the focus along.

The idea of these modes comes from Base UI v1.6.0, [resolveThumbCollision](https://github.com/mui/base-ui/blob/v1.6.0/packages/react/src/slider/utils/resolveThumbCollision.ts) and [getPushedThumbValues](https://github.com/mui/base-ui/blob/v1.6.0/packages/react/src/slider/utils/getPushedThumbValues.ts). Their MIT notice is in `licenses/base-ui-MIT.txt`. Unlike them, this code uses exact comparisons without an epsilon, checks the bounds and every distance of the result, and refuses a list it cannot place. A fractional distance can give values off the step grid.
