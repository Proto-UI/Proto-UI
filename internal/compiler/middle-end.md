# Compiler middle end: passes and target descriptions

Generated output approaches the best handwritten host component through target-independent passes, not through work repeated in each backend. This page projects the `IR` and `NATIVE` criteria of the [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) into a pipeline, a pass list and a target model. The [decision notes](../../spec/decisions/D-COMPILER-FOUNDATION-0001.md) record why.

## Scope & Limits

- The contract owns the obligations. This page owns the engineering shape and adds no language rule.
- `packages/compiler/src/middle.ts` holds the pass manager, normalization, structuring, the reachability and read/write analysis, segment resolution and the target descriptions. Passes marked planned in the table do not exist.
- Segment resolution covers any order of writes, effects and failures on a path. Vue 2, Vue 3 and Web Components prepare group payloads, publish writes and deliver signals in order.
- Vue 2 and Vue 3 deliver task start and cancel effects from actions. Their task blocks await typed externs and publish fields through the native host setters. React does the same on host state, where it also prints a group of ordered signals and a created hook. GPUI uses its general lowering for task scheduling.
- Vue 3, Vue 2.6 and Web Components print synchronous actions from resolved segments. Each target reports a reason when it cannot lower a segment. Web Components maps no attribute to an input.
- All five printers read structured bodies, inline expressions and resolved segments. GPUI sends them to Rust with per-body facts and reentry decisions in wire version 1.
- Every TypeScript host still dispatches through the shared action queue, reads inputs through a lease and validates them at run time. Each of those is a separate decision.
- A run-time error names the component and binding, such as `AsyncTabPanel.appearance`, an extern result or a Context key. No shipped string holds a source position. `ActionFailure` still carries its source span for the failure surface.
- `src/probes` prints Flutter and Qt Quick from the same forms. They are [host probes](host-probes.md), not targets.
- Printers read event spelling and handle placement from `TARGETS`. Controlled prop-signal pairs in `ComponentIR.controlled` drive Vue 3 `v-model` (`update:<prop>`) and Vue 2's `model` option without guessing from names.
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
| Write-set scalarization | Pending writes become SSA values with one commit per segment | mem2reg, store-to-load forwarding | Runtime drafts | Runs for synchronous segments |
| Effect scheduling | Prepare effect operands, publish the pending writes and deliver effects in order | Code sinking | Signal queues | Runs for synchronous segments, including deferred groups within a copy budget |
| Failure-path analysis | Find segments that can fail; they leave before the commit | nounwind analysis | Rollback protocol | Runs for synchronous segments |
| Reentry analysis | Identify entries that may call the host | Escape analysis | Deferral queues | TypeScript and GPUI run safe segments directly and defer calls during effect delivery |
| Dependency analysis | Exact read set of each derivation, projection and view binding | Use-def dataflow | Extra subscriptions, full refreshes | Read sets run; no printer subscribes by them |
| View partitioning | Hoist static subtrees; fold token choice over a finite domain into a table | LICM, partial evaluation | Per-render class joins, token lookup by string | Planned |
| Ownership and lifetime analysis | Resources that outlive a segment; last use of each value | Liveness, ownership analysis | Unneeded lifecycle hooks, clones in Rust | Planned |
| Task structuring | Rebuild await-segmented CFGs as structured async bodies | Coroutine lowering, reversed | One function per continuation | `planTask` plans splits and carried locals; structured bodies are planned |

Every analysis runs once. A target reads the facts its model needs. A custom element uses read sets to decide which write schedules a patch. Vue tracks its own reads and React reruns the render, so both ignore them. Only Rust reads last-use facts.

### What runs today

`lower(ir, target)` validates the authored IR and runs the passes below in order. It validates again after each pass that changed the IR; a failure there is a compiler defect and names the pass.

| Pass name | Rule |
| --- | --- |
| `inline-expression-calls` | A call to a pure or init behavior whose body is one short returned expression becomes that expression. An argument the body uses twice must be an atom. An initializer inlines only into an initializer. |
| `simplify-control-flow` | Fold `not` over a literal and a branch on a literal, drop unreached blocks, and merge a block into its only predecessor. A segment ends at an await and never at a jump, so merging keeps every commit boundary. |
| `drop-unreached-behaviors` | Keep what view bindings, field initializers, projections, actions, provides, the created hook and tasks reach. |

