---
title: 'Compiler Guide'
desp: 'How the 0.4 Proto language compiler is built: the pipeline, how to write a pass or add a host, and the traps already hit'
description: 'How the 0.4 Proto language compiler is built: the pipeline, how to write a pass or add a host, and the traps already hit'
---

An Adapter already runs any valid Prototype at run time. The compiler has one reason to exist: remove the cost of that generality, so the output looks like the best handwritten component of its host. Output that still carries a general runtime is the Adapter built a second time.

The private **0.4** compiler turns the versioned Badge, controlled Toggle and async Tabs into React (TypeScript) and GPUI (Rust) components. Vue 3, Vue 2.6 and Web Components compile synchronous action segments. Both Vue targets also compile and run the authored Transition's owned timer. Development starts at the [compiler foundation](https://github.com/Proto-UI/Proto-UI/blob/main/internal/compiler/README.md).

Existing applications continue to use the [Runtime](/en/build/runtime-architecture/) and [Adapters](/en/build/adapter-guide/). The compiler is not an acceptance condition of the 0.3 release.

## The bar for output

Output approaches the best handwritten component of the host. This is the NATIVE criterion of contract `C-COMPILER-FOUNDATION-0001`:

- A capability the component does not reach costs nothing, in code or dependencies.
- A reached capability costs no more than an idiomatic handwritten version in retained size, allocations per interaction and host updates.
- Where the host already provides state, batching, derivation, Context, lifetime, events, composition or cancellation, the output uses it. Support code carries only what the host lacks, and each residue is recorded as translated or emulated with its reason.
- The source reads as handwritten: structured control flow and semantic names.

The criterion constrains how semantics are realized and never relaxes them. In the first comparison, on 2026-11-30, the generated React Toggle was 6,953 bytes minified and the equivalent handwritten component was 735. No single line caused the gap: every backend had implemented transactions, queues and rollback literally, beside the framework.

## Pipeline

```text
authored source → frontend / producer → semantic IR     declarations + behavior CFGs
                                          │  middle end: IR → IR passes, validated after each
                                          ▼
                                     realization forms   structured bodies, resolved segments, facts
                                          │  selection: reads the target description
                                          ▼
                                     printers            React / Vue / Web Components (TS AST), GPUI (Rust syn)
```

Three invariants hold the shape together:

- **Backends print.** A pass computes every fact a printer needs and records it as data. The GPUI generator runs in another process and another language, so a fact kept in a TypeScript object never reaches it.
- **A target is data plus a printer.** Adding a host means writing its description and its printer, not deriving the analyses again.
- **Domain constructs stay declared.** A controlled value, a rule or a hook reaches selection as itself. No pass recovers it from lowered code.

Executing the original prototype, embedding a dynamic JavaScript VM, interpreting Proto IR at run time and wrapping the existing Runtime or Adapter are not compilation fallbacks. A component name or a source path never selects a bespoke lowering.

## Writing a pass

Each pass is the Proto UI form of a familiar optimization. Answer four questions before you write one:

1. **Which runtime structure does it remove?** A draft, a signal queue, a rollback protocol, an extra subscription. A pass that cannot name one does not belong here; general speed is the work of bundlers, JavaScript engines and rustc.
2. **Which IR property does it rely on?** Today's rewrites rely on values being total and free of effects. A value that can fail must first teach them to keep its evaluation.
3. **Does the result change?** A pass may change how a result is produced, never the result. The contract's channel-level traces are the expectation.
4. **Who reads its output?** An analysis runs once, and each host reads the facts its model needs.

The engineering rules are few. IR in, IR out. The pipeline validates again after every pass that changed the IR, and a failure names the pass. Analyses stay apart from transforms. Each pass has a small before-and-after test.

### An example: turning a transaction into compile-time facts

The contract fixes what a segment lets others observe: its writes together, then its effects, or nothing when it fails. A literal implementation needs a draft, an effect queue and a rollback. `resolveSegment` decides at compile time where each of those happens:

1. A helper action joins the segment of its caller.
2. A write or an effect reached only on failing paths leaves the segment.
3. An effect that a write, a failure or another effect follows reads its operands where it stands and waits for the path's exit. A failure delivers none of them.
4. Writes use working copies when a later failure is possible or a group needs its operands prepared before publication.

For a terminal signal group, `post-commit` tells the printer to prepare payloads from the current working state, publish the fields and deliver signals in order. Vue 2.6, Vue 3 and Web Components print these groups. Both Vue targets also deliver task start and cancel effects from actions in that order. A segment outside the supported shapes returns a lowering diagnostic.

## Adding a host

