# Anatomy parts on GPUI

How GPUI registers, orders and looks up the parts of an anatomy family.

## Scope & Limits

This page covers the GPUI target only. [Library coverage](library-coverage.md) covers the Web targets, Flutter and the official parts.

On GPUI, a part whose role nothing in its module looks up needs no registration, so the claim prints nothing. ScrollArea parts, the Switch thumb and the Checkbox and Tabs indicators compile this way. [Authoring, IR and GPUI tests](../../packages/compiler/test/anatomy.node-test.mjs)

## Order and timing

Where a role is looked up, the root owns one GPUI entity with that role's parts.

- The order is tree order. A part takes its place when a window draws it, in plain, cached, list or deferred content. Windows follow in the order in which they first drew a part.
- A part that hides itself stays in the order. A part below a hidden ancestor leaves it.
- States follow each commit without a new frame.
- An observer or created hook that looks up parts runs after the next frame of its view. In a part, one that emits an event waits too, because the listener can look up parts. The hooks authored after it wait with it.
- Subscribers hear of a change after those hooks, so they read what the hooks wrote. The first frame announces one.
- A failed lookup ends the action as `Failed`, before it publishes anything.

[Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/ordered_parts/mod.rs)

## Limits

What GPUI cannot show, or does later than the Web:

- GPUI does not show where the cached views are that a frame reused. If a part in that frame is new, moved or out of order, the next frame draws all parts, and the old order stands until then.
- A part that moves without any drawn part changing its bounds or order keeps its old place until a frame shows it.
- If two inputs change before a frame, a waiting hook runs once, with the last values. While its view is not drawn, it does not run.
- A child that is not a part can emit from an observer before the frame. A listener that looks up parts then reads the old order.

## Private and shared families

A family is private to its module unless `emitGpui` gets a `shared` path to the module that `emitGpuiDeclaration` prints. A private family does not see parts of other modules, even when its own lookup compiles. Every module that takes part has to get the same path. GPUI reports `host-lowering` at the source of:

- a lookup in a private family without both the root and the role in its module
- a lookup outside an action or task
- a call on another part, or `focusSelf`
- a structured state in a shared family
- a `shared` path for a Context key, or one path for two families of a component
