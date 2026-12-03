# Compiler middle end: passes and target descriptions

Generated output approaches the best handwritten host component through target-independent passes, not through work repeated in each backend. This page projects the `IR` and `NATIVE` criteria of the [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) into a pipeline, a pass list and a target model. The [decision notes](../../spec/decisions/D-COMPILER-FOUNDATION-0001.md) record why.

## Scope & Limits

- The contract owns the obligations. This page owns the engineering shape and adds no language rule.
- `packages/compiler/src/middle` holds the pass manager, normalization, structuring, the reachability and read/write analysis, segment resolution and the target descriptions. Passes marked planned in the table do not exist.
- Segment resolution covers single effects and contiguous terminal effect groups. Vue 2, Vue 3 and Web Components prepare group payloads, publish writes and deliver signals in order.
- Vue 2 and Vue 3 deliver task start and cancel effects from actions. Their task blocks await typed externs and publish fields through the native host setters. React does the same on host state, where it also prints a group of ordered signals and a created hook. GPUI uses its general lowering for task scheduling.
- Vue 3, Vue 2.6 and Web Components print synchronous actions from resolved segments. Each target reports a reason when it cannot lower a segment. Web Components also refuses a child component and maps no attribute to an input.
- The four TypeScript printers read structured bodies, inline expressions and resolved segments. They are side tables of `lower()` and join the wire format when the Rust generator consumes them.
- Every TypeScript host still dispatches through the shared action queue, reads inputs through a lease and validates them at run time. Each of those is a separate decision.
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
| Effect scheduling | Prepare effect operands, publish the pending writes and deliver effects in order | Code sinking | Signal queues | Single effects and contiguous terminal groups |
| Failure-path analysis | Find segments that can fail; they leave before the commit | nounwind analysis | Rollback protocol | Runs for synchronous segments |
| Reentry analysis | Find actions that can be re-entered with effects undelivered | Escape analysis | Deferral queues | Planned |
| Dependency analysis | Exact read set of each derivation, projection and view binding | Use-def dataflow | Extra subscriptions, full refreshes | Read sets run; no printer subscribes by them |
| View partitioning | Hoist static subtrees; fold token choice over a finite domain into a table | LICM, partial evaluation | Per-render class joins, token lookup by string | Planned |
| Ownership and lifetime analysis | Resources that outlive a segment; last use of each value | Liveness, ownership analysis | Unneeded lifecycle hooks, clones in Rust | Planned |
| Task structuring | Rebuild await-segmented CFGs as structured async bodies | Coroutine lowering, reversed | One function per continuation | Planned |

Every analysis runs once. A target reads the facts its model needs. A custom element uses read sets to decide which write schedules a patch. Vue tracks its own reads and React reruns the render, so both ignore them. Only Rust reads last-use facts.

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

The TypeScript printers take parameter lists and instance storage from these facts. The Rust generator runs in another process and still derives the same facts in its own checker.

### Resolved segments

The contract fixes what a segment lets others observe: its writes together, then its effects, or nothing when it fails. `resolveSegment` decides at compile time where each of those happens, so a printer needs no draft, no effect queue and no rollback. It works on the structured body of an action entry in four steps.

1. **Join helpers.** A helper an action invokes shares its segment, so its statements join the caller's. A helper that returns early is joined only at the caller's end.
2. **Drop what a failure discards.** A write or an effect that only failing paths follow is never published or delivered. It leaves the segment.
3. **Check the order.** A path may end with a single effect or a contiguous group. Writes and failure must precede the effects.
4. **Place publication.** Writes go to working copies when a later failure is possible or an effect group must prepare operands. Otherwise writes publish in place. A commit publishes the copies before an effect or successful exit.

| Statement | Meaning for a printer |
| --- | --- |
| `publish` | Publish one field here. |
| `stage` | Set the field's working copy. Reads of that field use the copy for the whole segment. |
| `commit` | Publish the working copies of the listed fields together. |
| `emit` | Deliver the effect and leave the segment. |
| `post-commit` | Prepare the group's operands, publish its working copies, then deliver its ordered effects. |
| `fail` | Leave without publishing. |

A segment outside these shapes is returned as blocked with its reason. React keeps the general lowering for that component. A host without one refuses the component and prints the reason.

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

React keeps the general lowering for a component that uses Context, and for one whose task step delivers an effect or calls an action helper. That lowering is what lets React accept such a component today, where a segment host refuses it.

React hands state to a render only. A handle getter, a listener and a second action in the same tick read what the last segment published, before React renders. So each instance also keeps the published values in a record, and an action writes both. A field no render reads lives in the record alone and causes no render.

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
- React's two lowerings, Vue 3, Vue 2.6 and Web Components each replay that trace in Chromium through `test/host-state-*.node-test.mjs` and must match it exactly.

### Native consumer scenarios still to migrate