1. **Describe the host as data.** The language is one axis: memory model, absence, failure, sum types, async model, naming and type system. The framework is the other: pull or push updates, its primitives for state, batching, derivation and lifetime, and its conventions for inputs, events, imperative access, ambient values, composition and styling. Mark each capability native, translated or emulated, and give the reason when it is not native.
2. **Take the surface from the host's own conventions.** Check the host's documentation and its own components for inputs, events and imperative access, and record the reason in the decision notes. A host's Adapter and its compiled target present one surface.
3. **Write the printer.** A host table, a component shell and four terms: read a field, publish it, whether a write notifies the host, and deliver a signal. Analyses, structuring, segment resolution and the value and statement printers are shared.
4. **Replay the same trace.** `packages/compiler/test/fixtures/ledger-trace.json` states 19 steps and what each must let you observe. Every host replays it and must match it exactly.
5. **Refuse what is not covered, and say why.** A new host gets no second general lowering. Each extension of segment resolution then widens every such host at once.
6. **Let the host's tools judge.** The host's own formatter and analyzer accept or reject the output.

The Vue 3, Vue 2.6 and Web Components printers are 291, 286 and 475 lines today. Outside the target set, Flutter (Dart) and Qt Quick (QML) each have a probe, with printers of 235 and 211 lines and no change to any analysis. A probe checks that the forms carry another language and another update model; the CLI cannot select it yet.

## Traps already hit

| Trap | What it looked like | Current practice |
| --- | --- | --- |
| Mechanism in the contract | The contract named a write set, a reentry queue and a rollback, so every backend built them literally beside the framework | The contract states observable results, and the implementation picks the cheapest faithful realization |
| Analysis in every backend | Four JavaScript targets converged on one store-and-queue runtime behind a framework shell | Analyses live in shared passes and backends print |
| Editing one backend's output by hand | One host improved, the others stayed, and each needed the same analysis again | An improvement is a pass and reaches every host |
| Two implementations agreeing on a wrong answer | With differential tests alone, the optimized and reference lowerings can fail in the same place | The trace states its expectation on its own, and every host must match it |
| Silent fallback | A body that failed to structure fell back to the block form, and the output got worse unnoticed | A test holds that every non-suspending behavior structures, and a refused segment carries its reason |
| Output drift during a refactor | A change to a shared layer also changed what was printed | During a refactor, compare the output of every fixture byte for byte |
| Public names meet the host's carrier | `prefix` belongs to every element, `activate` is a lifecycle method of Flutter's `State`, and `state`, `enabled` and `update` belong to every Qt `Item` | Each host refuses the name with a `host-name` diagnostic today. The lasting answer is a reserved-name list in the description, or a handle object on every host that has a carrier |
| A controlled value is three declarations | The input, the actual value and the change request are unrelated in the IR, so Vue's `v-model` and QML's single property cannot be derived | Declare the group as one construct in the IR, and never recover it from names |
| Event spelling is a host fact | Vue 2 matches a name exactly and a DOM template lowercases the listener. Web Components preserve the declared `CustomEvent` type | The description states the spelling and the printer reads it |
| When state can be read | React hands state to a render only, so a listener and a second action in the same tick read the old value | React also keeps a record of published values; a host that reads state where it was written needs none |
| Disconnection during a move | The platform reports a disconnect even during a synchronous move | At the microtask checkpoint, the Adapter and compiled synchronous elements retain reconnected instances and retire elements still disconnected. Later insertion starts a fresh instance |
| A host without a batch | Qt Quick notifies bindings on every property write, so a handler can run between two writes of one commit | Undecided: one record property, or an authorized bounded degradation |
| The view is Web vocabulary | Tags and class tokens mean nothing to Flutter, Qt or GPUI | A tag maps to a host widget at compile time, and the application's theme gives tokens their meaning |
| An engine is not its language | In Qt 6.12's QML engine, a `finally` block that a `return` entered ends early once a `try`/`catch` has run inside it | Shared support avoids that shape, and the same language on another engine still replays the trace |
| Validating twice | TypeScript types vanish at run time, so the output validates each input; Dart's types are sound, so it validates nothing | Validation is a per-host decision, not part of the semantics |
| Inlining by guessed speed | With no speed model, inlining by call count duplicated a seventeen-node helper | Inlining is a reading rule: at most six value nodes. Speed belongs to downstream tools |
| Printer progress in the host description | The description recorded what a printer could already consume | A description holds host facts only, and a printer names the forms it wants when it calls the middle end |

## Where it stands

| Target | Status |
| --- | --- |
| React | Badge, Toggle and Tabs run in Chromium. A component whose actions are all synchronous prints on React's own state; the rest keep the general lowering |
| GPUI | The same source and IR, with native paint, pointer input and a file-backed loader |
| Vue 3 | Partial: synchronous segments, `defineComponent` with a render function |
| Vue 2.6 | Partial: synchronous segments, Options API |
| Web Components | Partial: synchronous segments, a custom element class with no framework |
| Flutter, Qt Quick | Probes: the ledger replays the same trace, and the CLI cannot select them yet |

