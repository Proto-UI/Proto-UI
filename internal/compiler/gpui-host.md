# The GPUI host

What differs in GPUI output, by feature.

## Scope & Limits

This page covers the GPUI target only. [Library coverage](library-coverage.md) covers the Web targets, Flutter, root bindings and the official parts.

## Anatomy parts

On GPUI, a part whose role nothing in its module looks up needs no registration, so the claim prints nothing. ScrollArea parts, the Switch thumb and the Checkbox and Tabs indicators compile this way. [Authoring, IR and GPUI tests](../../packages/compiler/test/anatomy.node-test.mjs)

### Order and timing

Where a role is looked up, the root owns one GPUI entity with that role's parts.

- The order is tree order. A part takes its place when a window draws it, in plain, cached, list or deferred content. Windows follow in the order in which they first drew a part.
- A part that hides itself stays in the order. A part below a hidden ancestor leaves it.
- States follow each commit without a new frame.
- An observer or created hook that looks up parts runs after the next frame of its view. In a part, one that emits an event waits too, because the listener can look up parts. The hooks authored after it wait with it.
- Subscribers hear of a change after those hooks, so they read what the hooks wrote. The first frame announces one.
- A failed lookup ends the action as `Failed`, before it publishes anything.

[Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/ordered_parts/mod.rs)

### Limits

What GPUI cannot show, or does later than the Web:

- GPUI does not show where the cached views are that a frame reused. If a part in that frame is new, moved or out of order, the next frame draws all parts, and the old order stands until then.
- A part that moves without any drawn part changing its bounds or order keeps its old place until a frame shows it.
- If two inputs change before a frame, a waiting hook runs once, with the last values. While its view is not drawn, it does not run.
- A child that is not a part can emit from an observer before the frame. A listener that looks up parts then reads the old order.

### Private and shared declarations

A family or Context key is private to its module unless `emitGpui` gets a `shared` path to the module that `emitGpuiDeclaration` prints. The project build passes it. A private family does not see parts of other modules, even when its own lookup compiles.

The file is a Rust module, such as `LEVEL_1a2b3c4d.rs`. Declare it beside its users, because they name it `super::LEVEL_1a2b3c4d`. Each file has its own `ContextScope`. `scope.shared()` of an outer view and `with_shared` of an inner one hand over all shared keys and parts in one call, also those that a view between them does not know. [Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/separate_modules/mod.rs)

GPUI reports `host-lowering` at the source of:

- a lookup in a private family without both the root and the role in its module
- a lookup outside an action or task
- a call on another part, or `focusSelf`
- one record, tagged or literal type that two shared declarations carry, because each module declares its own
- one `shared` path for two declarations of a component

## Names and slots

A button, checkbox, radio button, link or menu item whose name comes from its content and that has a slot carries no label on GPUI. AccessKit then names it by the text nodes inside. A bare string in the slot becomes a `gpui::Text`, which reports itself.

The compiler cannot see text that the caller nests in other elements. A plain string there gives no name, and the generated `set_content` and `with_content` say so. Another role that takes its name from a slot diagnoses.

GPUI also rejects a capability or connection on a root that is a slot, since no element is drawn to carry it.

## Types with one text value

A type such as `'warm'` is a unit struct on GPUI, so it costs nothing to store or copy. Expressions read it as its text, and callers use `as_str()`. Flutter prints a `String`. [Authored fixture](../../packages/compiler/test/fixtures/authoring-literal/tone.proto.ts.txt) · [GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/literal_values/mod.rs)