Structuring then derives two facts per behavior, for a target whose printer accepts them.

- **Structured body.** `if`, presence, `match` and early return recovered from the CFG, without the copies that only crossed a block.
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
| Task plan | A task's `if` and `match` statements that hold an await, and the locals each await's continuation reads. React, Vue 3, Vue 2.6 and Web Components print a closure per await and join; GPUI a method per segment taking the carried locals. |

The TypeScript and Rust printers use these facts to choose behavior parameters and instance storage.

### Resolved segments

The contract fixes what a segment lets others observe: its writes together, then its effects, or nothing when it fails. `resolveSegment` decides at compile time where each of those happens, so a printer needs no draft, no effect queue and no rollback. It works on the structured body of an action entry in five steps.

1. **Join helpers.** A helper an action invokes shares its segment, so its statements join the caller's. A helper that returns early is joined only at the caller's end.
2. **Drop what a failure discards.** A write or an effect that only failing paths follow is never published or delivered. It leaves the segment.
3. **Check the order.** An effect group that a write, a failure or another effect follows is deferred. Its operands are captured in `let` statements where it stands, and it joins the `post-commit` at the exit its path reaches. A failure drops what its path held.
4. **Give each path its exit.** A branch that defers on some arm gives each falling arm its own copy of what follows. Copies may add four times the segment's statements; past that the segment is blocked.
5. **Place publication.** Writes go to working copies when a later failure is possible or an effect group must prepare operands. Otherwise writes publish in place. A commit publishes the copies before an effect or successful exit.

| Statement | Meaning for a printer |
| --- | --- |
| `publish` | Publish one field here. |
| `stage` | Set the field's working copy. Reads of that field use the copy for the whole segment. |
| `commit` | Publish the working copies of the listed fields together. |
| `emit` | Deliver the effect and leave the segment. |
| `post-commit` | Prepare the group's operands, publish its working copies, then deliver its ordered effects. |
| `fail` | Leave without publishing. |

A blocked segment carries its reason. React uses the general lowering for that component. GPUI uses it per entry for blocked segments and ordered effect groups, and for task steps. A host without a fallback reports the reason.

### Publication cells

A segment's writes are observed together. Where a host notifies observers after the action returns, field by field publication keeps that. Vue runs a `flush: 'sync'` watcher (`sync: true` in Vue 2) inside the write that reaches it. A parent watching two projections of a handle then saw the first write without the second, a state no action committed.

The description's `notification` says which kind a host is: `synchronous` for Vue 3, Vue 2 and the Qt Quick probe, `deferred` for React, Web Components, GPUI and the Flutter probe. A deferred host gets none of what follows, and its output is unchanged.

| Step | Rule |
| --- | --- |
| Observed fields | The fields a projection reads, directly or through a derivation. The view, a listener and a task read after the commit, so only a projection can be read inside one. |
| Cells | Observed fields that one entry segment or task publishes together, closed over segments that share a field. A cell has two or more fields. |
| Staging | A segment whose path writes observed fields more than once is staged, so each exit publishes at one point. |
| Printing | A printer holds a cell as one frozen record in one `shallowRef` or `data` property. A commit stores a new record once, and only when a field changed by Proto sameness. |

A field outside a cell prints as before. The record costs one allocation per commit that changes it, which is the price of one notification per commit on these hosts. A Vue 2 number inside a cell needs no value cell of its own: the commit compares the field itself, and a new record always notifies.

### Host state on React

A component whose action entries all resolve prints on React's own state, ordered signal groups included. Each field the view reads is one `useState`. An action is one function: it reads published inputs, publishes in place or commits its working copies, and calls the listener.

A task whose steps only read and write state prints here as on the other segment hosts. The instance record holds one task group per declaration. An action starts or cancels it among its ordered effects, and the component retires it. A created hook dispatches its action after the first commit.

An authored task can only read, write and await, so the native task printer covers every task the language allows.

React hands state to a render only. A handle getter, a listener and a second action in the same tick read what the last segment published, before React renders. So each instance also keeps the published values in a record, and an action writes both. A field no render reads lives in the record alone and causes no render.

### Native Context

Vue 3 and Vue 2.6 print Context as their own `provide` and `inject`. Each nominal key is one symbol, typed as an `InjectionKey` on Vue 3 and exported when the source exports the key. Two keys with one label are two symbols, so neither answers for the other.