Async Tabs binds `authoring.load-tab` explicitly for each target: React uses a loopback HTTP loader, and GPUI reads local files. Its consumer tests cover keyed child retention, Context reads after resumption, business errors, cancellation and supersession.

Vue 3 and Vue 2.6 run synchronous creation actions through the native mounted hook in registration order. Each action commits before the next runs. Their bounded task lowering supports typed awaits and state publication. Vue 3 and Vue 2.6 print Context as their own `provide` and `inject`. React host state prints Context with React's own `createContext`, and a consumer's actions read what its provider last published before React renders. Web Components passes Context through the community `context-request` event protocol. A task reads Context again at each resume, as it reads state. Web Components prints the same segments, creation actions and owned tasks in a custom element, and builds each keyed child component with its own constructor. The official portable library retains all five target obligations. An application-specific extern can declare a subset, with a diagnostic when its target binding is missing.

```sh
node packages/compiler/src/cli-entry.mjs --status
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/readonly-badge.proto.ts.txt --target react --name AuthoringBadge --out AuthoringBadge.ts
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/readonly-badge.proto.ts.txt --target web-components --name AuthoringBadge --out AuthoringBadge.element.ts
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/controlled-toggle.proto.ts.txt --target gpui --name ControlledToggle --out controlled_toggle.rs
node packages/compiler/src/cli-entry.mjs lint path/to/component.proto.ts --target react --json
```

`--target` accepts `react`, `gpui`, `vue3`, `vue2` and `web-components`. `compile` finds the nearest `tsconfig.json` from the input file's directory upward, or takes `--project <path>`. In a `lint` report `analysisComplete` is still `false`; `sourceValid` is `false` for a proven violation and `null` otherwise. Exit status `1` means invalid source, and `2` means incomplete analysis or an unavailable target.

## Authoring and execution

Proto uses valid TypeScript syntax and compiler infrastructure while defining its own portable value, phase, ownership and effect rules. Passing the TypeScript type checker does not establish Proto conformance. Schema, initialization, reactive computation, actions and lifecycle are explicit regions. Existing `.proto.ts` files migrate through planned 0.4 work and never silently acquire the new semantics.

Reactive dependencies are determined at compile time. Where an exact proof is unavailable, the compiler may safely widen the dependency set of a pure computation; a program it cannot model is rejected with a diagnostic. Widening never causes an extra event, request or other effect.

A read inside an action sees that action's own writes, and derived values follow the same rule. A synchronous segment publishes state at the action boundary. Each `await` ends the current segment, and execution resumes in a new one. A failure discards only the unpublished writes and queued effects of the current segment; committed state and external effects that already happened are not undone.

Async tasks have an owner, cancellation and stale-result rules. Context values and provider identity are both reactive. Only explicitly exposed state and actions become host API, and a typed readonly projection of state lets the host compose appearance.

## Source of truth

The compiler owes no compatibility to the old parser, API, generated code or tests. The spec catalog defines its behavior:

- [C-COMPILER-FOUNDATION-0001](https://github.com/Proto-UI/Proto-UI/blob/main/spec/contracts/C-COMPILER-FOUNDATION-0001.yaml): the language and execution contract.
- [D-COMPILER-FOUNDATION-0001](https://github.com/Proto-UI/Proto-UI/blob/main/spec/decisions/D-COMPILER-FOUNDATION-0001.yaml): architecture and engineering decisions. Its [notes](https://github.com/Proto-UI/Proto-UI/blob/main/spec/decisions/D-COMPILER-FOUNDATION-0001.md) record the reason for each choice.
- [T-COMPILER-FOUNDATION-0001](https://github.com/Proto-UI/Proto-UI/blob/main/spec/tests/T-COMPILER-FOUNDATION-0001.yaml): the semantic scenarios to observe and the implementation evidence still missing.

These entities are draft: implementation and verification are incomplete, and the direction is settled. The pass list, the target descriptions and what the probes found are in [the middle end](https://github.com/Proto-UI/Proto-UI/blob/main/internal/compiler/middle-end.md) and [the host probes](https://github.com/Proto-UI/Proto-UI/blob/main/internal/compiler/host-probes.md).

## Existing compiler consumers

The old private compiler is retired. The retirement change has [`67fd94f58372cf35fa929f24ef731416b5817e31`](https://github.com/Proto-UI/Proto-UI/tree/67fd94f58372cf35fa929f24ef731416b5817e31) as its direct baseline, which still contains the old compiler. An application built with the old compiler keeps its own verified earlier pin until it has migrated.

Past that boundary the old exports such as `compileFile`, `writeCompilation` and `formatCompilerDiagnostics` are gone, and an existing import can fail before it calls a compiler function. An application can move the affected components to the Runtime and Adapter path, or wait for the compiler capability it needs. The compiler never falls back to an Adapter and never reads old source as the new language.
