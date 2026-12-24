# Compiling the official library, one slice at a time

The four Web targets compile a labelled, nested Button and a dynamically controlled Toggle from the 0.4 authoring surface. Both use caller-owned hooks, native focus, accessibility projections and ordered style rules. GPUI reports which declaration needs a native realization. [Foundation decision](../../spec/decisions/D-COMPILER-FOUNDATION-0001.yaml) · [All families and waves](prototype-03-gap-map.md)

## Scope & Limits

The protocol contracts own Component behavior. The [authoring contract](../../spec/contracts/C-COMPILER-AUTHORING-0001.yaml) owns exact 0.4 spellings. The tables distinguish the current implementation from the planned lowering. Legal source with missing lowering stays in the compiler backlog.

| Slice | First consumers | Shared capability |
| --- | --- | --- |
| 1 | Button, Toggle, fixed and name-selected icons | Typed input, observation, focus, accessibility, caller content, and vector geometry |
| 2 | Switch, Tabs, Collapsible | Anatomy, slots, logical Context and ordered parts |
| 3 | Dialog, Popover | Overlay, focus scopes and anchored positioning |

## Official source inventory and admission probes

The maintained inventory command imports every official package root and public subpath, expands Lucide's wildcard, and deduplicates aliases by exported Prototype value identity. It records package export keys, `.proto.ts` files, hooks, Prototype names and exported aliases; private source packages such as Duostrap and Liquid Glass remain included. A source-content digest binds each family's inventory to the measured files.

The current source inventory contains 3,078 Prototype identities in six families, 1,033 `.proto.ts` files and 299 package export keys. The six unchanged source probes all stop before emission; both missing compiler capabilities and invalid 0.4 source occur in their imported 0.3 closures. Diagnostic counts are closure findings, not counts of distinct unsupported components.

| Family | Prototype identities | Package export keys | `.proto.ts` files | Unchanged probe |
| --- | --: | --: | --: | --- |
| Base | 274 | 61 | 184 | Button: unavailable |
| Shadcn | 287 | 59 | 222 | Button: unavailable |
| Brutalist | 277 | 60 | 212 | Button: unavailable |
| Duostrap | 274 | 56 | 209 | Button: unavailable |
| Liquid Glass | 270 | 56 | 205 | Button: unavailable |
| Lucide | 1,696 | 7 | 1 | Activity: unavailable |
| **Total** | **3,078** | **299** | **1,033** | **0 of 6 source probes emitted** |

```sh
node packages/compiler/test/benchmarks/official-library-inventory.mjs \
  --out /tmp/proto-official-library.json
```

The same command sends one unchanged source per family through the controlled frontend and producer: each Button plus Lucide Activity. If production succeeds, it runs all five required emitters. The report keeps source digests, diagnostic categories and every failed target. Missing lowering never removes an export from the inventory.

Generated source, a native build, independent behavioral conformance and application acceptance are separate report fields.

The full export denominator and remaining migration waves are listed in the [official gap map](prototype-03-gap-map.md). The independent handwritten host cost baseline is described in [application consumers](application-consumers.md).

## What Button and Toggle reach

| Base surface | Governing criterion or contract | Current 0.4 support |
| --- | --- | --- |
| `press.commit` | `C-EVENT-TYPE-0002` | Button root activation |
| Six `pointer.*` connections | `C-EVENT-TYPE-0003`, `C-EVENT-0005` | Four Web targets normalize device and buttons per sample at root or global scope. |
| `key.down`, `key.up` | `C-EVENT-TYPE-0002`, `C-EVENT-0003-B` | Root and global listeners carry key, code, repeat and modifiers for the mounted view. |
| `press.start`, `press.end`, `press.cancel` | `C-EVENT-TYPE-0002` | Four Web targets track pointer and keyboard activation through release or cancellation. |
| Space default-action prevention | `HC-DEFAULT-ACTION-0001`, `EFFECTS`, `REENTRY` | `preventDefault(read, facts)` reads committed state during the native callback. Nested state actions wait for the interrupted segment. |
| `props.watch`, view unmount cleanup | `C-PROPS-0002`, `C-LIFECYCLE-0002`, `C-LIFECYCLE-0006` | `def.observe` runs a registered action after a changed commit delivers its effects. `def.lifecycle.onUnmounted` clears transient state once per mounted epoch. |
| `run.props.isProvided('active')` | `C-PROPS-0004`, `CONTROLLED` | Fixed inputs reject presence changes. A dynamic `def.expose.controlled(prop, request, localState)` accepts owner publications and keeps the last accepted value on withdrawal. |
| `asFocusable`, exposed `focusSelf` | `C-AS-FOCUSABLE-0001`, `C-EXPOSE-0007` | `focusSelf` addresses the current surface. Its native focus and visibility observations publish together and clear on blur, disability or detach. |
| `asAccessible`, `asTrigger` | `C-A11Y-0001`, `C-AS-TRIGGER-0001` | The innermost surface projects role, name, pressed and disabled. It recognizes one gesture for the chain. Sibling Trigger branches produce a diagnostic. |
| `asControlLabel` | `C-CONTROL-LABEL-0001` | A typed `instanceAssociations.controlLabel` pairs the rendered Label and target surface. Rebinding or unmounting retires the current naming and activation leases. |
| `defineAsHook`, `def.rule`, `tw` | `C-AS-HOOK-0001`, `C-RULE-INTENT-FEEDBACK-STYLE-0001` | Aliases reuse one hook installation per owner. Active rule tokens merge after the root style in declaration order. |

