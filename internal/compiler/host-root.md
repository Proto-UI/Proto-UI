# Where a component's root goes

A part with a style rule or an accessible role returns the element that carries it, such as `renderer.el('div', {}, [renderer.slot()])`. React and Vue diagnose a rule or role on a bare `renderer.slot()`, because they have no element to put it on. A part that only passes content through may return the slot.

A **plain root** is a returned `div` or `span` without style, `disabled` or `tabIndex`. It adds nothing to an element that the host already has.

| Host | Plain root | Any other root |
| --- | --- | --- |
| Runtime Adapters | The host root, whatever the plain root contains | Drawn inside the host root |
| Compiled React and Vue | Drawn as the component's root | Drawn as the component's root |
| Compiled Web Components | The custom element, if the root holds only slots or nothing | Drawn as a child of the custom element |

The runtime Adapters put rules on the host root, so flex, grid and gap reach the children. Its tag comes from the Adapter's `rootTag` option, `div` by default.

## The custom element as the root

The caller already placed the custom element, so a second element inside it would stop the layout from reaching the children. Rules, role, attributes and listeners go on the custom element. When it retires, it withdraws them and returns the caller's own classes and attributes.

The Adapter gives its host root a block display unless a class sets another one. The custom element does the same. A pass-through component, which returns a slot without any rule, role, attribute, event, input or handle, prints no support code and stays inline.

These plain roots stay a child of the custom element:

- The root of an overlay, positioned, window or presence component. It leaves the place of its owner, draws its own rows or withholds its content.
- An empty root without any rule, role, attribute, event, input or handle. Such a component prints no support code. A class that a caller puts on its element does not reach the child.
- A root with nodes of its own, such as text or a composed part. The custom element would hold those nodes beside the caller's, and the output does not track which ones belong to the caller.

The last case is a known gap. The Adapter puts the rules on the host there too, so the compiled layout can differ.

## In the compiler

A target sets `hostRoot` when its component is already an element in the document. `BodyAnalysis.hostRoot` then states whether the authored root stands for that element. Lowering uses the slot root path for it.

[Rule](../../packages/compiler/src/middle.ts) · [Bridge test](../../packages/compiler/test/adapter-as-hook-bridge.node-test.mjs) · [Web Components test](../../packages/compiler/test/wc-host-root.node-test.mjs) · [Card layout in Chromium](../../packages/compiler/test/root-layout-hosts.node-test.mjs)
