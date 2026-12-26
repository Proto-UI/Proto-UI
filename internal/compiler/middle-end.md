# Compiler middle end: checked passes and explicit commits

Action and task segment ordering is resolved in the middle end. A segment reaches a printer with explicit commit fields and ordered effects; helper size cannot select a different transaction model.

## Scope & Limits

The [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) owns the accepted semantics. Its draft status tracks incomplete implementation and conformance. This page describes the checked pass pipeline, target decisions and independent execution of logical component trees. Physical host behavior still requires native consumer checks.

## Pipeline and ownership

| Stage | Implementation | Result |
| --- | --- | --- |
| Pass scheduling | `passes.ts` | Prerequisites, produced facts, checked rewrite boundaries and the actual pass trace |
| Source analysis | `frontend.ts` | TypeScript Program, resolved bindings, source closure and located diagnostics |
| Setup recording | `setup-run.ts`, `producer.ts` | Reached declarations and actual closure captures; behavior and renderer bodies remain statically lowered |
| Semantic verification | `targets/validate.ts` | Known bindings, value types, phases, scopes and declaration references |
| Host-domain declarations | `domains.ts: lowerDomains` | Focus/preferences storage, initializers and publishing actions |
| Action expansion | `segments.ts: expandActionHelpers` | Synchronous invokes expanded with fresh local IDs and expression occurrences |
| Controlled inputs | `middle.ts: lowerControlledInputs` | Fixed mode defaults and dynamic local initialization |
| Segment realization | `segments.ts: resolveSegments` | Operand captures, staged writes, explicit `commit` and failure exits |
| Analysis and selection | `middle.ts: analyzeComponent` | Reachability, execution decisions, publication cells, observer plans, task plans and Rust last-use facts |
| Source emission | `emit/*` | Shared TypeScript AST modules for admitted React and Vue owners, plus remaining host shells |

`planComponentPasses` checks each pass's prerequisites and produced fact once when the plan is defined. The plan binds those declarations to the corresponding rewrites. Each call to `analyzeComponent` supplies its own target, warnings and analysis maps.

- Duplicate pass identities, missing prerequisites and overwriting an existing fact are errors.
- The runner verifies the initial IR and every rewritten result, rebuilding expression types at each boundary.
- Semantic, expanded and realized IR have distinct validation modes. Invalid output stops before a downstream pass or emitter.

Host analysis is terminal because task splits, publication selections and native last-use facts refer to exact statement and expression objects. A later rewrite is rejected rather than leaving stale identity-bound facts. The returned unit records its executed pass trace for diagnostics and tests.

### Language and host ownership

Each language entry owns its source-file form and ownership analysis. `TargetDescription` selects capabilities, publication, events and composed-root input routing. The checked host-selection pass distinguishes verified triggers, declared triggers and isolated presses before emission.

- `emit/flow.ts` traverses branches, scopes, terminal statements and checked `TaskPlan` suspension and join partitions across TypeScript, Rust and Dart. Rust uses continuation methods. Dart and TypeScript use closures.
- `emit/typescript-flow.ts` builds declarations, scoped helpers, branches, return and failure exits, joins and await continuations as TypeScript nodes. Pure functions, initializers, actions and tasks use the common traversal.
- The Web dispatcher consumes ordered `commit.effects`. Each host binds signal payloads, task operations and anatomy. React and Vue share structural view traversal and geometry choices. `ViewBindings` separates those operations from behavior and storage in `HostHooks`.
- Storage assignments use TypeScript expressions. Vue and Web Components provide places. React builds assignments, held values and equality guards as statements. Child name scopes inherit parent names and first-free suffixes to avoid repeated scans.

### TypeScript modules and remaining shells

`emit/typescript-local.ts` builds complete modules for local components, passive fields and signals, and admitted public owners. A passive module can initialize fields from props and render both. React checks unused listeners after ordinary props on every render. Vue declares native events without requiring an active owner. Only reached behaviors participate in the passive phase check.