[Button source](../../packages/prototypes/base/src/button/button.proto.ts) · [Toggle source](../../packages/prototypes/base/src/toggle/toggle.proto.ts) · [Web pointer trace](../../packages/compiler/test/pointer-connections.node-test.mjs)

## Caller content and vector icons

React accepts `children` at the declared slot. Vue 3 and Vue 2 use the default slot. Web Components move caller nodes between light-DOM anchors and restore them on disconnect. In Chromium, a typed input keeps the same DOM node, value and change listener through a style-rule toggle and a parent update. [Browser consumers](../../packages/compiler/test/feedback-hosts.node-test.mjs)

Flutter takes a `child` widget. GPUI takes a closure through `with_content` or `set_content` and calls it in each render, so the caller's elements keep their own state under the same ids. The view owns the closure and releases it when it is replaced or the view is released. [Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/slot_content/mod.rs)

GPUI rejects a slot inside a button that has no authored accessible name, because it takes the name from the button's own text. It also rejects a capability or connection on a root that is a slot, since no element is drawn to carry it.

A module factory captures a shape builder and returns `{ asHook, prototype }`. A fixed component emits its selected path. A finite `name` prop selects a registry branch on update. The Web outputs use native SVG, including `viewBox` and stroke attributes. The Rust receiver validates these declarations and reports the missing GPUI operation at its source. [Authoring fixture](../../packages/compiler/test/fixtures/authoring-feedback/feedback.proto.ts.txt) · [Output and receiver tests](../../packages/compiler/test/feedback.node-test.mjs)

## Ordered parts and keyboard focus

A selector declares root, choice and indicator roles. The root reads each choice’s exposed label and disabled state. ArrowLeft, ArrowRight, Home and End update the selected label, call the target’s exposed action and focus its button. The author chooses whether navigation wraps or stops at the boundary. [Selector source](../../packages/compiler/test/fixtures/authoring-anatomy/selector.proto.ts.txt)

The React, Vue 3, Vue 2 and Web Components consumers keep keyed nodes through a reorder. Removing the selected part triggers an order notification. Disabling it triggers the author’s change observer. Both select the first remaining enabled part. The indicator and button tab stops follow the nearest root. [Chromium tests](../../packages/compiler/test/anatomy-hosts.node-test.mjs)

An accessible relation such as `controls` or `labelledBy` names another part of the family by its key. [Four-host check](../../packages/compiler/test/part-relations-hosts.node-test.mjs)

- It follows the family's domain, so it holds whether the host binds the domain before or after the view attaches.
- Each domain keeps one slot per role and key. A change reaches only the followers of that slot, and only when the id they hold changes.
- The author's own value of the attribute stays, or returns when the relation ends.
- When the author changes the target's id or rewrites the attribute, one `MutationObserver` per part corrects the relation before the next frame. A script that always changes the attribute back wins, so the page does not hang.
- A key that two parts publish, or an id with white space, gives no relation.
- **Known gaps:** an id that the author uses twice in the document is still adopted, although the contract asks for no relation then. A target in another shadow root is not detected.

Flutter keeps the same families and roles. [Flutter host](flutter-host.md) says how it orders parts and when their actions run.

