# Flutter host target

Flutter is the sixth official compiler target and has not yet passed acceptance. It emits Dart for its implemented subset and rejects unsupported reached semantics before returning source.

## Scope & Limits

The six official targets are React, GPUI, Vue 3, Vue 2, Web Components and Flutter. Flutter is in `PROTO_TARGETS` for CLI and application selection; `COMPILER_STATUS.targets.flutter` reports `probe`, its pre-acceptance stage label. Pre-acceptance never counts as passed acceptance. Qt Widgets C++ (`qt-cpp`) is the non-official extension probe outside `PROTO_TARGETS`. The former Qt Quick probe and `src/probes` layout are retired.

## Current implementation

| Concern | Implementation |
| --- | --- |
| Entry | `@proto.ui/compiler/targets/flutter`, `emitFlutter(ir, options)` |
| Printer | `packages/compiler/src/emit/dart-ast.ts`, `emit/dart-local.ts`, and `hosts/flutter.ts` |
| Widget model | Dart `StatefulWidget` / `State`, typed data classes and selected native widgets |
| Context, styles and native support | Reached declarations import `support/flutter/proto_support.dart`; dispatch and tasks live in `proto_async.dart` |
| Capability availability | Shared `CAPABILITY_REGISTRY`, followed by per-use checks |
| Inline SVG | `src/svg-drawing.ts` and `hosts/flutter-svg.ts` |
| Native verification | Optional real Flutter SDK tests selected by `PUI_FLUTTER` |

The Flutter target consumes shared commits and task suspension plans. Real SDK consumers cover atomic writes, operand timing, typed action outcomes, committed observers, per-segment task publication, current Context reads, cancellation and terminal cleanup. A proven local scalar component uses native state and callbacks without support imports.

### Native lifetime and input

Instance-owned and view-owned tasks implement latest, parallel and serial policies. A small render-attachment wrapper tracks the mounted view separately from its retained `State`. Same-frame moves and Offstage preserve the epoch.

- Actual view removal, including completed presence removal, ends active and queued view-owned work and runs `onUnmounted` once.
- Instance-owned work survives view detach. Reattachment opens a fresh view epoch without repeating initialization or reviving old invocations.
- Terminal disposal ends both lifetimes before cleanup can submit new work.
- Global pointer down/move/up/cancel uses the native pointer router, filters by owner `viewId`, and unbinds immediately on detach. Move includes hover.

Global keyboard routing, keyboard payloads and deadline responses still diagnose. Axis, geometry, window, material and positioning lack Flutter bindings. Text controls lack portable edit feedback; all supplied options are checked against the registry.

### Inline SVG

The shared drawing plan parses geometry, transforms and lengths and resolves paint inheritance at compile time. Flutter prints one private `CustomPainter` per SVG root, whose fields are the values that may change.

Root size, fill, stroke, stroke width and the choice of geometry may change at run time. Every other attribute must be constant.

### Native verification

List inputs and public action arguments are snapshotted before queue admission. Presence withdraws old animation exits on reversal or invalid duration. The SDK consumer exercises GlobalKey moves, Offstage, actual detach/reattach, presence removal, late completions, cleanup and outside pointer delivery.

Source generation and native validation remain separate: the real test harness runs `dart format`, `dart analyze` and widget tests. The reported executed cases identify the delivered slice.

## Run Flutter checks

```sh
node --test packages/compiler/test/flutter-target.node-test.mjs packages/compiler/test/flutter-segments.node-test.mjs
PUI_FLUTTER=/path/to/flutter node --test packages/compiler/test/flutter-target.node-test.mjs packages/compiler/test/flutter-segments.node-test.mjs
node packages/compiler/src/cli-entry.mjs --status
```

Promotion requires the same checked segment semantics, real lifecycle and event behavior, reached capability implementations and independent native traces required of the existing targets. Keep placeholder callbacks and silent omissions out of the accepted subset.
