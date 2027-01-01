# @proto.ui/prototypes-base

Headless Proto UI prototype library for reusable component interaction protocols.

## Purpose

Provides framework-independent interaction protocols (state, events, focus, accessibility, anatomy, overlays, collections, and form controls) designed to be used directly or projected by design-language libraries.

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/prototypes-base@0.4.0-alpha.0
```

## Family Imports

Prefer anatomy-family subpaths so consumers and generated facades load only the required prototypes:

```ts
import button, { asButton } from '@proto.ui/prototypes-base/button';
import { selectRoot, selectTrigger } from '@proto.ui/prototypes-base/select';
import { radioGroupRoot, radioGroupItem } from '@proto.ui/prototypes-base/radio-group';
```

Compound anatomy parts share one family subpath. Shared authoring helpers are exported via `./transition`, `./tools`, and `./behaviors`.

### Notable family notes

- **Field (`./field`)**: Exports `fieldRoot`, `fieldLabel`, `fieldControl`, `fieldDescription`, `fieldError`, `fieldValidity`, plus optional Field compositions (`fieldTextarea`, `fieldSelectTrigger`, `asFieldTextControl`, `asFieldTextarea`). `./field/control-setup` gives `setupFieldControl` to your own controls.
- **Autocomplete (`./autocomplete`)**: Exports scoped group parts (`autocompleteGroup`, `autocompleteLabel`, `autocompleteSeparator`) and completion-target controls (`autocompleteTextarea`).
- **Dropdown & Context Menu**: Support direct composition via `asDropdownContent` / `asContextMenuContent` with mounted-runtime Escape, Tab, and outside-press dismissal.
- **Select**: `select.item.selected` tracks the committed value; `select.item.active` tracks transient popup navigation; `select.content` delegates arrow/Home/End movement to `asFocusRoving`.
- **Radio Group**: Root owns selected value; Items derive checked/disabled state; `asFocusRoving` handles keyboard navigation and Space selection.

## Behavior Authoring Constraints

- Helpers in `src/behaviors/` should depend on public hook/runtime surfaces rather than internal ports.
- Behavior correctness must not depend on microtask timing or DOM event bubbling/capturing order.
- Consume normalized keyboard/event data instead of host-specific `event.target` internals.

## Related Internal Packages

- `@proto.ui/core`
- `@proto.ui/hooks`
- `@proto.ui/module-text-control`
- `@proto.ui/module-image-view`
- `@proto.ui/module-table-structure`
- `@proto.ui/module-native-link`

## License

MIT