On GPUI, a part whose role nothing in its module looks up needs no registration, so the claim prints nothing. ScrollArea parts, the Base Switch thumb and the Checkbox and Tabs indicators compile this way. A subscription, an ordered query or a call on another part still reports `host-lowering` at its source, after the receiver has checked role membership, exposed signatures and typed operands. [Authoring, IR and GPUI tests](../../packages/compiler/test/anatomy.node-test.mjs)

## Native controls and owned timeouts

| Author declaration | Web behavior |
| --- | --- |
| `def.native.textControl` | Renders an input or textarea, publishes edit and IME facts with UTF-16 selection, and preserves the caret when applying a controlled value. |
| `def.native.imageView` | Applies alternative text and fit. Only the current source and mount may publish a terminal status. |
| `def.native.filePicker` | Copies the count, names and total bytes during selection. Its exposed reset clears the native input. |
| `task.await(delay, ms)` | Resumes the existing owned task with a timestamp or a typed duration error. A toast can save its deadline minus `run.now()` when paused and start a fresh wait on resume. |

The same definitions run in Chromium through React, Vue 3, Vue 2 and Web Components. The timer tests exercise pause, resume, replacement and unmount. [Author fixture](../../packages/compiler/test/fixtures/authoring-native-controls/controls.proto.ts.txt) · [Chromium consumers](../../packages/compiler/test/native-controls-hosts.node-test.mjs)

GPUI implements clock sampling and owned delays in its native task path; editor, image and picker capabilities still produce located `host-lowering` diagnostics. The Flutter probe also runs instance-owned delay and cancellation cases. [Receiver tests](../../packages/compiler/test/native-controls.node-test.mjs) · [Flutter task consumer](../../packages/compiler/test/flutter-segments.node-test.mjs)

## Geometry and presentation

`def.view.geometry` samples a plain HTML root after a host commit. If the host skips revision 1 and commits revision 2, an `exact` request for 1 receives `superseded`. An `at-least` request for 1 receives `acknowledged` with revision 2. Hidden roots report zero dimensions. A detached root reports `host-unavailable` to outstanding requests. The other view declarations can use an implicit revision. [Authoring fixture](../../packages/compiler/test/fixtures/authoring-presentation/presentation.proto.ts.txt)

An implicit revision follows the declaration's inputs. A write that is undone before the next render returns to the committed revision, so nothing waits for a commit that the host does not make.

`def.view.axis` uses pointer capture and the starting dimensions to report movement. With `activation: 'directional'` it waits until the contact has moved along the axis, and that contact does not commit a press. `travelRole` measures the distance the named part can travel; the axis starts only when the root contains exactly one. [Chromium tests](../../packages/compiler/test/axis-travel-hosts.node-test.mjs)

### Parts in separate files

The project build prints one more module for each Context key or anatomy family declared as a module-level constant. Every part imports it, so a Base Switch root finds a thumb compiled from another file. Flutter also needs it for the type, because Dart types are nominal. The compiler alone needs the `shared` option for this. A key made anywhere else stays private to each module. [Chromium test](../../packages/compiler/test/shared-declarations-hosts.node-test.mjs) · [Flutter SDK test](../../packages/compiler/test/flutter-anatomy.node-test.mjs)

**Known gap:** GPUI still prints a private copy of each Context key and anatomy family, so parts there have to be compiled into one module.

### Styles that read a state

A style can read an exposed number state of its part, as in `left-[calc(var(--pui-percentage)*1%)]`. The Web roots write that custom property in the same update as the style, with the name and the text of the Adapters. A part publishes only the states that a style reads. [Chromium test](../../packages/compiler/test/style-variables-browser.node-test.mjs) · [Rules](../../packages/compiler/test/style-variables.node-test.mjs)

- A custom property inherits. When only a part around the reader exposes the state, that part publishes it. Both must be in one module, and the part around must compose the reader or contain its role in a family.
- A `style-variable` error at the style reports a state without a number value there. A state of a family member in another module gets it too. Expose the state from the reader, as the official parts do.
- GPUI and Flutter reject such a style, because their style resolver receives only the tokens.
- **Known gap:** any other name counts as a variable of the theme, because the names of a theme are unknown to the compiler.

### Scroll and other geometry

`def.view.scroll` measures the viewport and applies a normalized position.

### Caller-rendered window rows

`def.view.window` adds a keyed track and owns prepend compensation. React callers supply `renderItem(key)`, Vue callers supply the `item` scoped slot, and custom elements accept a `renderItem` property returning a distinct `HTMLElement` for each key. A retained row keeps its live input through scrolling and prepending.

