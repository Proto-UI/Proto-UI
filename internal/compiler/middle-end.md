# Compiler middle end: checked passes and explicit commits

Action and task segment ordering is resolved in the middle end. A segment reaches a printer with explicit commit fields and ordered effects; helper size cannot select a different transaction model.

## Scope & Limits

The [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) owns the accepted semantics. Its draft status tracks incomplete implementation and conformance. This page describes current source files and remaining target work. Host AST integration, a complete target-description model and an independent reference lowering remain open.

## Pipeline and ownership

| Stage | Implementation | Result |
| --- | --- | --- |
| Source analysis | `frontend.ts` | TypeScript Program, resolved bindings, source closure and located diagnostics |
| Setup recording | `setup-run.ts`, `producer.ts` | Reached declarations and actual closure captures; behavior and renderer bodies remain statically lowered |
| Semantic verification | `targets/validate.ts` | Known bindings, value types, phases, scopes and declaration references |
| Host-domain declarations | `domains.ts: lowerDomains` | Focus/preferences storage, initializers and publishing actions |
| Action expansion | `segments.ts: expandActionHelpers` | Synchronous invokes expanded with fresh local IDs and expression occurrences |
| Controlled inputs | `middle.ts: lowerControlledInputs` | Fixed mode defaults and dynamic local initialization |
| Segment realization | `segments.ts: resolveSegments` | Operand captures, staged writes, explicit `commit` and failure exits |
| Analysis and selection | `middle.ts: analyzeComponent` | Reachability, execution decisions, publication cells, observer plans, task plans and Rust last-use facts |
| Source emission | `emit/*` | Host code built with `CodeWriter` and target-specific bindings |

`analyzeComponent` verifies the IR before the first rewrite and after domain lowering, action expansion, controlled lowering, segment realization and pruning unreached task declarations. Semantic and realized IR have distinct validation modes. A malformed rewritten program cannot proceed to an emitter.

The validator supplies expression types to segment realization. Unknown references and operations produce diagnostics instead of an absent type that disables later checks. Sequential statements share their block scope; a branch receives a copy, and its declarations do not escape.

Setup declares typed focus and preference handles. `lowerDomains` preserves their IDs, creates constant defaults before authored initializers, and generates the host publishing actions. Those actions then receive the ordinary helper and segment passes. Controlled-input synthesis also remains in the middle end.

## Synchronous action realization

An ordinary helper invocation stays within its caller's segment. Expansion handles short helpers, long helpers and early returns with the same rule. A helper return continues at its call site; a helper failure ends the enclosing action. Recursive action expansion and excessive realization size produce explicit compiler-missing diagnostics.

The expansion pass copies every expression occurrence. Rust last-use analysis can therefore distinguish two uses of the same original argument. Source-object aliasing is never used to mean that a runtime value has only one consumer.

Segment realization preserves operand evaluation order and separates it from publication:

1. Evaluate an effect's operands at the original source position, retaining nonliteral results in typed locals.
2. Keep state writes in the action's working values. Reads in that action observe those values.
3. At each successful exit, publish the listed fields and then deliver the ordered effects in `commit.effects`.
4. A failure exit has no commit, so it publishes no pending writes or effects.

For example, `emit(changed, get(count)); set(count, 2)` captures the earlier count as the event payload, publishes `count = 2`, and then emits the captured payload. Moving evaluation of the payload to the commit would change the program.

| Realized operation | Printer responsibility |
| --- | --- |
| `let` | Evaluate and bind the typed operand once at this position |
| `set` | Update the segment's working state value |
| `if` / `match` | Follow the already selected control-flow shape |
| `commit { fields, effects }` | Publish the listed working fields, then invoke every effect in list order |
| `return` | Return the already evaluated result after its successful commit |
| `fail` | Exit without publishing the current segment |

Branch continuations may be copied during realization. A bounded compiler limit prevents unbounded expansion; it is an analysis limit, not a new language restriction. Further control-flow sharing is a compiler optimization opportunity.

