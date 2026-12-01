---
title: 'Portability Traps for Prototypes'
description: 'Problems a prototype shows only on another host: names, controlled values, update timing, instance lifetime and view vocabulary, and what an author can do.'
---

One prototype is run by an Adapter at run time and translated into host code by the compiler. None of the problems below is a semantic mistake: the prototype works on one host and fails on the next. They come from putting the same components on React, Vue 3, Vue 2.6, Web Components, GPUI, Flutter and Qt Quick.

## Names meet the host

A host's component carrier has members of its own, and each host's are different.

### Props

| Host | Names already taken | Result |
| --- | --- | --- |
| React Adapter | `children`, `className`, `style` | The Adapter leaves them to the host by default, and the prototype receives nothing |
| Vue Adapter | `class`, `style` | The same |
| React and Vue Adapters | An `onXxx` whose value is a function | Taken as an event callback and kept out of Props |
| Vue compiled target | `key`, `ref`, `class`, `style`, `is`, `slot` | Compilation is refused with `host-name` |
| Web Components compiled target | Any member of `HTMLElement`, such as `title`, `hidden`, `id`, `prefix` | Compilation is refused with `host-name` |

Keep prop names clear of the host's attribute names. When an input really is a host attribute, leave it to the host and do not declare a prop of the same name.

### Exposed state and methods

An Adapter keeps them behind `getExposes()`, so they never meet the carrier. A compiled target puts them on the handle or on the component, where the host's own members come first: `activate` is a lifecycle method of Flutter's `State`, `state`, `enabled` and `update` belong to every Qt `Item`, and `focus`, `click` and `remove` belong to every HTML element.

Existing public names need no change for this. The translation layer reports a clash, and one naming rule will settle them together. For a new public name, check these hosts first, and prefer a word from the domain over a lifecycle word or a general verb.

### Events

React uses an `onXxx` callback, Vue 2 uses kebab-case, and Web Components dispatch a `CustomEvent` with the declared name, preserving its case. Use camelCase for portable event names and avoid pairs that normalize to the same spelling on a target. In Vue 2, `valueChange` and `value-change` both become `value-change`.

## A controlled value comes as a group

A controlled value has three parts: the input `value`, the initial `defaultValue` and the change request `valueChange`. Base prototypes all follow that stem: `open` / `defaultOpen` / `openChange`, and `checked` / `defaultChecked` / `checkedChange`.

A translation layer has to recognize the group as one thing to produce the host's idiom: controlled props in React, `v-model` in Vue, and a single property in QML. If the names do not form a group, or the exposed actual value takes another name, the layer cannot recognize it.

## A State change is not a render

A change to Props, State or Context does not render implicitly. Let Rule and Feedback carry appearance that follows state, and call `run.update()` when the template really has to render again.

The Runtime owns render and commit, and each host only reports that its side of the commit has completed. So "it happens to refresh on this host" is no ground to rely on: state the update you want.

## Unmount is not disposal

While detached, an instance keeps its State, its resolved Props and its registered callbacks, and one instance can mount many times. Do not assume state resets when a component is hidden, and do not put instance cleanup in unmount.

Resources of a view are released per mount: DOM listeners, observers, positioning sessions. State and logical identity belong to the instance and stay until disposal. Each host signals that boundary differently; see the [Adapter Guide](/en/build/adapter-guide/#2-which-host-signal-ends-the-view-and-which-ends-the-instance).

## Keep the view free of the Web

Tags and class tokens are Web vocabulary. A non-DOM host maps a tag to a widget of its own, and the application's theme gives tokens their meaning. Whatever depends on a specific DOM structure, a CSS selector or a browser event detail does not hold on GPUI, Flutter or Qt.

Write appearance as tokens and Rules, and interaction as semantic events such as `press.commit`, not raw DOM events.

## Fix a difference in the translation layer

Stop when a prototype grows an "if this is Vue" branch. A difference between hosts belongs to the Adapter or the capability layer: fix it there, or record it as an omission. A special case in the prototype hides the difference and lets the next host hit it again.

## Verify on another host before delivery

- Switch the runtime in the website demo, and look at one pull host and one push host at least, such as React and Web Components.
- For a compound prototype, check that an owner's Context scope survives while its view is absent.
- Walk through both the controlled and the uncontrolled use: when the owner does not accept a request, the view keeps the old value.
- Once the source is on the 0.4 authoring surface, run `compile --target` for every target. A refusal names the clash or the construct that is not covered yet.

The item-by-item check is the [Prototype Author Checklist](/en/build/prototypes/checklist/). The [Build overview](/en/build/#five-kinds-of-trap-that-keep-returning) shows the same traps from the translation side.
