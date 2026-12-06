# @proto.ui/module-control-label

Portable association owner pairing independent labels with opted-in controls via `ControlLabelRef` (`instanceAssociations`).

## Overview

Consumers create a factory-branded ControlLabelRef with `createControlLabelRef()` from `@proto.ui/core` and pass it through `instanceAssociations` to both a Label and a supported control (Checkbox, Switch, Radio Group Item, Input, Textarea, Button, Toggle, Toggle Group Item).

Label naming and activation are independent (`activation: false` makes the label naming-only). Pairing requires one live participant of each kind within the same accessibility tree scope; missing or duplicate participants fail closed. A11y owns semantic identity and derived IDREF projection, while each target keeps its own value, focus, disabled, and outward event logic.

## License

MIT