A component that composes a keyed window passes its caller’s `renderItem` or `item` slot to that window. The React prop is required on both components. [Chromium tests](../../packages/compiler/test/presentation-hosts.node-test.mjs)

`def.view.presence` keeps children mounted during exit and removes them when the current owned delay completes. Reversal cancels the superseded wait. GPUI independently validates the five declarations and reports `host-lowering` at the source of a valid binding. [Receiver and ownership tests](../../packages/compiler/test/presentation.node-test.mjs)

## Portaled surfaces and nested focus

`def.view.overlay` resolves its trigger and anchor in the nearest claimed anatomy family. The four Web targets keep Context and part membership with the logical owner when the surface moves to the body or to a named container. A composed `def.view.presence` can keep the exit visible after the input boundary closes. [Authoring fixture](../../packages/compiler/test/fixtures/authoring-overlay/overlay.proto.ts.txt)

`def.view.positioning` measures the anchor and surface at the committed view revision. A viewport point can anchor a context menu. Padded collisions can flip the side and shift alignment. Scroll and resize refresh the open position.

A Dialog can trap Tab while a nested Popover uses manual or first-item entry. Escape closes the top layer and returns focus to its trigger inside the Dialog. The next Escape returns focus to the Dialog opener. The same four Chromium consumers match `Café`, `Crème Brûlée` and `ﬁle` with ASCII queries through `text.fold` and `text.contains`. [Chromium cases](../../packages/compiler/test/overlay-hosts.node-test.mjs) · [Wire validation](../../packages/compiler/test/overlay.node-test.mjs)

## Preferences and material feedback

`def.meta.preference` declares readonly preference handles for reduced motion, reduced transparency, contrast, and forced colors. Handles read from a per-document listener pool or an explicit `WebPreferenceSource`. Unmatched or conflicting queries stay `'unknown'` instead of defaulting to `'no-preference'`.

`def.view.material` binds a version-2 optical slot on a plain HTML root, and `def.rule` selects compile-time `liquid-glass` or `adaptive-blur` candidates. `MaterialSurface` suspends its transparent background reservation and tracked provider paint before measuring `getComputedStyle`.

The runtime enforces strict intent and backend compatibility (`self-optical` for `liquid-glass`, never `browser-compositor`) and downgrades press deformation to `static` under reduced or unknown motion. It releases leases and listeners on override, conflict, withdrawal, replacement, or unmount.

The Rust GPUI receiver and probes independently validate tampered preference traits, material slots, `MaterialSample` callbacks, and material rules. [Authoring fixture](../../packages/compiler/test/fixtures/authoring-material/material.proto.ts.txt) · [Chromium tests](../../packages/compiler/test/material-hosts.node-test.mjs) · [Policy and GPUI tests](../../packages/compiler/test/material.node-test.mjs)

## Lowering decisions and their proving cases

| Decision | What to implement | Observation in a generated consumer |
| --- | --- | --- |
| Input response | Declare a synchronous response alongside the event's state action. It reads event facts and entry-committed state and can only respond to that input. Reject await, Proto writes and arbitrary host commands there. | A nested Space event is cancelled before its callback returns. Its state action runs after the interrupted segment delivers its remaining effects. |
| Change observer | Use `def.derive` for pure values and a declarative watch for work. Analyze dependencies at compile time. Reserve the observer's queue position at publication and execute it after the segment's effects. | An observer sees both values from one commit before actions queued by those effects. Rollback, repeated writes of the same value and structurally equal derived results produce no callback. |
| Controlled policy | IR distinguishes fixed and dynamic ownership. Only the dynamic policy emits its declared host-input transitions. | A fixed instance rejects a presence flip. Dynamic Toggle accepts an owner value, requests the next value, and resumes from the last accepted value on release. |
| Portable traits | Lower `@proto.ui/core/authoring` hooks, composed `defineAsHook` bodies and rule styles through middle-end IR. Select the target capability or its profile's authorized degradation. | A labelled, nested styled Button activates once and paints from the same focus owner. A missing required realization produces a target diagnostic. |

The same authored ownership fixture runs in Chromium on React, Vue 3, Vue 2 and Web Components. Vue deactivation clears `pressed` while its handle stays live. A same-turn custom-element move preserves the view. [Generated Web consumer traces](../../packages/compiler/test/ownership-hosts.node-test.mjs) · [Authoring and IR cases](../../packages/compiler/test/ownership.node-test.mjs)

