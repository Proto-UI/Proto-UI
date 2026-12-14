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
| Source emission | `emit/*` | Shared TypeScript expression/import nodes, complete scalar local React AST, and remaining host text shells |

`analyzeComponent` declares the pass plan. Before running a rewrite, `runComponentPasses` checks each pass's prerequisites and produced fact.

- Duplicate pass identities, missing prerequisites and overwriting an existing fact are errors.
- The runner verifies the initial IR and every rewritten result, rebuilding expression types at each boundary.
- Semantic, expanded and realized IR have distinct validation modes. Invalid output stops before a downstream pass or emitter.

Host analysis is terminal because task splits, publication selections and native last-use facts refer to exact statement and expression objects. A later rewrite is rejected rather than leaving stale identity-bound facts. The returned unit records its executed pass trace for diagnostics and tests.

Language mechanics and host bindings are separate responsibilities. One language entry supplies the source-file form and move/managed ownership analysis for all hosts using that language. `TargetDescription` selects native capabilities, publication, events and composed-root input routing. The checked host-selection pass admits composed root connections before any printer runs, preserving the verified trigger route, declared trigger route and isolated press distinctions. TypeScript host printers share ordinary expression/type lowering; language AST and host binding migration are still partial. This separation does not introduce a second semantic IR or a new runtime.

`emit/flow.ts` is the common structural emission traversal for the TypeScript, local React AST, Rust and Dart paths. It consumes checked `TaskPlan` suspension/join partitions and routes lexical scopes, branches and terminal statements to language-specific operations. TypeScript pure/init emission uses the same entry as action/task emission. Rust still emits native continuation methods and Dart/TypeScript native closures; their spelling, captures and host publication remain language/host responsibilities. The obsolete Dart flow walker and separate Rust termination scan are removed. General host shells still use text generation.