The segment printers replace the implementation path proposed in [#2050](https://github.com/Proto-UI/Proto-UI/pull/2050), [#2051](https://github.com/Proto-UI/Proto-UI/pull/2051) and [#2052](https://github.com/Proto-UI/Proto-UI/pull/2052). The consumer scenarios below still require migration and verification. Preserve the earlier tests and fixtures as source-bound migration references:

| Host | Historical test | Historical consumer and loader |
| --- | --- | --- |
| Web Components | [web-components-target.node-test.mjs](https://github.com/Proto-UI/Proto-UI/blob/294913dd7783ea13072bafb590de5ec459b4e567/packages/compiler/test/web-components-target.node-test.mjs) | [app.ts.in and tabs-loader.ts.in](https://github.com/Proto-UI/Proto-UI/tree/294913dd7783ea13072bafb590de5ec459b4e567/packages/compiler/test/consumers/web-components) |
| Vue 3 | [vue3-target.node-test.mjs](https://github.com/Proto-UI/Proto-UI/blob/c0228ad52281ee1045e7fb44ac0d957f371f4cc1/packages/compiler/test/vue3-target.node-test.mjs) | [app.ts.in and tabs-loader.ts.in](https://github.com/Proto-UI/Proto-UI/tree/c0228ad52281ee1045e7fb44ac0d957f371f4cc1/packages/compiler/test/consumers/vue3) |
| Vue 2 | [vue2-target.node-test.mjs](https://github.com/Proto-UI/Proto-UI/blob/36fecc274a9f45527f2c7acbbd12493ec3cb613a/packages/compiler/test/vue2-target.node-test.mjs) | [app.ts.in and tabs-loader.ts.in](https://github.com/Proto-UI/Proto-UI/tree/36fecc274a9f45527f2c7acbbd12493ec3cb613a/packages/compiler/test/consumers/vue2) |

The next consumer-test changes should port observable assertions into the current `host-state-*.node-test.mjs` suites and host fixtures, without restoring the per-host store runtimes:

- The Vue consumers exercise authored Badge projections and native styles, and Toggle controlled requests, acceptance and uncontrolled defaults. Extend the Web Components native Badge and Toggle observations and port the historical DeliveryBadge appearance, Unicode and additional SelectionControl cases.
- The Vue consumers exercise saved handles through hide and reveal, then through Vue 3 unmount and Vue 2 destroy. The hidden update reaches the retained button, and a retired handle rejects projection reads and returns disposed for actions.
- Vue 3 and Vue 2.6 dispatch resolved synchronous creation actions in registration order through their native mounted hook. Each successful action publishes before the next dispatch.
- The authored Transition runs its owned timer in Vue 2 and Vue 3. Its native case covers supersession, explicit cancellation after publication, owner retirement and late completion. The historical Tabs cases still need Context and broader task coverage. Web Components also needs task lowering, creation actions and component-child composition.
- Preserve the Web Components Tabs sequence that supersedes beta with gamma, rejects the stale beta result, and aborts pending delta work on disposal. The historical Vue tests only resolve alpha before unmount/destroy; their presence does not establish equivalent supersession or pending-task cancellation coverage.
- The current Web Components consumer checks same-turn moves, terminal retirement, stale listeners and late reconnect for synchronous components. Port the historical Tabs disposal trace once the target supports child composition and owned tasks. Observe disposal after the disconnect checkpoint.
- The old Web Components fixture's `SelectionControl.prefix` input collides with `HTMLElement.prefix`. Port that scenario with an explicit source mapping and preserve the platform-name diagnostic.

These are implementation and conformance gaps under the existing foundation and authoring contracts, not new source restrictions. The linked proposal tests are historical references, not evidence that the current printers execute their full scope.

The bilingual compiler guides incorporate [#2077](https://github.com/Proto-UI/Proto-UI/pull/2077)'s private 0.4 scope and React/GPUI delivery facts, including explicit target bindings and the existing Tabs consumer coverage.

## Order of work

1. **Done.** Pass manager, target descriptions, normalization and structuring. They keep the semantic IR shape, so the Rust generator consumes the normalized IR unchanged and React prints structured bodies.
2. **Done for the TypeScript printers.** Reachability, read sets and the write, emit and task flags come from the middle end. The Rust generator drops its own derivation once the facts travel on the wire.
3. **Done for synchronous segments.** Failure-path analysis, write-set scalarization and effect scheduling resolve a segment. React prints eligible components on host state. Vue 3, Vue 2.6 and Web Components print from segments alone.
4. **Partly done.** Ordered effect groups and task scheduling print on the four TypeScript hosts. What remains: separate effect groups on one path, a task step that delivers an effect, and Context. Each widens four printers at once.
5. Then the pieces every TypeScript host still carries: the action queue, the input lease, run-time input validation and source paths in shipped strings.
6. Each target gains a handwritten component per real family, with retained size, allocations per interaction and host update count reported beside it.
7. The GPUI printer reads resolved segments from the wire. A host in another language starts from the same wire form; the [host probes](host-probes.md) list what Flutter and Qt Quick still need decided.
