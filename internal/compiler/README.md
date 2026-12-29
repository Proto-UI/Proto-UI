# Proto compiler

The private 0.4 compiler records setup and lowers typed behavior into native host source. Shared checked passes own synchronous helper expansion and action/task commit ordering; target completeness remains partial.

## Scope & Limits

The catalog owns semantics. The foundation and authoring contracts remain draft while complete implementation and independent conformance are outstanding. This page describes current code and links to the actual entry points. Existing Adapter behavior and historical compiler receipts do not establish completion of this compiler.

## Specification and implementation

| Source | Responsibility |
| --- | --- |
| [Foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) | Language, value, transaction, task, lifetime and target obligations |
| [Authoring contract](../../spec/contracts/C-COMPILER-AUTHORING-0001.yaml) | Explicit setup, action, view and capability declarations |
| [Lint contract](../../spec/contracts/C-COMPILER-LINT-0001.yaml) | Source validity, completeness and target diagnostic boundaries |
| [Foundation traces](../../spec/tests/T-COMPILER-FOUNDATION-0001.yaml) | Independent expected observations |
| [Package README](../../packages/compiler/README.md) | Current API, CLI, target limits and verification commands |
| [Compatibility and migration](../../packages/compiler/docs/compatibility-and-migration.md) | Supported authoring API, 5-target ABI guarantees, toolchain version matrix, rejection policy, and 0.3-to-0.4 migration guide |
| [Middle end](middle-end.md) | Implemented checked passes, commit representation and shared analyses |
| [Compiler 99 plan](slim-90-plan.md) | Cross-host replay, removal of special cases, material costs and native acceptance |
| [Authoring surface](authoring-surface.md) | Setup recording and runtime-function lowering boundaries |
| [The GPUI host](gpui-host.md) | Anatomy parts and lookups, names from slots, literal types, and input |
| [Review rules](review-rules.md) | Required reading for compiler changes: what must not drift, how a change is checked against the runtime, and the debt that may only fall |
| [Setup execution](setup-execution.md) | The decision to execute `setup` with a recording `def`, and the slices that replace the static setup walker |
| [Flutter host](flutter-host.md) | Anatomy parts, when their actions run, and what Flutter does not compile |
| [Styles that read a state](style-variables.md) | `var(--pui-<state>)`: who publishes it, and when it is an error |

## Current pipeline

The frontend reuses TypeScript parsing, symbols, module resolution and types. The producer executes reached modules and setup with a recording authoring API. Actual captured values retain their closure identity; actions and renderer functions remain statically lowered.

The validator rejects unknown references, invalid phases, missing types and malformed declaration edges. A checked pass manager validates prerequisites and each domain, occurrence, action-expansion, controlled-input, segment and host-selection boundary. Successful action paths and task suspension/return boundaries contain explicit commit fields and ordered effects before reaching a target.

Shared Web expressions and imports use TypeScript factory nodes and its official printer. The scalar local React realization constructs a complete synthetic source file, without parsing a generated source unit. GPUI and Flutter print Rust and Dart syntax trees. The [architecture checks](review-rules.md) guard against rebuilding programs from strings.

### Shared decisions and native paths

`TaskPlan` records suspension branches, carried locals, segment storage and each commit's static publication group. Runtime support implements required host ownership, reentry, Context and task scheduling. The capability registry owns both portable declaration keys and each target's supported option slice; the middle end checks them before host emission.

All four Web targets and the Flutter probe use a support-free path when shared analysis proves the component has only local scalar state and native button input. Public action results retain their types through immediate execution and queued completion. Failed publication and failed effect delivery remain distinct outcomes.

## Targets and verification

| Host | Status |
| --- | --- |
| React | Partial target with source and real-browser consumer suites |
| GPUI | Partial target with native observers, view-epoch cleanup, typed action outcomes and root input and window-global pointer input |
| Vue 3 / Vue 2 | Partial targets sharing commit and publication analysis |
| Web Components | Partial target with native element lifecycle and shared commits |
| Flutter | Sixth official target in pre-acceptance with shared commits, view-owned tasks, native view epochs, global pointers and real SDK consumers; missing slices diagnose |

Start with the [async Tabs replay](application-consumers.md#existing-shared-workflow) on React, Vue 2, Vue 3, Web Components, GPUI and Flutter. Use the same authored source for independent host traces. Check operand evaluation, publication, signal order, helper failure, successive awaits and owner retirement. Source snapshots and agreement between two generators are supplementary evidence.

```sh
node --test packages/compiler/test/producer-fail-closed.node-test.mjs
node --test packages/compiler/test/middle-end.node-test.mjs
node --test packages/compiler/test/segment-reentry.node-test.mjs
node --test packages/compiler/test/flutter-target.node-test.mjs packages/compiler/test/flutter-segments.node-test.mjs
```

Independent reference tests lower semantic HIR to test-only closures and a separate scheduler. They cover rollback, observer ordering, reentry, keyed children, logical Context, local input deadlines and view or instance tasks without importing production passes or support. Real consumers test physical rendering and native capabilities.

Source size is reported without an upper bound. A real handwritten React Toggle now shares types and independent browser traces with generated output. The [consumer measurements](application-consumers.md) report artifact and runtime costs without extrapolating to the full library. The [implementation checklist](atomic-lowering-completion.md), [official library gap map](prototype-03-gap-map.md), and [consumer intake](consumers/README.md) retain the broader completion obligations.