React, Vue 3, Vue 2, Web Components and GPUI consume the synchronous commit form. They no longer choose synchronous effect order from an inline-helper length threshold. Native state publication and host event invocation remain target-specific operations.

## Shared facts and host publication

Each `BehaviorFacts.execution` records whether the body is resolved, whether it writes staged state, whether it has effects and whether entry needs reentry handling. Printers consume these decisions together with transitive read/write/effect sets.

`BodyAnalysis.localOnly` proves the bounded local React path: boolean/number state, local button input and no public handles, props, capabilities, effects, Context, tasks or lifecycle work. React then uses native state/ref hooks without compiler support imports. Public handles continue to require current-value and retirement mechanisms.

### Host publication requirements

`TARGET_PROFILES` currently records synchronous-notification behavior and listener-prop spelling. It is a small implementation profile, not the complete target model described by the long-term `NATIVE` criterion. `CAPABILITY_REGISTRY` owns capability-kind availability for every selectable host; a target also checks the particular options and bindings it implements.

Vue can run synchronous watchers during assignment. The middle end groups mutually published observed fields into `publicationCells`, and Vue publishes each cell through one record update. React's general path retains synchronously readable state because public handles and callbacks can run before React renders again.

`needsSyncRecord`, publication cells, observer plans and Rust last-use facts serve different host requirements. A fact need not be consumed by every printer. It must describe a checked semantic requirement rather than let a printer invent transaction order.

## Owned tasks and runtime boundaries

Tasks also receive explicit commits before suspension and successful return. The shared `TaskPlan` records await-containing branches, carried local IDs and the field group selected by each resolved commit. Every await resumes through the task scheduler in a fresh segment. Task parameters and carried values have separate generated names, including in GPUI.

Both synchronous actions and task segments carry field/effect lists; printers do not accumulate a generic per-segment signal queue. A `commit` specifies publication and effect order. `TaskPlan` supplies suspension data and static field-group selection. Web task schedulers publish that selected group; an empty group does not evaluate observers of fields written in later segments.

Target code still implements host scheduling, ownership checks, cancellation and continuation construction.

Runtime ownership, cancellation, retained inputs, Context subscriptions and callbacks still require host mechanisms. Current support imports include those mechanisms. Removing synchronous signal queues does not establish zero runtime overhead for an arbitrary component.

## Target boundary

| Target | Current boundary |
| --- | --- |
| React | Resolved action/task commits; retained ownership and task support remain on the general path |
| Vue 3 / Vue 2 | Resolved action/task commits and publication cells; task continuations use shared split plans |
| Web Components | Resolved action/task commits; element lifecycle, input binding and task support remain |
| GPUI | Resolved action/task commits and shared task continuation data; unsupported connections, observers and unmounted callbacks diagnose |
| Flutter | Experimental probe; readonly views and direct local writes; tasks, staged transactions and deferred effects diagnose |

All current emitters build text through `CodeWriter`. GPUI returns Rust source directly from TypeScript; it does not invoke a `syn`/`quote`/`prettyplease` generator or formatter. Target compilers and real consumer tests remain necessary to validate generated programs.

## Verification and remaining work

Run the focused semantic checks before changing the passes:

```sh
node --test packages/compiler/test/producer-fail-closed.node-test.mjs
node --test packages/compiler/test/domain-lowering.node-test.mjs
node --test packages/compiler/test/middle-end.node-test.mjs
node --test packages/compiler/test/segment-reentry.node-test.mjs
node --test packages/compiler/test/task-publication-fields.node-test.mjs
node --test packages/compiler/test/vue-staged-observers.node-test.mjs
node --test packages/compiler/test/gpui-segments.node-test.mjs
```

Tests must check outcomes and order, including multiple signals, early-return helpers, helper failure, task signals, and values carried over successive awaits. A matching source snapshot alone cannot establish those behaviors.

Remaining architecture work includes reducing general-path runtime mechanisms where their preconditions are absent and separating host selection from text printing. The [simplification plan](slim-90-plan.md) tracks these boundaries without imposing source-byte ceilings.
