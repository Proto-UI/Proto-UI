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
| Context and styles | Reached declarations may import `support/flutter/proto_support.dart` |
| Capability availability | Shared `CAPABILITY_REGISTRY`, followed by per-use checks |
| Native verification | Optional real Flutter SDK tests selected by `PUI_FLUTTER` |

The probe accepts readonly view construction and proven direct local writes. Tasks, staged transactions, deferred effects, observers, global event connections and input responses diagnose. Axis, geometry, window, material and material-rule have no declared Flutter implementation. A supported capability kind still requires its particular options to be implemented.

Source generation does not run `dart format` or `dart analyze`. Those belong to native validation. A skipped SDK test or a generated Dart string cannot establish real widget behavior.

## Run the probe

```sh
node --test packages/compiler/test/flutter-target.node-test.mjs
PUI_FLUTTER=/path/to/flutter node --test packages/compiler/test/flutter-target.node-test.mjs
node packages/compiler/src/cli-entry.mjs --status
```

Promotion requires the same checked segment semantics, real lifecycle and event behavior, reached capability implementations and independent native traces required of the existing targets. Keep placeholder callbacks and silent omissions out of the accepted subset.