The module compiler uses checked execution, commit, task and storage plans for ordered initializers, retained handles, projections, actions, staged failure, signals, Context and owned tasks with supported externs.

`hosts/react.ts` and `hosts/vue.ts` bind storage, public inputs, callbacks, lifecycle and view operations. React selects its compatibility lease through 19.1 and the retained path at the 19.2 floor. `emit/typescript-data.ts` owns type and equality helpers. Native modules use the TypeScript printer directly. General shells still bridge isolated host expressions, types and publication statements.

`targets/host-props.ts` checks public channel names. `emit/typescript-input.ts` supplies value checks, defaults, presence and dynamic input selection. A supplied dynamic value sets its local before dependent fields. A replacement publishes inputs and locals together. Omission keeps the local.

- Fixed-instance inputs keep their first accepted presence. The shared presence check rejects the complete candidate before publishing new props, appearance or dynamic locals. React validates listener props with that candidate. Vue listeners remain native event channels.
- React computes a candidate during render and publishes the live local during insertion, before child layout reads.
- Vue groups accepted inputs, dynamic locals and transitive co-writes in one reactive cell. Action and task commits preserve its inputs.
- Vue renders also read `undrawnInputs`: view inputs that nothing drawn reads.
- Observers of watched inputs, observed Context and dynamic locals compare each accepted input record with its predecessor in one owner dispatch. `inputPublication.bindings` selects them; no backend derives the set.
- React compares after the render commits. Vue compares around the cell commit; only its watch samples an observed Context value, so owner reads stay lazy.
- An action or task commit that wakes a watched value reading inputs samples the owner's accepted record, as `readsInputs` states, never a render capture.
- `native-input-observers.node-test.mjs` traps the old React and Vue emitters and checks the accepted traces in Chromium; removing the observers changes them.
- `publication-cells-vue.node-test.mjs` checks both routes against the independent reference with child layout reads and synchronous Vue watchers. Its generated-only mutation suppresses acceptance and exposes a stale local.

### Button activation and event delivery

- `buttonCommit` accepts one nullary root button `press.commit` without explicit scope, payload, response, view tasks or unmount callbacks. An explicit element activation takes precedence.
- React and Vue check view activity, owner lifetime and the current disabled state before dispatch. A private action with inputs needs an owner even without an exposed handle.
- React reads listeners from accepted inputs. Vue uses the instance emitter and evaluates a paired model payload once.

`emit/typescript-input.ts` builds the native event listener. A response captures committed dependencies before reading native facts. Nested pure calls use the same values even when a getter reenters the component. The action runs after any cancellation and reads current state. Retiring the view during sampling or cancellation stops delivery.

### What the TypeScript targets lower

`targets/typescript-admission.ts` decides which components a TypeScript target lowers. One table lists, per capability kind, the kinds a root may carry beside it and whether the root may compose children. Validation and `selectCapability` run first.

A target whose slot root can own a view sets `slotRootOwner`; `roots` lists what it carries. A task extern that does not declare the target reaches the shared binding, which rejects it as `extern-unbound`. Any other component gets a `host-lowering` diagnostic naming the reason.

The validator supplies expression types to segment realization. Unknown references and operations produce diagnostics instead of an absent type that disables later checks. Sequential statements share their block scope; a branch receives a copy, and its declarations do not escape.

Setup declares typed focus and preference handles. `lowerDomains` preserves their IDs, creates constant defaults before authored initializers, and generates the host publishing actions. Those actions then receive the ordinary helper and segment passes. Controlled-input synthesis also remains in the middle end.

### Native React keyed leaves

React also composes native modules across static keyed, prop-free element-root leaves (including leaves that declare public signals) and pure dynamic keys, and forwards declared input props on direct static keyed children. A nested content slot in a prop-free leaf renders empty when the leaf is composed without children.

The checked bodies share one context declaration/identity and one typed task extern binding; the React host prints the authored key and supplied props without rebuilding child lifetime logic.