Web commit delivery now uses one ordered effect dispatcher over the resolved `commit.effects`: React, Vue and Web Components supply only signal, task and anatomy bindings (including the host's payload conventions). The dispatcher owns guarded effect callback construction. React and Vue also share structural view traversal and geometry choice construction; `ViewBindings` is separate from behavior/storage `HostHooks`, so a host that builds its own native DOM does not advertise fake render callbacks. These paths still use the existing text shells until native AST migration is complete.

The TypeScript language backend now constructs declarations, lexical helper scopes, if/match branches, return/failure, and owned-task join/await continuations as official TypeScript statement nodes (`emit/typescript-flow.ts`). General Web emission and local React AST consume the same constructor and shared `emit/flow.ts` traversal. The former textual `emitBranch` and local React statement switch are retired. Remaining host-specific publication/effect callbacks may provide isolated statement fragments, and SDK types/host operations may use the narrow type/expression bridges; these are transitional, not a parser over generated source modules. Whole-module general Web shells and Rust/Dart AST emission are still incomplete. The native local React path never uses the fragment bridge.

State assignment now consumes a native TypeScript storage-place expression instead of a rendered assignment string. Vue and Web Components bind the place; React constructs the assignment, optional held value and equality-guarded publication as native statements. Name allocation retains the first-free suffix per base within a scope, copying that cursor with the used names into child scopes. This removes repeated prefix scans without changing name or shadowing semantics. The remaining publication/effect fragment bridge is still transitional.

**Orthogonal complete-module slice.** `emit/typescript-local.ts` now owns the complete TypeScript module for admitted `localOnly` units and independent stateless readonly-input units. It consumes checked HIR and facts, allocates behavior functions and captures, lowers values and statements, selects the checked commit and view operations, and assembles the module exports. `hosts/react.ts` and `hosts/vue.ts` receive only native storage places, AST expressions/statements, SDK names and local shell metadata. They do not receive ComponentIR, behavior bodies, or TaskPlan. The public React, Vue 2 and Vue 3 target entries select this path before calling their general legacy generators, with one checked analysis each. The former standalone React AST emitter is deleted. `emit/typescript-data.ts` owns native type declarations and equality helpers for both native modules and remaining text shells, so local pure record/presence/tagged values do not require a second emitter. Local-state scalar, activation and composition exclusions remain governed by checked admission. This is not yet whole-host replacement: nonlocal behavior, exported context keys, composed units, Web Components native DOM patching and native-language backends remain open. The native path is exercised by existing real host tests and a negative test that forbids CodeWriter, rather than a new architecture gate.

The readonly-input slice validates and captures every declared input once per render. `emit/typescript-input.ts` constructs the shared native value reader and input absence/default/presence/enum policy. React and Vue general text shells consume this same constructor, and the Web Components text shell shares the value reader (its private input snapshot still owns the undefined check). Bindings receive only native input type/default metadata, the host storage expression and whether absence is defined by own-property or undefined-value semantics. Existing React and Vue prop-name admission is shared through `targets/host-props.ts`; Vue 2 delegate names avoid normalized public inputs. Fixed-instance or dynamic controlled input modes and retained state combined with public inputs still require the general realization. No new semantic representation or runtime is introduced.

The validator supplies expression types to segment realization. Unknown references and operations produce diagnostics instead of an absent type that disables later checks. Sequential statements share their block scope; a branch receives a copy, and its declarations do not escape.

Setup declares typed focus and preference handles. `lowerDomains` preserves their IDs, creates constant defaults before authored initializers, and generates the host publishing actions. Those actions then receive the ordinary helper and segment passes. Controlled-input synthesis also remains in the middle end.

## Synchronous action realization

An ordinary helper invocation stays within its caller's segment. Expansion handles short helpers, long helpers and early returns with the same rule. A helper return continues at its call site; a helper failure ends the enclosing action. Recursive action expansion and excessive realization size produce explicit compiler-missing diagnostics.

Expansion keeps a branch's continuation in its enclosing block. An inlined helper with an early return uses a lexical `scope` and `exit`, so its return ends only that helper. A trailing helper return needs no scope. Flat statement lists are visited iteratively; neither pass appends the caller's suffix to every branch.

The expansion pass copies every expression occurrence. Rust last-use analysis can therefore distinguish two uses of the same original argument. Source-object aliasing is never used to mean that a runtime value has only one consumer.

Segment realization preserves operand evaluation order and separates it from publication:

1. Evaluate an effect's operands at the original source position, retaining nonliteral results in typed locals or a fixed typed effect site.
2. Keep state writes in the action's working values. Reads in that action observe those values.
3. At each successful exit, publish the listed fields and then deliver the ordered effects in `commit.effects`.
4. A failure exit has no commit, so it publishes no pending writes or effects.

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

The shared task plan also records the live locals at each suspending branch join. GPUI emits one native join method for the common suffix, passes pending writes without publishing them, and starts a fresh segment only after a real await. Nested and sequential conditional awaits therefore keep linear generated method counts. No dynamically growing effect queue or runtime statement interpreter is introduced.

### Bounded realization

The realization limit still rejects genuinely excessive expanded programs. It no longer rejects a small sequence of independent conditions because of exponential suffix copying. The regression suite compiles 16 and 64 independent conditions and 8,000 flat writes on all six printers, then checks late failures, helper returns and conditional awaits against independent expected host observations.

React, Vue 3, Vue 2, Web Components, GPUI and the Flutter probe consume the synchronous commit form. They no longer choose synchronous effect order from an inline-helper length threshold. Native state publication and host event invocation remain target-specific operations.

## Shared facts and host publication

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

Ordinary local-use facts are collected by the existing expression walk on every target. Flutter uses those facts to omit unused locals; it does not depend on Rust move analysis. A complete account of native, translated and emulated mechanisms and their measured costs is still pending, so these descriptions do not by themselves complete `NATIVE`.

`CAPABILITY_REGISTRY` declares the portable kinds, inputs, source option names and metadata keys. The IR's capability discriminator derives from these declarations. Each registered target binding states its supported input, policy, metadata and callback slice; the middle end checks the entire supplied declaration before invoking a printer.

### Observer ordering and atomic host updates

A successful publication reserves affected observer actions in registration order. They execute after all effects of that commit, ahead of actions subsequently requested by those effects. Native effect deferral cannot let later submissions overtake these reserved entries.

Vue can run synchronous watchers during assignment. The middle end groups mutually published observed fields into `publicationCells`, and Vue publishes each cell through one record update. React's general path retains synchronously readable state because public handles and callbacks can run before React renders again.

`needsSyncRecord`, publication cells, observer plans and Rust last-use facts serve different host requirements. A fact need not be consumed by every printer. It must describe a checked semantic requirement rather than let a printer invent transaction order.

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
| React | Resolved action/task commits; retained ownership and task support remain on the general path |
| Vue 3 / Vue 2 | Resolved action/task commits and publication cells; task continuations use shared split plans |
| Web Components | Resolved action/task commits; element lifecycle, input binding and task support remain |
| GPUI | Shared commits and task plans; committed observers, dynamic controlled publication, view-epoch cleanup and a bounded native input subset |
| Flutter | Experimental probe with shared commits, owned tasks, committed observers, focus and explicit remaining capability boundaries |

Shared TypeScript expression and import lowering uses official factory nodes. Scalar local React components construct complete synthetic source files and use the TypeScript printer. General TypeScript shells retain `CodeWriter` and bridge host expression leaves. GPUI and Flutter still construct text; real Rust and Dart AST integration remains outstanding.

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
