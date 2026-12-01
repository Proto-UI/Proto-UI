---
title: 'Adapter Guide'
description: 'How to evaluate, start and verify an Adapter: what it owns, six questions to answer first, a minimal validation plan, and the traps already hit.'
---

An Adapter runs a Prototype inside the runtime of its host. It does not interpret semantics: those belong to the Runtime and its Modules. An Adapter connects the host's inputs, lifecycle and capabilities, and projects the result back.

This page is about method: where a new Adapter starts, what must be answered before any code, and how to show that it is right. There are four official Adapters: [React](https://github.com/Proto-UI/Proto-UI/tree/main/packages/adapters/react), [Vue 3](https://github.com/Proto-UI/Proto-UI/tree/main/packages/adapters/vue), [Vue 2.6](https://github.com/Proto-UI/Proto-UI/tree/main/packages/adapters/vue2) and [Web Components](https://github.com/Proto-UI/Proto-UI/tree/main/packages/adapters/web-component). The skeleton they share lives in `@proto.ui/adapter-base` and is not a stable public SPI yet. Whether a new host becomes an official profile is a governed decision.

## Before you start

Read [Runtime Architecture](/en/build/runtime-architecture/) for `RuntimeSession` and the two lifecycle axes, [Host Caps](/en/build/host-caps/) for capability wiring, and [Compatibility](/en/reference/compatibility/) for how far the four official profiles are audited.

## What an Adapter owns

`RuntimeHost` is everything an Adapter hands to the Runtime, and it is small on purpose:

| Member | Responsibility |
| --- | --- |
| `getRawProps()` | Return the current raw Props snapshot |
| `commit(children, signal)` | Commit the template to the host, and call `signal.done()` once the host commit has completed |
| `schedule(task)` | Decide when lifecycle work runs |
| `onRuntimeReady(wiring)` | Attach host capabilities before `created` callbacks |
| `onUnmountBegin()` | Make events and observers ineffective without disposing Modules |

The four official Adapters are built from the same parts. `createAdapterHost` wraps `createRuntimeSession`. `createViewEpochOwner` provides `initialize`, `attachView`, `detachView` and `dispose`. `createCapsWiring().use(module, entries)` attaches capabilities by owning Module. The quickest way in is an existing entry point: `createReactAdapter`, `createVueAdapter`, `createVue2Adapter` or `AdaptToWebComponent`.

An Adapter does not decide what renders, when to update, or who owns state. An Adapter that has to understand a particular Prototype to work has let semantics leak into the translation layer.

## Six questions to answer first

### 1. Which host convention carries each of the five surfaces

A Prototype faces outward through five surfaces. For each one, check the host's documentation and its own components, then write down the choice and its reason.

| Surface | React | Vue 3 | Vue 2.6 | Web Components |
| --- | --- | --- | --- | --- |
| Inputs | Component props | Props and attrs | Declared props and `$attrs` | Attributes, or a direct push through `setElementProps` |
| Events | `onXxx` callback props | `emit` | `$emit`, and the `onXxx` listener too | A `CustomEvent` of the same name |
| Exposed state and methods | `getExposes()` on the ref | `getExposes()` through `expose` | The instance method `getExposes()` | `getExposes()` on the element |
| Context | `createContext` carrying the logical owner | `provide` / `inject` | `provide` / `inject` | The logical instance tree |
| Style | The `data-pui-style` attribute | Same | Same | Same |

A host's Adapter and its compiled target give an application one surface, so the application switches between them without changing its own code.

### 2. Which host signal ends the view, and which ends the instance

Proto UI keeps instance lifetime and view lifetime on two axes. Unmounting is not disposal, and an instance keeps its state while detached. A host usually offers one set of signals, so each host needs its own answer for which signal means "the view left" and which means "the instance ended".

| Host | View attach and detach | Instance end | Case that needs its own handling |
| --- | --- | --- | --- |
| React | A layout effect and its cleanup | One microtask after cleanup | StrictMode replays effects: the replay's `retain()` cancels the disposal |
| Vue 3 | `onMounted`, `onDeactivated`, `onActivated` | `onBeforeUnmount` | keep-alive: deactivation detaches the view only |
| Vue 2.6 | `mounted`, `deactivated`, `activated` | `beforeDestroy` | The same |
| Web Components | `connectedCallback`, `disconnectedCallback` | Still disconnected one microtask later | A DOM move disconnects and connects again; a document change goes through `adoptedCallback` |

### 3. When the host commit has completed

The Runtime owns render and commit. An Adapter only reports that the host side has finished. Only after `done()` does the Runtime dispatch `mounted` or `updated` and open events for the current epoch.

| Host | When `done()` is called |
| --- | --- |
| React | After triggering a render, in the layout effect that follows |
| Vue 3 | After changing reactive data, in `nextTick` following the flush |
| Vue 2.6 | After `$forceUpdate`, in `$nextTick` |
| Web Components | Synchronously, after patching the DOM |

### 4. How each Host Capability is realized

State for each one whether it is native, translated or emulated. Do not provide a capability you cannot honor: a Module sees its absence through `caps.has(...)` and reports it, which is more reliable than an implementation that only looks usable.

Record `provides.hostCaps` in a profile only after reviewed evidence exists. An entry that appears in neither `supports` nor `omits` is uncataloged, which means neither supported nor unsupported.

### 5. Whether public names meet the host

A host's carrier has members of its own, and a Prototype's author does not know them. This is the most common cross-host surprise; see the trap table below.

### 6. What shows that it is right

Evidence binds to a specific obligation, profile and host version range. A React test is no evidence for Qt.

## A probe and a production Adapter

Probe first, then discuss admission. The two deliver different things:

| | Probe | Production Adapter |
| --- | --- | --- |
| Question | Can this host carry it, and where does it stop | Which obligations are faithfully met |
| Scope | One or two Prototypes and one full interaction trace | A complete set of Modules and Host Capabilities |
| May skip | Packaging, documentation, CLI, most capabilities | Nothing inside its declared scope |
| Output | A host capability inventory, findings, and decisions to make | A reviewed `A-*` profile, executable lifecycle responsibilities, conformance evidence and a website demo |
| Promise | None. It is not published and not in the compatibility table | Every line of the profile is a guarantee |

The most valuable output of a probe is its table of findings. The compiler's probes for Flutter and Qt Quick work this way: one component replays one trace, and everything the host reveals is written down. See [the host probes](https://github.com/Proto-UI/Proto-UI/blob/main/internal/compiler/host-probes.md).

## A minimal validation plan

Start at the lowest layer that can observe each claim and work upward:

1. **A fake host.** The minimal host from the Runtime tests proves ordering and phase guards. It proves nothing about DOM event routing, framework lifecycle or target projection.
2. **One primitive Prototype.** Inputs arrive, an event leaves, exposed state can be read, and the view follows a host update.
3. **Lifecycle.** Detach the view and attach it again: the state is still there. Disposal is terminal: no callback or event is dispatched after it. Then run the case this host has of its own: React StrictMode, Vue keep-alive, a DOM move.
4. **Commit.** `mounted` and `updated` are dispatched only after the host commit completes, and an async completion from an old epoch cannot advance a new view.
5. **The shared conformance fixtures.** Each `*-conformance.ts` under `packages/adapters/base/test/fixtures/` takes a `mount` function. The four Adapters run the same assertions and differ only in how they mount.
6. **One compound Prototype.** Context crosses parts, and an owner's scope survives while its view is absent.
7. **A demo.** It consumes the public package exports and adds no page-private state.

```sh
corepack pnpm@10.32.1 vitest run packages/adapters/react/test/context.integration.test.ts
corepack pnpm@10.32.1 vitest run packages/adapters/react/test/lifecycle-strict-replay.test.ts
corepack pnpm@10.32.1 vitest run packages/adapters/vue/test/lifecycle-keep-alive.test.ts
corepack pnpm@10.32.1 vitest run packages/adapters/web-component/test/reconnect-move.test.ts
```

Full interactions across Adapters are in `packages/web-conformance/test/*.journey.test.ts`, where one journey runs once per Web Adapter.

## Traps already hit

| Trap | What it looked like | Current practice |
| --- | --- | --- |
| Treating unmount as disposal | Every unmount disposed the Modules, so a hidden component lost its state | A view detaches and attaches by epoch, and an instance is disposed only when the host really ends it |
| Treating disconnection as disposal | A custom element disconnects and connects again when it moves | Wait one microtask after disconnection, and keep the instance if it is connected again |
| StrictMode replay | React replays effects, and the cleanup looks like an unmount | Disposal is deferred by one microtask, and the replay can cancel it |
| `commit()` without `done()` | The epoch never completes: no `mounted`, no events | Every commit path ends in `done()`, an empty commit included |
| One host's scheduling written into Core | A Web Adapter's timing became a "cross-host guarantee" | Scheduling stays in `schedule`, and Core states order only |
| Host fields swallowing Props of the same name | The React Adapter drops `children`, `className` and `style` by default, and Vue drops `class` and `style`. A Prototype prop of that name receives nothing, with no notice | A clash with a host-reserved name needs at least a diagnostic. The compiler refuses it at compile time with `host-name` |
| Public names meeting the carrier | A custom element and a Vue 2 instance have members of their own, and a public method placed on them replaces one | Exposed state and methods stay behind `getExposes()`, and the carrier holds very few entries |
| Each event spelled its own way | React uses `onXxx`, Vue 2 delivers both ways, Web Components keep the name | Decide the spelling once from the host's convention and record it, not per Prototype |
| An absent capability taken for support | The capability was not wired and a call became a silent no-op | Absence must be visible to the Module and diagnosed |
| Support inferred from package dependencies | An Adapter depended on a Module package and was taken to support it | Only a reviewed relation in the profile counts |
| Patching a difference in the Prototype | A Prototype grew an "if this is Vue" branch | Fix the difference in the Adapter or the capability layer, and keep the Prototype host-neutral |
| A passing fake host taken as a passing host | The order was right and real DOM events were not routed | Verify at the lowest layer that can observe the claim, and add real-host evidence for a claim that crosses translation |
| The Adapter and the compiled target going separate ways | An Adapter exposes state through `getExposes()`, and compiled output puts it on the handle directly. The rule for releasing a custom element differs too | One surface per host. Today's differences are drift to close, not two valid choices |

## What can proceed, and what needs a decision

A bounded parity fix can start at any time, provided its Issue names the applicable `C-*`, `M-*`, `HC-*`, `A-*` and `T-*` entities, the profile and host version range, the behavior that must not change across Adapters, and the evidence to add.

A new Adapter takes this path:

1. Build a probe, and write the host capability inventory and the findings.
2. Propose honest support and omission candidates, with lifecycle and target ownership.
3. Hand maintainers the choices that existing rules do not answer: admission, ownership, public guarantees and compatibility.
4. After the decision, deliver the production work: the `A-*` profile, executable lifecycle responsibilities, conformance evidence and a demo, in one set of PRs.

[Contracts & Tests](/en/build/contracts-and-tests/) explains the layers of evidence, and [Contribute](/en/contribute/) shows where to pick a task.
