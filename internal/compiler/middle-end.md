# Compiler middle end: passes and target descriptions

Generated output approaches the best handwritten host component through target-independent passes, not through work repeated in each backend. This page projects the `IR` and `NATIVE` criteria of the [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) into a pipeline, a pass list and a target model.

## Scope & Limits

- The contract owns the obligations. This page owns the engineering shape and adds no language rule.
- The middle end is not implemented. Each backend still runs its own analysis and emits the general store-and-queue lowering.
- That general lowering is the unoptimized reference for differential tests until the Adapter authoring runtime replaces it. Then the backends drop it.

## Pipeline

```text
authored source -> frontend / producer -> semantic IR      declarations + behavior CFGs
                                              |  middle end: IR -> IR passes, validated after each
                                              v
                                         realization IR    structured, resolved, with a capability manifest
                                              |  selection: reads the target description
                                              v
                                         printers          React, Vue, Web Components (TS AST), GPUI (Rust syn)
```

Three invariants hold the shape together.

- **Backends print.** A pass records every fact a printer needs in the IR. The GPUI generator runs in another process and language, so a fact kept in a TypeScript object never reaches it.
- **A target is data plus a printer.** Adding a host means writing its description and its printer, not deriving the analyses again.
- **Domain constructs stay declared.** A controlled value, a rule or a hook reaches selection as itself. Passes never recover it from lowered code.

## Passes

Each pass is the Proto UI form of a familiar optimization. The middle four turn transaction semantics into compile-time facts.

| Pass | Work | Classic counterpart | Removes |
| --- | --- | --- | --- |
| Behavior inlining and folding | Identity projections, call chains, constant tokens | Inlining, constant folding | Wrapper functions |
| CFG simplification and structuring | Recover `if`, `match` and early return | simplifycfg, structurizer | Labeled blocks, one function per block |
| Dead capability elimination | Unreached behaviors, state, signals, types | DCE | Anything unused |
| Write-set scalarization | Pending writes become SSA values with one commit per segment | mem2reg, store-to-load forwarding | Runtime drafts |
| Effect scheduling | Staged effects become ordered slots; sink the commit above an effect when nothing later fails or writes | Code sinking | Signal queues |
| Failure-path analysis | Find segments that can fail; they leave before the commit | nounwind analysis | Rollback protocol |
| Reentry analysis | Find actions that can be re-entered with effects undelivered | Escape analysis | Deferral queues |
| Dependency analysis | Exact read set of each derivation, projection and view binding | Use-def dataflow | Extra subscriptions, full refreshes |
| View partitioning | Hoist static subtrees; fold token choice over a finite domain into a table | LICM, partial evaluation | Per-render class joins, token lookup by string |
| Ownership and lifetime analysis | Resources that outlive a segment; last use of each value | Liveness, ownership analysis | Unneeded lifecycle hooks, clones in Rust |
| Task structuring | Rebuild await-segmented CFGs as structured async bodies | Coroutine lowering, reversed | One function per continuation |

Every analysis runs once. A target reads the facts its model needs: Vue turns dependency sets into `computed`, Web Components into per-binding updates, and React ignores most of them. Only Rust reads last-use facts.

## Target descriptions

A description is data on two axes.

| Axis | Fields |
| --- | --- |
| Language | Memory model (GC or ownership), absence (`undefined` or `Option`), failure (union or `Result`), sum types, async model, naming convention, structural or nominal types |
| Framework | Update model (pull or push), primitives for state, batching, derivation and lifetime, conventions for inputs, events, imperative access, ambient values, composition and styling, instance identity and retention |

Selection picks one realization per reached capability and records it as native, translated or emulated.

| Capability | React | Vue 3 | Vue 2 | Web Components | GPUI |
| --- | --- | --- | --- | --- | --- |
| Local state | `useState` | `shallowRef` | `data` | Private field, targeted update | Struct field, `notify` |
| Derivation | Expression in render | `computed` | `computed` | Recompute at commit | Expression in `render` |
| Atomic publication | Automatic batching | Scheduler | Scheduler | One patch call | One `notify` |
| Outgoing event | Callback prop | `emits` | `$emit` | `CustomEvent` | `EventEmitter` |
| Controlled value | `value`, `defaultValue`, `onChange` | `v-model` | `model` option | Property and event | Builder and subscription |
| Imperative action | `useImperativeHandle` | `expose` | Methods | Element methods | `Entity::update` |
| Context | `createContext` | `provide`, `inject` | `provide`, `inject` | Event protocol (emulated) | Explicit scope (emulated) |
| Owned task | `AbortController` | Same, with `onScopeDispose` | Same | Same, with `disconnectedCallback` | Held `Task`, cancelled on drop |
| Absence | `undefined` | `undefined` | `undefined` | Missing attribute | `Option<T>` |

A host version that cannot provide a behavior declares a bounded degradation in its profile. The output carries no detection code for it.

## Correctness

- Each pass maps valid IR to valid IR, and the pipeline validates after every pass.
- The contract's channel-level traces are the expected results. A pass may change how a result is produced, never the result.
- Differential runs compare the optimized output with the reference lowering on the same traces.
- Each target keeps a handwritten component per real family. Tests report retained size, allocations per interaction and host update count beside it.

## Sequence

1. Pass manager, target descriptions and the capability manifest. The analyses now repeated in each backend move here.
2. Normalization and structuring passes. They keep the semantic IR shape, so every backend benefits at once.
3. Realization IR with write-set scalarization and effect scheduling, and the React printer for it.
4. The GPUI printer. Vue and Web Components printers start from the realization IR.
