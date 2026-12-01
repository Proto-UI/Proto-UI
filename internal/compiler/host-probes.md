# Host probes: Flutter and Qt Quick

Two hosts outside the five targets print the ledger from the resolved segments React prints and replay the shared trace with the same observations. Flutter prints Dart; Qt Quick prints QML. No analysis changed for either. They test the claim in [the middle end](middle-end.md) that a host is a description plus a printer.

## Scope & Limits

- Probes live in `packages/compiler/src/probes`. The CLI does not select them, `PROTO_TARGETS` does not list them and no contract covers them.
- A probe prints text without layout. The host's formatter shapes the file (`dart format`, `qmlformat`) and the host's analyzer checks it (`dart analyze`, `qmllint`).
- A delivery target builds the host's AST in a generator written in the host language and reads the forms from the wire, as the GPUI target does.
- They cover scalar, text and token values in synchronous segments. They refuse composite types, child components, tasks, Context and the created hook.
- The toolchain tests skip unless `PUI_FLUTTER` or `PUI_QT_PYTHON` is set. CI sets neither.

## What each host is

| Fact | Flutter | Qt Quick |
| --- | --- | --- |
| Language | Dart: nominal, sound, nullable types | JavaScript inside QML |
| Update model | Pull: `build` reruns | Push: the engine tracks each binding |
| Component | `StatefulWidget` and its `State` | Root item with a private `QtObject` |
| State | `State` field, set inside `setState` when the view reads it | Property of the private object |
| Derivation | Expression in `build` | Property binding |
| Signal | Callback field | Signal |
| Imperative surface | `State` methods through a `GlobalKey` | Functions of the item |
| Support | Action queue and token theme in Dart, 163 lines | The JavaScript action queue, compiled for Qt's engine |
| Printer | 235 lines | 211 lines |

Both use one 254-line text printer for C-family values and statements. `PROBES` in `src/probes/hosts.ts` holds the two descriptions.

## What the probes showed

- **The forms carry another language.** Normalized IR, facts, structured bodies and resolved segments are plain data. A Dart printer and a QML printer read them unchanged.
- **Each update model reads different facts.** Flutter uses read sets to choose between `setState` and a plain assignment. Qt Quick prints every view value as a binding and decides nothing.
- **A sound type system removes validation.** Dart checks an action's arguments, so the Dart output validates no input at run time.
- **A JavaScript host reuses the JavaScript support.** QML runs `support/actions.ts` as esbuild compiles it for ES2016.
- **A stateless component pays nothing.** The authored Badge prints as QML that imports only `QtQuick`.

## What the probes found

| Finding | Evidence | Open decision |
| --- | --- | --- |
| Public names meet the host's carrier | `State` has `activate`, so Flutter refuses the authored Toggle. An `Item` has 91 members, among them `state`, `enabled`, `visible`, `data` and `update`. | Hold reserved names in the description, or expose a handle object of its own on every host that has a carrier. |
| A controlled value is one property on some hosts | In QML the owner's `active` and the actual `active` must be one property, so the Toggle is refused. Vue's `v-model` needs the same pair. | Declare the input, the actual value and the request signal as one construct in the IR. |
| Qt Quick has no batch | Each property write notifies its bindings. A change handler can run between two writes of one commit, though a frame shows the commit whole. | Keep state in one record property, or authorize the bounded degradation. |
| An initial value is a binding in QML | The probe assigns state in `Component.onCompleted`, so a host handler sees one change at creation. | Accept it, or find a declaration that reads an input once. |
| The view is Web vocabulary | Tags and class tokens mean nothing to Flutter or Qt. The printer picks a host widget per tag, and the application supplies a token theme, as the GPUI consumer does. | Define the tag mapping and the theme convention per non-DOM host. |
| An engine can differ from its language | In Qt 6.12 a `finally` block that a `return` entered ends early once a `try`/`catch` has run inside it. The action queue never reopened. | Fixed: the queue's drain loop is a function of its own. |
| Flutter rebuilds on every `setState` | React and Vue skip an unchanged value themselves. The probe does not compare before it publishes. | Print the comparison where the host has none. |

Four of seven hosts now share names between the component's public surface and a host carrier: the Vue 2 instance, `HTMLElement`, `State` and `Item`.

## Run them

```sh
PUI_FLUTTER=/path/to/flutter node --test packages/compiler/test/probe-flutter.node-test.mjs
PUI_QT_PYTHON=/path/to/python node --test packages/compiler/test/probe-qt-quick.node-test.mjs
```

`PUI_QT_PYTHON` names a Python that has PySide6. The test finds `pyside6-qmlformat` and `pyside6-qmllint` beside it and runs the window on the offscreen platform.