Prop-bearing child signals, nested child graphs, and caps such as window inheritance still need native admission. GPUI remains the independent implementation for the same source-level Tabs trace.

## Synchronous action realization

An ordinary helper invocation stays within its caller's segment. Expansion handles short helpers, long helpers and early returns with the same rule. A helper return continues at its call site; a helper failure ends the enclosing action. Recursive action expansion and excessive realization size produce explicit compiler-missing diagnostics.

Expansion keeps a branch's continuation in its enclosing block. An inlined helper with an early return uses a lexical `scope` and `exit`, so its return ends only that helper. A trailing helper return needs no scope. Flat statement lists are visited iteratively; neither pass appends the caller's suffix to every branch.

The expansion pass copies every expression occurrence. Rust last-use analysis can therefore distinguish two uses of the same original argument. Source-object aliasing is never used to mean that a runtime value has only one consumer.

Segment realization preserves operand evaluation order and separates it from publication:

1. Evaluate an effect's operands at the original source position, retaining nonliteral results in typed locals or a fixed typed effect site.
2. Keep state writes in the action's working values. Reads in that action observe those values.
3. At each successful exit, publish the listed fields and then deliver the ordered effects in `commit.effects`.
4. A failure exit has no commit, so it publishes no pending writes or effects. A part lookup is such an exit on GPUI.

For example, `emit(changed, get(count)); set(count, 2)` captures the earlier count as the event payload, publishes `count = 2`, and then emits the captured payload. Moving evaluation of the payload to the commit would change the program.

| Realized operation | Printer responsibility |
| --- | --- |
| `let` | Evaluate and bind the typed operand once at this position |
| `set` | Update the segment's working state value |
| `if` / `match` | Follow the already selected control-flow shape |
| `scope` / `exit` | Use a lexical label and exit to resume the inlined helper caller |
| `effect-slot` / `prepare` | Declare one optional typed tuple per static effect site, then capture its operands at the source position |
| `commit { fields, effects }` | Publish the listed working fields, then invoke prepared effects in source order; a guarded effect consumes and clears its slot first |
| `return` | Return the already evaluated result after its successful commit |
| `fail` | Exit without publishing the current segment |

### Conditional effect preparation

For structured action/task bodies, each deferred effect has a fixed optional typed tuple. The empty tuple also records whether a zero-operand or literal-only effect was reached. Literals remain literals in the committed operation, preserving static host operation selection. A `prepared` operand can only be read inside the matching guarded commit.

These forms are rejected in authored semantic HIR; the existing validator checks their declaration, types, scope and consuming guard after realization.

### Shared continuations

At a control-flow join the middle end merges the pending effect sites and written fields from incoming live paths. No commit is introduced just to share a continuation. A later failure therefore still discards the whole current segment.

A successful commit takes each prepared tuple and clears that slot before calling host delivery. A slot already consumed before an `await` cannot be delivered again at a later join. Tasks carry the required fixed slots through their existing native continuation mechanism.

The shared task plan also records the live locals at each suspending branch join. GPUI emits one native join method for the common suffix, passes pending writes without publishing them, and starts a fresh segment only after a real await. Nested and sequential conditional awaits therefore keep linear generated method counts.

### Bounded realization

The realization limit rejects excessive expanded programs, not a small sequence of independent conditions. The regression suite compiles 16 and 64 independent conditions and 8,000 flat writes on all six printers, then checks late failures, helper returns and conditional awaits against independent expected host observations.

React, Vue 3, Vue 2, Web Components, GPUI and the Flutter probe consume the synchronous commit form. Native state publication and host event invocation remain target-specific operations.

## Shared facts and host publication

- `LoweredUnit.readRoles` lists the anatomy roles a module looks up. A host registers parts of those roles only, or of a family other modules share.
- `LoweredUnit.styleVariables` lists, per body, the exposed number states that a style reads as `var(--pui-<state>)`. The Web roots publish them; the native targets refuse them.
- `BodyAnalysis.partActions` lists the actions that read or call parts, so a host can hold them until the parts are in place.