GPUI also executes committed observers, mounted-epoch cleanup and dynamic controlled publication in its pinned native SDK consumer; unsupported capability and event slices retain located diagnostics. [GPUI observer trace](../../packages/compiler/test/consumers/gpui/tests/observer_probe/mod.rs) · [GPUI epoch trace](../../packages/compiler/test/consumers/gpui/tests/lifecycle_probe/mod.rs)

The portable-traits fixture checks an outer Button and its inner Toggle against a separate Label. A keyboard press reaches both members once. Rebinding the Label moves its accessible name to another Toggle, whose next request follows its current controlled or uncontrolled owner. [Four-host consumer](../../packages/compiler/test/portable-traits-hosts.node-test.mjs)

GPUI supports ordered style rules and bounded focus/accessibility capabilities. Control-label associations lower natively on GPUI and Flutter; a label whose text or press the target cannot take over is diagnosed. [IR and GPUI diagnostics](../../packages/compiler/test/portable-traits.node-test.mjs)

### Types with one text value

A type such as `'warm'` is a unit struct on GPUI, so it costs nothing to store or copy. Expressions read it as its text, and callers use `as_str()`. Flutter prints a `String`. [Authored fixture](../../packages/compiler/test/fixtures/authoring-literal/tone.proto.ts.txt) · [GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/literal_values/mod.rs)

### Root bindings on the native hosts

[One test](../../packages/compiler/test/official-native-coverage.node-test.mjs) covers every official part on every target. It lists the parts that compile to GPUI and Flutter, and the parts that a Web target rejects. A part that does not compile has to carry a source-bound diagnostic, and each Web module has to type-check. A new capability updates those lists and no other test.

[A second test](../../packages/compiler/test/official-parts-live.node-test.mjs) runs the parts that have behavior of their own on the Web targets, one table row per part. After each step the style, the accessible attributes, the exposed state and the events must equal those of the React Adapter. It pins no known difference.

A hidden part sets the `hidden` attribute with `aria-hidden`, so it needs no stylesheet to hide. Its `hidden` class comes only from a style rule of the author.

| Capability | GPUI | Flutter |
| --- | --- | --- |
| Accessible role | Every portable role with an AccessKit counterpart. `generic`, `none`, `presentation`, `directory`, `subscript` and `superscript` diagnose. A root with accessible facts and no role is a group, because GPUI reports no node without a role. | `button` and `group` |
| Accessible activation | The root's click, which AccessKit also replays. A declared `press.commit` takes its place, as on the Web targets. | The `Semantics` tap action |
| `asTrigger` | Diagnoses | A trigger is its own anchor and surface. A component that composes another trigger diagnoses. A trigger that the caller puts in a slot does not join the outer trigger: only the inner one presses. |
| Keyboard press | GPUI's focused click | A focusable root runs `press.commit` through Flutter's `ActivateIntent`, so the app's activation keys apply. As with Flutter's own buttons, a held key repeats the press, and keys do not run `press.start`, `press.end` or `press.cancel`. |
| Global `key.down`, `key.up` | Diagnoses | Every fact, from the SDK's own key tables. A prevented event runs the portable listeners and the focused press, then stops before shortcuts, traversal and text input. A local listener that prevents a default diagnoses. |
| Accessible `controls` between parts | Diagnoses | `Semantics.controlsNodes` names each target while exactly one part shows with its key. |
| Accessible `busy` | AccessKit's busy flag | Diagnoses: Flutter `Semantics` has no busy property. |
| Accessible `orientation` | Diagnoses | Diagnoses: Flutter `Semantics` has no orientation property. |
| `labelledBy` relation | Diagnoses | Diagnoses: Flutter `Semantics` has no such relation. |
| `focusRoving` | Diagnoses | A focus node holds the group and finds its items in the focus tree. The item that `focus.roving({ selected, active })` marks is the tab stop. Arrow keys across the axis keep Flutter's own directional traversal. |
| `focusEntry` | Diagnoses | A focus node that is a tab stop only while no descendant is one. It does not join `asFocusable` on one root. |

[Authored fixture](../../packages/compiler/test/fixtures/authoring-host-bindings/bindings.proto.ts.txt) · [GPUI trace](../../packages/compiler/test/consumers/gpui/tests/host_bindings/mod.rs) · [Flutter Button](../../packages/compiler/test/flutter-native.node-test.mjs)
