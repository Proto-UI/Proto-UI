# The GPUI host

What differs in GPUI output, by feature.

## Scope & Limits

This page covers the GPUI target only. [Library coverage](library-coverage.md) covers the Web targets, Flutter, root bindings and the official parts.

## Names and slots

A button, checkbox, radio button, link or menu item whose name comes from its content and that has a slot carries no label on GPUI. AccessKit then names it by the text nodes inside. A bare string in the slot becomes a `gpui::Text`, which reports itself.

The compiler cannot see text that the caller nests in other elements. A plain string there gives no name, and the generated `set_content` and `with_content` say so. Another role that takes its name from a slot diagnoses.

GPUI also rejects a capability or connection on a root that is a slot, since no element is drawn to carry it.

## Input

On GPUI, a prevented global key that goes to the root still runs the app's key bindings, then the root's own listeners and its press. It then stops, so the platform makes no text of it. A binding that handles the key takes the press too, as with any GPUI button.

Any other prevented key stops before the bindings. GPUI then also skips the key listeners of the view that has the focus, which a browser would still run. The compiler cannot see that view. It does see its own components: a root that takes presses or keys, or composes a component that can, has to be focusable to prevent a key. A focusable component with a slot counts too.

Input on GPUI differs from the Web targets in these ways:

- **Nested triggers.** A pointer press on a trigger that the caller puts in a slot reaches both, as on the Web. Enter and Space reach only the inner one, where the Web targets press both.
- **Modified keys.** The Web targets also press with Shift+Space or Ctrl+Enter. GPUI does not, so a listener that reads no modifier leaves such a Space at a focused root to the app.
- **Key names.** A chord with Ctrl, Cmd or Fn gives the character on the key cap, in upper case with Shift. Some layouts type another one. Any other key without a W3C name or a typed character is `Unidentified`.
- **Focus.** `focused` follows an active window only. `focusVisible` holds after keyboard input, and from the first key that the focused root receives. A view shown in two windows at once is not supported: it reports the focus of the window that drew it last.
- **Interrupted presses.** If the app moves the view under another element with an id during a press, neither the cancel nor `pointer.leave` arrives. An inactive window ends the press only of a root that listens to `press.cancel` or `pointer.cancel`. Any other root keeps GPUI's own click.
- **Forgotten presses.** A press is forgotten when its root is disabled or its window becomes inactive. GPUI keeps a scroll offset with the press, so a root that both takes presses and scrolls goes back to the top. A disabled button gives up the focus, with or without `asFocusable`.
- **Reduced motion.** GPUI does not read its switch from the platform. An app that never sets it reports `no-preference`.

## Types with one text value

A type such as `'warm'` is a unit struct on GPUI, so it costs nothing to store or copy. Expressions read it as its text, and callers use `as_str()`. Flutter prints a `String`. [Authored fixture](../../packages/compiler/test/fixtures/authoring-literal/tone.proto.ts.txt) · [GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/literal_values/mod.rs)