Each `BehaviorFacts.execution` records whether the body is resolved, whether it writes staged state, whether it has effects and whether entry needs reentry handling. Printers consume these decisions together with transitive read/write/effect sets.

`BodyAnalysis.localOnly` proves a bounded local path for all four Web targets: boolean/number state, local button input and no public handles, props, capabilities, effects, Context, tasks or lifecycle work. These components use host state and input mechanisms without compiler support imports. Public handles retain their current-value and retirement mechanisms.

Vue 2 keeps these local scalars in its instance closure and requests a native render once at commit. This preserves `-0` changes that Vue 2's ordinary reactive number comparison would suppress. The shared proof also permits ignoring an unexposed action's return value without adding a dispatch wrapper.

### Host publication requirements

`TARGET_DESCRIPTIONS` declares one decision per portable capability for each host. A decision names a native mechanism, explains a translation or emulation, or gives a reason the capability is unavailable. `CAPABILITY_REGISTRY` indexes the supported decisions by kind. The middle end checks every occurrence and records only the implementations reached by each body.

| Description field           | Consumer                                            |
| --------------------------- | --------------------------------------------------- |
| Language and file extension | Output selection and file naming                    |
| Publication timing          | Staging and publication cells                       |
| Event interface             | Public listener spelling                            |
| Ownership discipline        | Rust last-use analysis                              |
| Capability bindings         | Host admission and synchronous-storage requirements |

Ordinary local-use facts are collected by the existing expression walk on every target. Flutter uses those facts to omit unused locals. A complete account of native, translated and emulated mechanisms and their measured costs is still pending, so these descriptions do not by themselves complete `NATIVE`.

`CAPABILITY_REGISTRY` declares the portable kinds, inputs, source option names and metadata keys. The IR's capability discriminator derives from these declarations. Each registered target binding states its supported input, policy, metadata and callback slice; the middle end checks the entire supplied declaration before invoking a printer.

A target rejects a missing input fact only when `factsRead` finds it.

### Observer ordering and atomic host updates

A successful publication reserves affected observer actions in registration order. They execute after all effects of that commit, ahead of actions subsequently requested by those effects. Native effect deferral cannot let later submissions overtake these reserved entries.

Vue can run synchronous watchers during assignment. The middle end groups mutually published observed fields into `publicationCells`, and Vue publishes each cell through one record update. React's general path retains synchronously readable state because public handles and callbacks can run before React renders again.

`needsSyncRecord`, publication cells, observer plans and Rust last-use facts serve different host requirements. A fact must describe a checked semantic requirement rather than let a printer invent transaction order.

## Owned tasks and runtime boundaries

Tasks also receive explicit commits before suspension and successful return. The shared `TaskPlan` records await-containing branches, carried local IDs and the field group selected by each resolved commit. It also records each segment's storage fields, including failed-path writes that still need unpublished local storage. Every await resumes through the task scheduler in a fresh segment.

Both synchronous actions and task segments carry field/effect lists; printers do not accumulate a generic per-segment signal queue. A `commit` specifies publication and effect order. `TaskPlan` supplies suspension data and static field-group selection. Web task schedulers publish that selected group; an empty group does not evaluate observers of fields written in later segments.

### Action outcomes and host support

Target code still implements host scheduling, ownership checks, cancellation and continuation construction.

Runtime ownership, cancellation, retained inputs, Context subscriptions and callbacks still require host mechanisms. Current support imports include those mechanisms. Removing synchronous signal queues does not establish zero runtime overhead for an arbitrary component.

Web action outcomes carry the declared return type through both immediate execution and queued completion. The middle end captures the value before commit; a post-commit effect failure retains it alongside the delivery errors. Business failure and owner disposal carry no successful value. The support module supplies dispatch and delivery primitives; the retired draft/store/signal-queue transaction implementation has been removed.

## Target boundary

