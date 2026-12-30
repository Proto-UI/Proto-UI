# Compiling the official library, one slice at a time

The four Web targets compile a labelled, nested Button and a dynamically controlled Toggle from the 0.4 authoring surface. Both use caller-owned hooks, native focus, accessibility projections and ordered style rules. GPUI reports which declaration needs a native realization. [Foundation decision](../../spec/decisions/D-COMPILER-FOUNDATION-0001.yaml) · [All families and waves](prototype-03-gap-map.md)

## Scope & Limits

The protocol contracts own Component behavior. The [authoring contract](../../spec/contracts/C-COMPILER-AUTHORING-0001.yaml) owns exact 0.4 spellings. The tables distinguish the current implementation from the planned lowering. Legal source with missing lowering stays in the compiler backlog.

| Slice | First consumers | Shared capability |
| --- | --- | --- |
| 1 | Button, Toggle, fixed and name-selected icons | Typed input, observation, focus, accessibility, caller content, and vector geometry |
| 2 | Switch, Tabs, Collapsible | Anatomy, slots, logical Context and ordered parts |
| 3 | Dialog, Popover | Overlay, focus scopes and anchored positioning |

## Public bindings across six targets

The [official inventory](../../packages/compiler/test/benchmarks/official-library-inventory.mjs) covers 3,082 public Prototype identities across six families and six targets, or **18,492 pairs**. The [456 package export keys](prototype-03-gap-map.md#compile-individual-tabs-and-checkbox-group-parts) expand to 2,151 entries. Aliases of one exported object share a row. The source tree contains 1,146 `.proto.ts` files.

```sh
node packages/compiler/test/benchmarks/official-library-inventory.mjs --measure --verify-web --out inventory.json
```

`--plan` lists each selected binding and its aliases. `--measure` records the source closure, resolution configuration, source legality, producer diagnostics and six emission results. Schema 4 counts pairs in `coverage.totals`, `byFamily` and `byTarget`. With `--shard 1/8`, `unmeasuredPairs` keeps the other seven partitions in the denominator. The default command only probes five Buttons and Lucide Activity.

A source violation yields `invalid`. Incomplete analysis without a violation yields `unknown`. `producerReasons` counts the first blocking capability or code. `targetRejections` groups emitter diagnostics by code. Warnings stay on the emitted module. Each row retains its diagnostic details and output digests.

`--verify-web` type-checks the emitted modules against each installed Web SDK and bundles them with esbuild. Failed batches split until each failure has its own diagnostic. `nativeBuildsVerified` counts successful builds. GPUI and Flutter stay `not-run` until their SDKs build those outputs.

`independentTracesVerified` counts pairs where both the React Adapter and generated component satisfy the [Toggle expectations](../../spec/prototypes/P-BASE-TOGGLE.yaml) in happy-dom. The scenario checks initial state, press, disabled suppression, controlled requests and owner updates. The report distinguishes missing output, build failure, missing scenario, trace failure and checks left unrun.

### Official authoring parts

The [official part test](../../packages/compiler/test/official-native-coverage.node-test.mjs) checks a different population. The [Checkbox Group migration](prototype-03-gap-map.md#migration-by-source-file) adds eight parts. Each new Item and All emits on the four Web targets and Flutter. GPUI still reports a source-bound `host-lowering` diagnostic for those parts.

In each of the five families, [GPUI with shared modules](gpui-host.md#order-and-timing) also generates Hover Card Root, Toggle Group Root, Toolbar Root and Tooltip Group. [Flutter](flutter-host.md#names-and-focus) gains Checkbox Group Item and All, Combobox Chips and Virtual List Content.

| Target | Before migration | Current parts | What the test checks |
| --- | ---: | ---: | --- |
| React, Vue 3, Vue 2, Web Components | 708 / 708 each | 716 / 716 each | Emission and TypeScript checks on generated modules |
| GPUI | 371 / 708 | 371 / 716 | Standalone source generation |
| GPUI with shared modules | 426 / 708 | 446 / 716 | Source generation with shared Context and anatomy bindings |
| Flutter | 619 / 708 | 639 / 716 | Dart source generation |

Both GPUI rows describe the same target under different bindings. For every rejection the test requires a diagnostic tied to the source. Record native builds and interaction traces separately for each public identity.

```sh
node --test packages/compiler/test/official-library-inventory.node-test.mjs packages/compiler/test/official-native-coverage.node-test.mjs
```

See [application consumers](application-consumers.md) for the handwritten host cost baseline.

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

Flutter takes a `child` widget. GPUI takes [a closure](gpui-host.md#names-and-slots).

The compiler sees only part of what the caller nests in a slot. [The GPUI host](gpui-host.md#names-and-slots) states which names come from it.

### Vector icons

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

[Flutter host](flutter-host.md) says how Flutter orders parts and when their actions run.

### Parts on GPUI

GPUI registers a part only if a module looks up its role, and keeps the parts in tree order. [The GPUI host](gpui-host.md) states when lookups run and what diagnoses.

## Native controls and owned timeouts

| Author declaration | Web behavior |
| --- | --- |
| `def.native.textControl` | Renders an input or textarea, publishes edit and IME facts with UTF-16 selection, and preserves the caret when applying a controlled value. |
| `def.native.imageView` | Applies alternative text and fit. Only the current source and mount may publish a terminal status. |
| `def.native.filePicker` | Copies the count, names and total bytes during selection. Its exposed reset clears the native input. |
| `task.await(delay, ms)` | Resumes the existing owned task with a timestamp or a typed duration error. A toast can save its deadline minus `run.now()` when paused and start a fresh wait on resume. |

The same definitions run in Chromium through React, Vue 3, Vue 2 and Web Components. The timer tests exercise pause, resume, replacement and unmount. [Author fixture](../../packages/compiler/test/fixtures/authoring-native-controls/controls.proto.ts.txt) · [Chromium consumers](../../packages/compiler/test/native-controls-hosts.node-test.mjs)

GPUI supports [text controls](gpui-host.md#text-controls), clock sampling and task delays. Image and file picker declarations still produce a source-bound `host-lowering` diagnostic. The Flutter probe also runs instance-owned delay and cancellation cases. [Receiver tests](../../packages/compiler/test/native-controls.node-test.mjs) · [Flutter task consumer](../../packages/compiler/test/flutter-segments.node-test.mjs)

## Geometry and presentation

`def.view.geometry` samples a plain HTML root after a host commit. If the host skips revision 1 and commits revision 2, an `exact` request for 1 receives `superseded`. An `at-least` request for 1 receives `acknowledged` with revision 2. Hidden roots report zero dimensions. A detached root reports `host-unavailable` to outstanding requests. The other view declarations can use an implicit revision. [Authoring fixture](../../packages/compiler/test/fixtures/authoring-presentation/presentation.proto.ts.txt)

An implicit revision follows the declaration's inputs. After a write, the view waits until the host commits a render with those inputs. A write that is undone leaves nothing to wait for. Scroll and material do not hear about writes.

`def.view.axis` uses pointer capture and the starting dimensions to report movement. With `activation: 'directional'` it waits until the contact has moved along the axis, and that contact does not commit a press. `travelRole` measures the distance the named part can travel; the axis starts only when the root contains exactly one. [Chromium tests](../../packages/compiler/test/axis-travel-hosts.node-test.mjs)

### Parts in separate files

The project build prints one more module for each Context key or anatomy family declared as a module-level constant. Every part imports it, so a Base Switch root finds a thumb compiled from another file. Flutter also needs it for the type, because Dart types are nominal. The compiler alone needs the `shared` option for this. A key made anywhere else stays private to each module. [Chromium test](../../packages/compiler/test/shared-declarations-hosts.node-test.mjs) · [Flutter SDK test](../../packages/compiler/test/flutter-anatomy.node-test.mjs)

[The GPUI host](gpui-host.md#private-and-shared-declarations) states how a crate declares these files.

### Scroll and other geometry

`def.view.scroll` measures the viewport and applies a normalized position.

### Caller-rendered window rows

`def.view.window` adds a keyed track and owns prepend compensation. React callers supply `renderItem(key)`, Vue callers supply the `item` scoped slot, and custom elements accept a `renderItem` property returning a distinct `HTMLElement` for each key. A retained row keeps its live input through scrolling and prepending.

A component that composes a keyed window passes its caller’s `renderItem` or `item` slot to that window. The React prop is required on both components. [Chromium tests](../../packages/compiler/test/presentation-hosts.node-test.mjs)

`def.view.presence` keeps children mounted during exit and removes them when the current owned delay completes. Reversal cancels the superseded wait. GPUI compiles [content that leaves at once](gpui-host.md#content-that-leaves). [Receiver and ownership tests](../../packages/compiler/test/presentation.node-test.mjs)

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

The portable-traits fixture checks an outer Button and its inner Toggle against a separate Label. A keyboard press reaches both members once. Rebinding the Label moves its accessible name to another Toggle, whose next request follows its current controlled or uncontrolled owner. [Four-host consumer](../../packages/compiler/test/portable-traits-hosts.node-test.mjs)

GPUI supports ordered style rules and bounded focus/accessibility capabilities. Control-label associations lower natively on GPUI and Flutter; a label whose text or press the target cannot take over is diagnosed. [IR and GPUI diagnostics](../../packages/compiler/test/portable-traits.node-test.mjs)

### Root bindings on the native hosts

The [part test](../../packages/compiler/test/official-native-coverage.node-test.mjs) lists the authoring parts that compile to GPUI and Flutter, and the parts that a Web target rejects. Each rejection must name its source. Each Web module must type-check.

[A second test](../../packages/compiler/test/official-parts-live.node-test.mjs) runs the parts that have behavior of their own on the Web targets, one table row per part. After each step the style, the accessible attributes, the exposed state and the events must equal those of the React Adapter. It pins no known difference.

A hidden part sets the `hidden` attribute with `aria-hidden`, so it needs no stylesheet to hide. Its `hidden` class comes only from a style rule of the author.

| Capability | GPUI | Flutter |
| --- | --- | --- |
| Accessible role | Every portable role with an AccessKit counterpart. `generic`, `none`, `presentation`, `directory`, `subscript` and `superscript` diagnose. A root with accessible facts and no role is a group, because GPUI reports no node without a role. | `button` and `group` |
| Changing role | One of a known set, each with an AccessKit counterpart and none named by its content. Any other set diagnoses. | Diagnoses |
| Live region, orientation | Politeness, atomicity and orientation reach the AccessKit node | Diagnoses |
| `tree({ hidden })` | Hides the node and everything below it from assistive technology, unless it has the focus. The element stays on screen. | `ExcludeSemantics` |
| Accessible `hidden` | Takes no space, input or focus, as the HTML attribute does | `ExcludeSemantics` alone: only the `hidden` class takes it off the screen |
| Accessible activation | The root's click, which AccessKit also replays. A declared `press.commit` takes its place, as on the Web targets. | The `Semantics` tap action |
| `asTrigger` | As on Flutter, also behind components that are no trigger. A trigger in the slot joins the outer one for pointer presses. | A trigger is its own anchor and surface. A component that composes another trigger diagnoses. A trigger that the caller puts in a slot does not join the outer trigger: only the inner one presses. |
| Focus | `asFocusable` makes the root a tab stop with its own focus handle, unless `tabIndex` is negative. While disabled it is not focusable and gives up the focus it has. | `asFocusable` makes a `Focus` node with the same `disabled` rule. |
| Keyboard press | GPUI's focused click, which takes Enter and Space without a modifier. | A focusable root runs `press.commit` through Flutter's `ActivateIntent`, so the app's activation keys apply. As with Flutter's own buttons, a held key repeats the press, and keys do not run `press.start`, `press.end` or `press.cancel`. |
| Global `key.down`, `key.up` | `key.down` in the window that shows the view, before GPUI's key bindings. Reading `code` or `repeat` diagnoses, and so does `key.up`. Prevention is described below. | Every fact, from the SDK's own key tables. A prevented event runs the portable listeners and the focused press, then stops before shortcuts, traversal and text input. A local listener that prevents a default diagnoses. |
| Local key facts | Every fact except `code`, which diagnoses when read. | Every fact |
| `press.cancel`, `pointer.cancel` | A release outside the root, an inactive window and a GPUI drag cancel a press. A drag also cancels the pointer. A window-global `pointer.cancel` diagnoses. | `Listener.onPointerCancel` and the press recognizer |
| `def.meta.preference` | `reducedMotion` is GPUI's own switch. `colorScheme` is the window's appearance. The others stay `unknown`. | `reducedMotion`, `contrast` and `colorScheme` from `MediaQuery`. The others stay `unknown`. |
| Accessible `controls` between parts | Diagnoses | `Semantics.controlsNodes` names each target while exactly one part shows with its key. |
| Accessible `busy` | AccessKit's busy flag | Diagnoses: Flutter `Semantics` has no busy property. |
| Accessible `orientation` | AccessKit's orientation | A `tablist` compiles without it and [warns](flutter-host.md#facts-that-only-warn); any other role diagnoses. |
| `labelledBy`, `describedBy` | [Read from the parts](gpui-host.md#names-from-other-parts) inside a family's root | A `tabpanel` compiles without it and warns; any other role diagnoses. |
| Range value and text | AccessKit's numeric values and value. A value that is not finite sets none. | The text alone, as `Semantics.value` |
| `focusRoving` | Diagnoses | A focus node holds the group and finds its items in the focus tree. The item that `focus.roving({ selected, active })` marks is the tab stop. |
| `focusEntry` | Diagnoses | A focus node that is a tab stop only while no descendant is one. It does not join `asFocusable` on one root. |

[The GPUI host](gpui-host.md#input) states what a prevented key does and where input differs from the Web.

[Authored fixture](../../packages/compiler/test/fixtures/authoring-host-bindings/bindings.proto.ts.txt) · [GPUI trace](../../packages/compiler/test/consumers/gpui/tests/host_bindings/mod.rs) · [GPUI Button](../../packages/compiler/test/consumers/gpui/tests/official_button/mod.rs) · [Flutter Button](../../packages/compiler/test/flutter-native.node-test.mjs)
