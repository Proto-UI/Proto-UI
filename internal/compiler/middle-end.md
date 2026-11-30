# Compiler middle end: passes and target descriptions

Generated output approaches the best handwritten host component through target-independent passes, not through work repeated in each backend. This page projects the `IR` and `NATIVE` criteria of the [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) into a pipeline, a pass list and a target model. The [decision notes](../../spec/decisions/D-COMPILER-FOUNDATION-0001.md) record why.

## Scope & Limits

- The contract owns the obligations. This page owns the engineering shape and adds no language rule.
- `packages/compiler/src/middle` holds the pass manager, the normalization passes, structuring, the reachability and read/write analysis, and the target descriptions. Every other pass in the table is planned.
- The implemented passes change how output reads. Every backend still emits the store-and-queue support runtime, so shipped size barely moves until write-set scalarization and effect scheduling exist.
- Structured bodies and inline expressions are side tables of `lower()`, and only the React printer reads them. They join the wire format when the Rust generator consumes them.
- No selection code reads `TARGETS` yet. A test checks that the table is complete; each entry stays a claim until a printer realizes it.
- The reference lowering runs no pass. It is the unoptimized reference for differential tests until the Adapter authoring runtime replaces it. Then the backends drop it.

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

| Pass | Work | Classic counterpart | Removes | State |
| --- | --- | --- | --- | --- |
| Behavior inlining and folding | Identity projections, call chains, constant tokens | Inlining, constant folding | Wrapper functions | Runs for expression behaviors |
| CFG simplification and structuring | Recover `if`, `match` and early return | simplifycfg, structurizer | Labeled blocks, one function per block | Runs |
| Dead capability elimination | Unreached behaviors, state, signals, types | DCE | Anything unused | Runs for behaviors |
| Write-set scalarization | Pending writes become SSA values with one commit per segment | mem2reg, store-to-load forwarding | Runtime drafts | Planned |
| Effect scheduling | Staged effects become ordered slots; sink the commit above an effect when nothing later fails or writes | Code sinking | Signal queues | Planned |
| Failure-path analysis | Find segments that can fail; they leave before the commit | nounwind analysis | Rollback protocol | Planned |
| Reentry analysis | Find actions that can be re-entered with effects undelivered | Escape analysis | Deferral queues | Planned |
| Dependency analysis | Exact read set of each derivation, projection and view binding | Use-def dataflow | Extra subscriptions, full refreshes | Read sets run; no printer subscribes by them |
| View partitioning | Hoist static subtrees; fold token choice over a finite domain into a table | LICM, partial evaluation | Per-render class joins, token lookup by string | Planned |
| Ownership and lifetime analysis | Resources that outlive a segment; last use of each value | Liveness, ownership analysis | Unneeded lifecycle hooks, clones in Rust | Planned |
| Task structuring | Rebuild await-segmented CFGs as structured async bodies | Coroutine lowering, reversed | One function per continuation | Planned |

Every analysis runs once. A target reads the facts its model needs: Vue turns dependency sets into `computed`, Web Components into per-binding updates, and React ignores most of them. Only Rust reads last-use facts.

### What runs today

`lower(ir, target)` validates the authored IR and runs the passes below in order. It validates again after each pass that changed the IR; a failure there is a compiler defect and names the pass.

| Pass name | Rule |
| --- | --- |
| `inline-expression-calls` | A call to a pure or init behavior whose body is one short returned expression becomes that expression. An argument the body uses twice must be an atom. An initializer inlines only into an initializer. |
| `simplify-control-flow` | Fold `not` over a literal and a branch on a literal, drop unreached blocks, and merge a block into its only predecessor. A segment ends at an await and never at a jump, so merging keeps every commit boundary. |
| `drop-unreached-behaviors` | Keep what view bindings, field initializers, projections, actions, provides, the created hook and tasks reach. |

Structuring then derives two facts per behavior, for a target whose printer accepts them.

- **Structured body.** `if`, presence, `match` and early return recovered from the CFG, without the copies that only crossed a block. A behavior that suspends keeps the block form until task structuring exists.
- **Inline expression.** A pure behavior of one short expression prints at its uses and gets no declaration.

Authored source is structured and has no loops, so recovery is expected to succeed for every behavior that does not suspend. A behavior whose control does not nest would fall back to the block form without any signal in the output. The middle-end test therefore fails when a non-suspending behavior of its fixtures stops structuring.

"Short" means at most six value nodes, for both the pass and the fact. It is a reading rule and has no speed model behind it: people repeat a short expression and name a long one, so an author's longer helper keeps its name however often it is called. Bundlers, JavaScript engines and rustc inline for speed after the compiler.

These rewrites rely on one IR property: every value is total and free of effects, because the validator rejects a failing pure behavior. A value that can fail must first teach them to keep its evaluation.

`lower` also returns one analysis per component body, taken from the IR it returns.

| Fact | Meaning |
| --- | --- |
| Reached behaviors | What execution reaches from the view, field initializers, projections, actions, provides and the created hook. A declared task counts once a reached behavior starts it. |
| Reads | The props, Context values, state and captures a behavior reads, itself and through its callees. |
| Writes, emits, schedules tasks | Whether a behavior does so, itself or through a callee, and which fields and signals the body writes and emits at all. |

The React printer takes parameter lists and instance storage from these facts. The Rust generator runs in another process and still derives the same facts in its own checker.

## Target descriptions

A description is data on two axes.

| Axis | Fields |
| --- | --- |
| Language | Memory model (GC or ownership), absence (`undefined` or `Option`), failure (union or `Result`), sum types, async model, naming convention, structural or nominal types |
| Framework | Update model (pull or push), primitives for state, batching, derivation and lifetime, conventions for inputs, events, imperative access, ambient values, composition and styling, instance identity and retention |

Selection picks one realization per reached capability and records it as native, translated or emulated. `TARGETS` in `packages/compiler/src/middle/target.ts` is the canonical data, and anything that is not native carries its reason there. The table is its reader view.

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

A description holds host facts only. A printer names the realization forms it consumes when it calls `lower`, so the middle end derives structured bodies for the React printer and for no target that cannot print them yet.

## Correctness

- Each pass maps valid IR to valid IR, and the pipeline validates after every pass.
- The contract's channel-level traces are the expected results. A pass may change how a result is produced, never the result.
- `test/middle-end.node-test.mjs` renders the optimized output and the reference lowering from the same inputs and compares the markup. The behavior suites drive actions, tasks and Context against the optimized output.
- A pass that changes how a segment commits needs more: the same action traces run against both lowerings. That harness arrives with write-set scalarization.

## Order of work

1. **Done.** Pass manager, target descriptions, normalization and structuring. They keep the semantic IR shape, so the Rust generator consumes the normalized IR unchanged and React prints structured bodies.
2. **Done for React.** Reachability with read, write and effect sets comes from the middle end. The Rust generator drops its own derivation once the facts travel on the wire.
3. **Next.** Realization IR with write-set scalarization and effect scheduling, and the React printer on host state. Each target gains a handwritten component per real family, and tests report retained size, allocations per interaction and host update count beside it.
4. The GPUI printer reads realization facts from the wire. Vue and Web Components printers start from the realization IR.