| Target | Current boundary |
| --- | --- |
| React | Both routes use checked commits, retained inputs and owned tasks. Composed owners and authored observers still use the general shell. |
| Vue 3 / Vue 2 | Resolved action/task commits and publication cells; task continuations use shared split plans |
| Web Components | Resolved action/task commits; element lifecycle, input binding and task support remain |
| GPUI | Shared commits and task plans; committed observers, dynamic controlled publication, view-epoch cleanup and a bounded native input subset |
| Flutter | Experimental probe with shared commits, owned tasks, committed observers, focus and explicit remaining capability boundaries |

The shared TypeScript backend prints complete factory-built modules for admitted React, Vue 2 and Vue 3 components. The general shells still use `CodeWriter` and host expression bridges. GPUI and Flutter print Rust and Dart ASTs.

## Independent reference lowering

### Lowering and execution

| File | Responsibility |
| --- | --- |
| `test/reference/lower.mjs` | Compile semantic HIR into closures, keeping authored helper calls intact |
| `test/reference/execute.mjs` | Schedule closures with independent write sets and an observer queue shared by logical owners |

The reference imports no production passes, emitters or schedulers. Its executor receives no statement or expression IR. Ordinary generated applications import neither file.

### Supported observations

| Area | Tested behavior |
| --- | --- |
| Single-instance actions | Scalar and immutable values, initializers, pure derivations, branches, helper returns and typed outcomes |
| Publication | Operand snapshots, failed-segment rollback, observer reservation and effect-triggered queued calls |
| Owned tasks | Await boundaries, latest/parallel/serial policies, captured values, fresh Context reads, cancellation and owner retirement |
| Logical tree | Keyed children, nominal Context keys, provider replacement, input publication and observer order |
| Host input | Immutable local facts, synchronous default prevention and queued actions tied to a live view |
| Lifetime | Creation, hiding, detach and reattach, zero-duration presence, cleanup, view and instance tasks |

The host supplies logical attachment and input events. Physical portals, rendering, timed transitions, global input, native widgets, handles and controlled or optional inputs remain outside this reference. It rejects realized `commit` input to preserve independence from production segment lowering.

### Differential evidence

The Web segment traces run through the reference and all four real Web hosts. The observer-order test first checks the reference against contract-derived expected observations, then compares each generated Web host with it. Native consumer tests keep their independent expected observations; reference coverage currently applies to Web traces.

## Verification and remaining work

Run the focused semantic checks before changing the passes:

```sh
node --test packages/compiler/test/producer-fail-closed.node-test.mjs
node --test packages/compiler/test/domain-lowering.node-test.mjs
node --test packages/compiler/test/middle-end.node-test.mjs
node --test packages/compiler/test/pass-manager.node-test.mjs
node --test packages/compiler/test/effect-slot-validation.node-test.mjs
node --test packages/compiler/test/structured-control-flow.node-test.mjs
node --test packages/compiler/test/reference-lowering.node-test.mjs
node --test packages/compiler/test/semantic-segments-web.node-test.mjs
node --test packages/compiler/test/segment-reentry.node-test.mjs
node --test packages/compiler/test/task-publication-fields.node-test.mjs
node --test packages/compiler/test/vue-staged-observers.node-test.mjs
node --test packages/compiler/test/capability-target-slices.node-test.mjs
node --test packages/compiler/test/local-only-web.node-test.mjs
node --test packages/compiler/test/public-action-values-web.node-test.mjs
node --test packages/compiler/test/observer-publication-order.node-test.mjs
node --test packages/compiler/test/flutter-segments.node-test.mjs
node --test packages/compiler/test/gpui-segments.node-test.mjs
```

Tests must check outcomes and order, including multiple signals, early-return helpers, helper failure, task signals, and values carried over successive awaits. A matching source snapshot alone cannot establish those behaviors.

Remaining architecture work includes reducing general-path runtime mechanisms where their preconditions are absent and separating host selection from text printing. The [simplification plan](slim-90-plan.md) tracks these boundaries without imposing source-byte ceilings.