A provider hands down a function that reads its current value. Vue tracks what the function reads, so a consumer's render, derivation and handle getter follow the provider with no store and no subscription. Vue resolves `inject` through the component tree, so a `Teleport` does not change the provider.

Vue 3's `inject` returns `undefined` where no provider exists, and `requireProvider` turns that into the contract's `MissingProviderError`. Vue 2.6 declares injections as an option, so its `default` factory returns `missingProvider`, a read that raises the same error. Those two functions are the only support code Context adds.

A synchronous watcher on a consumer's handle runs at each write, so it could read a provided value while the provider's commit is still writing. A field a provided value reads therefore counts as observed and joins a publication cell.

- A task step's view also holds each Context value it reads. The host reads it again at each resume, as it reads the fields, so a step after an await sees the provider's current value. React host state prints such a task on its own state too.
- Vue 2.6 has no `Teleport`, so its tests cover no portal.

A custom element has no Context, so Web Components uses the community `context-request` event protocol. A consumer dispatches a request at each connection, so a move finds its new provider. The nearest provider answers with a function that reads its current value, and a write that value reads tells each subscriber to patch. Until a provider answers, the read raises `MissingProviderError`.

A value provided from a consumed one publishes when that one changes. An element that fails before its view is built gives up its subscriptions when it is removed.

React host state reads Context through React's own `createContext`, which already resolves the nearest provider through a portal. A provider hands down a frame from `useProvidedContext`, and the frame's `getSnapshot` reads the instance record, so a consumer's handle, listener and action see what the provider's action published before React renders.

The consumer subscribes with `useContextSnapshot`, and `useRequiredContext` raises `MissingProviderError` for a missing provider. A component with a task that reads inputs while it consumes Context keeps the general lowering.

### Segment printers

Vue 3, Vue 2.6 and Web Components have no general lowering. `emitSegmentModule` is their one entry: it lowers, refuses a body the host does not cover, and prints each body through the host's printer. A printer is a host table, a component shell and four terms: read a field, publish it, whether a write notifies the host, and deliver a signal.

