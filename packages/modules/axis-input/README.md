# @proto.ui/module-axis-input

Experimental normalized axis-input module converting bounded Move Gestures into dimensionless logical input.

## Usage

Use `asAxisInput()` on an anatomy input part: call `configure({ anatomy, inputRole, geometryRole, originRole? })` and `on((run, sample) => ...)` during setup, then `sync({ axis, direction, disabled, readOnly, reverse, contactBasis? })` in lifecycle or props callbacks.

Samples expose `phase`, normalized `position` in `[0, 1]`, signed `delta`/`totalDelta` fractions of the captured geometry span, and optional `originIndex` (when `originRole` is configured). Horizontal RTL reverses the logical direction; vertical increases downwards.

Set `contactBasis: 'cancel-on-extent-change'` to cancel an active contact (`reason: 'basis-changed'`) if the physical axis span changes mid-interaction (default: `'preserve-start'`).

## Web host support

Wired across React, Vue 3, Vue 2, and Web Component adapters via Move Gesture. Quantization, value limits, commit/rollback, and accessibility remain owned by the consuming prototype.

## License

MIT
