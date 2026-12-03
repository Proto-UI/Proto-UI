# Host probes: Flutter and Qt Quick

Two hosts outside the five targets print the ledger from the resolved segments React prints and replay the shared trace with the same observations. Flutter prints Dart; Qt Quick prints QML. No analysis changed for either. They test the claim in [the middle end](middle-end.md) that a host is a description plus a printer.

## Scope & Limits

- Probes live in `packages/compiler/src/probes`. The CLI does not select them, `PROTO_TARGETS` does not list them and no contract covers them.
- A probe prints text without layout. The host's formatter shapes the file (`dart format`, `qmlformat`) and the host's analyzer checks it (`dart analyze`, `qmllint`).
- A delivery target builds the host's AST in a generator written in the host language and reads the forms from the wire, as the GPUI target does.
- Both cover scalar, singleton text-literal, text and token values in synchronous segments, and both refuse root pointer event connections.
- Flutter also prints composite record classes, sealed tagged unions, single-level nullable presence, keyed `ChildView` composition, nominal Context over `InheritedWidget`, `created` actions, ordered post-commit effects and owned async tasks over `Future`.
- Qt Quick still refuses composite presence, record and tagged types, child components, tasks, Context and the `created` hook; Flutter refuses nested presence, optional unit types and cross-parent logical child moves.
- The toolchain tests skip unless `PUI_FLUTTER` or `PUI_QT_PYTHON` is set. CI sets neither.

## What each host is

| Fact | Flutter | Qt Quick |
| --- | --- | --- |
| Language | Dart: nominal, sound, nullable types and sealed classes | JavaScript inside QML |
| Update model | Pull: `build` reruns | Push: the engine tracks each binding |
| Component | `StatefulWidget` and its `State`, linked across child components | Root item with a private `QtObject` |
| State | `State` field, set inside `setState` when view or provided Context reads it | Property of the private object |
| Derivation | Expression in `build` | Property binding |
| Signal | Callback field and ordered post-commit delivery | Signal |
| Imperative surface | Typed `State.handle` through a `GlobalKey` | Functions of the item |
| Composite data | Topologically ordered `final class` records and `sealed class` sums | Not printed |
| Child composition | Keyed child widgets (`ValueKey<String>`) within a host parent | Not printed |
| Context | Nominal `ProtoContextKey<K, T>` over `InheritedWidget` with live reads | Not printed |
| Owned tasks | `OwnedTaskGroup` over `Future` (`latest`, `parallel`, `serial` + disposal guard) | Not printed |
| Support | Action queue, Context scope, task scheduler and token theme in `proto_support.dart` | The JavaScript action queue, compiled for Qt's engine |
| Printer | `src/probes/flutter.ts` and `src/probes/flutter/*` | `src/probes/qt-quick.ts` |

Both share `src/probes/print.ts` for typed C-family expressions, Context reads and structured post-commit statements. `PROBES` in `src/probes/hosts.ts` holds the two descriptions.

## What the probes showed

- **The forms carry another language.** Normalized IR, facts, structured bodies, resolved segments and task CFGs are plain data. A Dart printer and a QML printer read them unchanged.
- **Each update model reads different facts.** Flutter uses read sets across views and provided Context projections to choose between `setState` and a plain assignment. Qt Quick prints every view value as a binding and decides nothing.
- **Nominal generics isolate Context keys natively.** Dart reifies type arguments, so `ProtoContextProvider<K, T>` gives two keys with the same debug name and payload type independent O(1) slots in Flutter's `InheritedElement` table.
- **Uncancellable `Future`s compose with task ownership.** `OwnedTaskGroup` detaches continuations on cancellation, supersession and `State.dispose()`, so late `Future` completions never mutate unmounted or superseded state.
- **A sound type system removes validation.** Dart checks an action's arguments and sealed `switch` exhaustiveness statically, so the Dart output validates no input at run time and emits no `default` fallback branch.
- **A stateless component pays nothing.** The authored Badge prints as QML that imports only `QtQuick`, and a stateless Flutter record component without styles, Context, tasks or token comparisons omits `proto_support.dart`.

## What the probes found

| Finding | Evidence | Open decision |
| --- | --- | --- |
| Public names meet the host's carrier | Flutter isolates projections and actions on `State.handle`, so `activate`, `build` and `dispose` never collide with `State`. An `Item` in QML still owns 91 members on the root carrier, among them `state`, `enabled`, `visible`, `data` and `update`. | Extend `carrier-handle` isolation or hold carrier member tables for remaining `carrier` hosts. |
| A controlled value is one property on some hosts | `ComponentIR.controlled` pairs optional props with request signals for Vue, and Flutter prints both `ControlledSwitch` and `ControlledToggle` end to end. In QML the owner's `active` and the actual `active` still share one root property namespace. | Link the actual projection into the controlled construct for single-property hosts such as QML. |
| Flutter splits initial Context reads from subscriptions | Flutter forbids `dependOnInheritedWidgetOfExactType` and `setState` in `initState`. Reading once in `initState` and subscribing plus running `created` once in `didChangeDependencies` satisfies both before `build`. | Keep this two-phase mount convention when promoting Flutter to a full target. |
| Qt Quick has no batch | Each property write notifies its bindings. A change handler can run between two writes of one commit, though a frame shows the commit whole. | Keep state in one record property, or authorize the bounded degradation. |
| An initial value is a binding in QML | The probe assigns state in `Component.onCompleted`, so a host handler sees one change at creation. | Accept it, or find a declaration that reads an input once. |
| The view is Web vocabulary | Tags and class tokens mean nothing to Flutter or Qt. The printer picks a host widget per tag, and the application supplies a token theme, as the GPUI consumer does. | Define the tag mapping and the theme convention per non-DOM host. |
| An engine can differ from its language | In Qt 6.12 a `finally` block that a `return` entered ends early once a `try`/`catch` has run inside it. The action queue never reopened. | Fixed: the queue's drain loop is a function of its own. |
| Flutter rebuilds on every `setState` | React and Vue skip an unchanged value themselves. The probe compares Context snapshots by commit-sameness (`updateShouldNotify`) and has not yet added pre-publish field comparisons. | Print field comparisons where `setState` would otherwise schedule an unchanged rebuild. |

Target descriptions classify imperative handle placement as `exposed` (React, Vue 3, GPUI), `carrier-handle` (Vue 2, Flutter) or `carrier` (Web Components, Qt Quick).

## Run them

```sh
PUI_FLUTTER=/path/to/flutter node --test packages/compiler/test/probe-flutter.node-test.mjs
PUI_QT_PYTHON=/path/to/python node --test packages/compiler/test/probe-qt-quick.node-test.mjs
```

`PUI_QT_PYTHON` names a Python that has PySide6. The test finds `pyside6-qmlformat` and `pyside6-qmllint` beside it and runs the window on the offscreen platform.