| Host | Shell | State | Signal | Imperative surface |
| --- | --- | --- | --- | --- |
| Vue 3 | `defineComponent` and a render function | `shallowRef`, one per field or [cell](#publication-cells) | `emit` | `expose` |
| Vue 2.6 | `Vue.extend` in the Options API | `data`, one property per field or cell | `$emit` | Methods and a computed `handle` |
| Web Components | Custom element class, light DOM | Private fields | `CustomEvent` | Accessors and methods |

Each of these hosts reads state where an action wrote it, so none keeps React's record. The host decides the rest.

- **Vue 2 isolates projections and public actions on `handle`.** Props, state, backing methods and Vue internals share the instance, so projections and public actions keep their declared names on `instance.handle` even when they match a prop, `appearance` or `handle`.
- **Native inputs still enter through Proto value readers.** The readers reject invalid domains and Unicode and retain immutable composite snapshots. Vue 2 stores mutable numbers in frozen value cells inside `data`, because its primitive setter otherwise loses a signed-zero change.
- **A custom element shares its namespace with the platform.** The printer reads the member names of `HTMLElement` from TypeScript's DOM library. It refuses a prop, projection or action that would replace one.
- **A custom element patches once per commit.** A write the view reads schedules one patch in a microtask. A view value that reads nothing is set when the view is built.
- **A custom element retires at the disconnect checkpoint.** The Adapter and compiled synchronous elements retain a same-turn move. A mounted element still disconnected at the latest microtask checkpoint releases its action lease, listeners and generated view. Later insertion initializes the new view and state. The consumer registers the tag.
- **A custom element builds a child with its constructor.** The parent calls `new` on the child's class, so the consumer's tag stands. The child's own class must be registered; otherwise the parent raises `UnregisteredChildError`.
- **A press inside a composed child is the child's.** The parent's press listener skips an input whose event path reaches a composed child before the parent, as the Adapter routes it.
- **A key keeps a child among one host element's children.** Each patch claims the child of every key, sets its props, removes what no key claimed and moves the rest into place in the same turn, which retains them. A component composed under two host elements is refused.
- **The description spells the event.** Vue 3 emits the declared camelCase name, Vue 2 its kebab-case form and a custom element its lowercase form. Two signals that meet under one spelling are refused.

## Target descriptions

A description is data on two axes.

| Axis | Fields |
| --- | --- |
| Language | Memory model (GC or ownership), absence (`undefined`, `Option` or a nullable type), failure (union or `Result`), sum types, async model, naming convention, structural, nominal or dynamic types |
| Framework | Update model (pull or push), primitives for state, batching, derivation and lifetime, conventions for inputs, events, imperative access, ambient values, composition and styling, instance identity and retention |

Selection picks one realization per reached capability and records it as native, translated or emulated. `TARGETS` in `packages/compiler/src/middle/target.ts` is the canonical data, and anything that is not native carries its reason there. The table is its reader view.

| Capability | React | Vue 3 | Vue 2 | Web Components | GPUI |
| --- | --- | --- | --- | --- | --- |
| Local state | `useState` | `shallowRef` | `data` | Private field, patch of bound nodes | Struct field, `notify` |
| Derivation | Expression in render | Expression in render | Expression in render | Recompute in the patch | Expression in `render` |
| Atomic publication | Automatic batching | Scheduler | Scheduler | One patch per microtask | One `notify` |
| Published read | Instance record written at commit (translated) | Ref value | Instance property | Private field | Entity field |
| Outgoing event | Callback prop | `emits` | `$emit` | `CustomEvent` | `EventEmitter` |
| Controlled value | `value`, `defaultValue`, `onChange` | `v-model` | `model` option | Property and event | Builder and subscription |
| Imperative action | `useImperativeHandle` | `expose` | Methods and `handle` (translated) | Element methods | `Entity::update` |
| Context | `createContext` | `provide`, `inject` | `provide`, `inject` | Event protocol (emulated) | Explicit scope (emulated) |
| Owned task | `AbortController` | Same, with `onScopeDispose` | Same | Same, with `disconnectedCallback` | Held `Task`, cancelled on drop |
| Absence | `undefined` | `undefined` | `undefined` | `undefined` property | `Option<T>` |

A host version that cannot provide a behavior declares a bounded degradation in its profile. The output carries no detection code for it.

A description holds host facts only. A printer names the realization forms it consumes when it calls `lower`, so the middle end derives them for no target that cannot print them yet.

Vue prints a derivation as an expression in its render function. `computed` pays when a derivation is costly or read outside the render, and the compiler has no cost model to decide that.

## Correctness

- Each pass maps valid IR to valid IR, and the pipeline validates after every pass.
- The contract's channel-level traces are the expected results. A pass may change how a result is produced, never the result.
- `test/middle-end.node-test.mjs` renders the optimized output and the reference lowering from the same inputs and compares the markup. The behavior suites drive actions, tasks and Context against the optimized output.
- `test/fixtures/ledger-trace.json` states one action trace and every observation it must produce: results, published values read inside a listener, events and the DOM. Two lowerings that agree on a wrong answer therefore fail.
- React's two lowerings, Vue 3, Vue 2.6 and Web Components replay the trace in Chromium through `test/host-state-*.node-test.mjs`. `test/gpui-segments.node-test.mjs` replays it in a native GPUI consumer.

Consumer scenarios the printers have not replayed yet are listed in [the migration backlog](consumer-scenarios.md).

## Order of work

1. **Done.** The pass manager normalizes the semantic IR and structures behavior bodies for the printers.
2. **Done.** Reachability, read sets, writes, signals and task flags come from the middle end on all five targets.
3. **Done for synchronous segments.** Failure-path analysis, write-set scalarization and effect scheduling resolve a segment. React prints eligible components on host state. Vue 3, Vue 2.6 and Web Components print from segments alone.
4. **Done for synchronous segments.** Ordered effect groups, separate effect groups on one path and task scheduling print on the four TypeScript hosts, and Context on all four. A deferred effect reuses `let` and `post-commit`, so no printer changed.
5. Then the pieces every TypeScript host still carries: the action queue, the input lease and run-time input validation. Source paths are out of shipped strings. A React build for 19.2 or later leaves out the support for earlier releases.
6. Each target gains a handwritten component per real family, with retained size, allocations per interaction and host update count reported beside it.
7. **Done for GPUI.** Rust reads resolved segments and reentry facts from the wire. Other languages can consume the same form. The [host probes](host-probes.md) list the open Flutter and Qt Quick decisions.
