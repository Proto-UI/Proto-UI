# Host probe: Flutter

Flutter is an experimental selectable probe. It emits Dart for its implemented subset and rejects unsupported reached semantics before returning source.

## Scope & Limits

The five delivery targets remain React, GPUI, Vue 3, Vue 2 and Web Components. Flutter appears in `PROTO_TARGETS` so the CLI and application tooling can select the probe; `COMPILER_STATUS.targets.flutter` reports `probe`. This visibility is not Tier-1 acceptance. The former Qt Quick probe and `src/probes` layout are retired.

## Current implementation

| Concern | Implementation |
| --- | --- |
| Entry | `@proto.ui/compiler/targets/flutter`, `emitFlutter(ir, options)` |
| Printer | `packages/compiler/src/emit/flutter.ts` using `CodeWriter` |
| Widget model | Dart `StatefulWidget` / `State`, typed data classes and selected native widgets |
| Context, styles and native support | Reached declarations import `support/flutter/proto_support.dart`; dispatch and tasks live in `proto_async.dart` |
| Capability availability | Shared `CAPABILITY_REGISTRY`, followed by per-use checks |
| Native verification | Optional real Flutter SDK tests selected by `PUI_FLUTTER` |

The probe consumes shared commits and task suspension plans. Real SDK consumers cover atomic writes, operand timing, typed action outcomes, committed observers, per-segment task publication, current Context reads, cancellation and terminal cleanup. A proven local scalar component uses native state and callbacks without support imports.

Instance-owned tasks implement latest, parallel and serial policies. Separate retained view-scoped task epochs, global input, keyboard payloads and deadline responses diagnose. Axis, geometry, window, material, material-rule and positioning have no Flutter binding. Text controls do not yet provide portable edit feedback. Supplied capability options are checked against the registry's target slice before printing.

Native List inputs and public action arguments are snapshotted at receipt, before queued execution. Presence uses a native animation controller to withdraw old exits on reversal or invalid duration. These bounded implementations do not establish complete target conformance.

Source generation does not run `dart format` or `dart analyze`. Those belong to native validation. A skipped SDK test or a generated Dart string cannot establish real widget behavior.

## Run the probe

```sh
node --test packages/compiler/test/flutter-target.node-test.mjs packages/compiler/test/flutter-segments.node-test.mjs
PUI_FLUTTER=/path/to/flutter node --test packages/compiler/test/flutter-target.node-test.mjs packages/compiler/test/flutter-segments.node-test.mjs
node packages/compiler/src/cli-entry.mjs --status
```

Promotion requires the same checked segment semantics, real lifecycle and event behavior, reached capability implementations and independent native traces required of the existing targets. Keep placeholder callbacks and silent omissions out of the accepted subset.
