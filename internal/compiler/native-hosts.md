# Root bindings on the native hosts

What a component root becomes on GPUI and Flutter, and where that differs from the Web targets. [Coverage of the official library](library-coverage.md)

| Capability | GPUI | Flutter |
| --- | --- | --- |
| Accessible role | Every portable role with an AccessKit counterpart. `generic`, `none`, `presentation`, `directory`, `subscript` and `superscript` diagnose. A root with accessible facts and no role is a group. | `button` |
| Changing role | One of a known set, each with an AccessKit counterpart and none named by its content. Any other set diagnoses. | Diagnoses |
| Live region, orientation | Politeness, atomicity and orientation reach the AccessKit node | Diagnoses |
| Hidden from assistive technology | The node and everything below it, unless it has the focus | `ExcludeSemantics` for `tree({ hidden })`. The `hidden` state diagnoses. |
| Accessible activation | The root's click, which AccessKit also replays. A declared `press.commit` takes its place, as on the Web targets. | The `Semantics` tap action |
| `asTrigger` | As on Flutter, also behind components that are no trigger. A trigger in the slot joins the outer one for pointer presses. | A trigger is its own anchor and surface. A component that composes another trigger diagnoses. A trigger that the caller puts in a slot does not join the outer trigger: only the inner one presses. |
| Focus | `asFocusable` makes the root a tab stop with its own focus handle, unless `tabIndex` is negative. While disabled it is not focusable and gives up the focus it has. | `asFocusable` makes a `Focus` node with the same `disabled` rule. |
| Keyboard press | GPUI's focused click, which takes Enter and Space without a modifier. | A focusable root runs `press.commit` through Flutter's `ActivateIntent`, so the app's activation keys apply. As with Flutter's own buttons, a held key repeats the press, and keys do not run `press.start`, `press.end` or `press.cancel`. |
| Global `key.down`, `key.up` | `key.down` in the window that shows the view, before GPUI's key bindings. Reading `code` or `repeat` diagnoses, and so does `key.up`. Prevention is described below. | Every fact, from the SDK's own key tables. A prevented event runs the portable listeners and the focused press, then stops before shortcuts, traversal and text input. A local listener that prevents a default diagnoses. |
| Local key facts | Every fact except `code`, which diagnoses when read. | Every fact |
| `press.cancel`, `pointer.cancel` | A release outside the root, an inactive window and a GPUI drag cancel a press. A drag also cancels the pointer. A window-global `pointer.cancel` diagnoses. | `Listener.onPointerCancel` and the press recognizer |
| `def.meta.preference` | `reducedMotion` is GPUI's own switch. `colorScheme` is the window's appearance. The others stay `unknown`. | `reducedMotion`, `contrast` and `colorScheme` from `MediaQuery`. The others stay `unknown`. |
| Accessible `busy` | AccessKit's busy flag | Diagnoses: Flutter `Semantics` has no busy property. |

On GPUI, a prevented global key that goes to the root still runs the app's key bindings, then the root's own listeners and its press. It then stops, so the platform makes no text of it. A binding that handles the key takes the press too, as with any GPUI button.

Any other prevented key stops before the bindings. GPUI then also skips the key listeners of the view that has the focus, which a browser would still run. The compiler cannot see that view. It does see its own components: a root that takes presses or keys, or composes a component that can, has to be focusable to prevent a key. A focusable component with a slot counts too.

## Input that differs from the Web

Input on GPUI differs from the Web targets in these ways:

- **Nested triggers.** A pointer press on a trigger that the caller puts in a slot reaches both, as on the Web. Enter and Space reach only the inner one, where the Web targets press both.
- **Modified keys.** The Web targets also press with Shift+Space or Ctrl+Enter. GPUI does not, so a focused root leaves such a Space to the app, unless its `preventDefault` reads a modifier.
- **Key names.** A chord with Ctrl, Cmd or Fn gives the character on the key cap, in upper case with Shift. Some layouts type another one. Any other key without a W3C name or a typed character is `Unidentified`.
- **Focus.** `focused` follows an active window only. `focusVisible` holds after keyboard input, and from the first key that the focused root receives. A view shown in two windows at once is not supported: it reports the focus of the window that drew it last.
- **Interrupted presses.** If the app moves the view under another element with an id during a press, neither the cancel nor `pointer.leave` arrives. An inactive window ends the press only of a root that listens to `press.cancel` or `pointer.cancel`. Any other root keeps GPUI's own click.
- **Reduced motion.** GPUI does not read its switch from the platform. An app that never sets it reports `no-preference`.

[Authored fixture](../../packages/compiler/test/fixtures/authoring-host-bindings/bindings.proto.ts.txt) · [GPUI trace](../../packages/compiler/test/consumers/gpui/tests/host_bindings/mod.rs) · [GPUI Button](../../packages/compiler/test/consumers/gpui/tests/official_button/mod.rs) · [Flutter Button](../../packages/compiler/test/flutter-native.node-test.mjs)

## Names and slots on GPUI

A button, checkbox, radio button, link or menu item whose name comes from its content and that has a slot carries no label on GPUI. AccessKit then names it by the text nodes inside. A bare string in the slot becomes a `gpui::Text`, which reports itself.

The compiler cannot see text that the caller nests in other elements. A plain string there gives no name, and the generated `set_content` and `with_content` say so. Another role that takes its name from a slot diagnoses.

GPUI also rejects a capability or connection on a root that is a slot, since no element is drawn to carry it.
