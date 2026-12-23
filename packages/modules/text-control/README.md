# @proto.ui/module-text-control

Portable host-mediated single-line and multiline text-control protocol for Proto UI adapters and prototypes.

## Purpose

Owns the host boundary for plain-text editing: controlled/uncontrolled value ownership, normalized input/change/IME composition events, read-only UTF-16 selection observations (`selectionchange`), live property projection, and editing leases. Web adapters resolve single-line declarations to `HTMLInputElement` and multiline declarations to `HTMLTextAreaElement`.

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

Stable `0.2.0` publication is recorded in [V-PROTO-UI-0008](../../../spec/versions/V-PROTO-UI-0008.yaml). The example below follows the current workspace release train.

```bash
npm install @proto.ui/module-text-control@0.4.0-alpha.0
```

## Main exports

- `declareTextControl`
- `createTextControlModule`
- `createWebTextControlHost`
- `TEXT_CONTROL_HOST_CAP`
- `TEXT_CONTROL_RUN_IN_CALLBACK_CAP`
- `TextControlFacade`, `TextControlHost`, `TextControlPatch`, and normalized event types

## Selection observations

Editing events and snapshots include read-only `selection` (`{ start, end, direction }` in UTF-16 offsets, or `null` when unavailable). Controlled snapshots always reflect the canonical owner value.

## Related packages

- `@proto.ui/core`
- `@proto.ui/module-base`
- `@proto.ui/prototypes-base`
- `@proto.ui/types`

## License

MIT
