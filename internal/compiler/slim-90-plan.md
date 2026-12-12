# Compiler simplification plan

Simplify the compiler by giving each semantic decision one owner and measuring generated behavior. Source byte counts and file counts are informational; they do not determine architecture or acceptance.

## Scope & Limits

The [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) owns the five required targets and their semantics. React, GPUI, Vue 3, Vue 2 and Web Components remain partial implementations. Flutter is an experimental probe. This page replaces the former 90% source-reduction runbook; its guessed byte quotas and six-target completion claims are retired.

## Current architecture

| Concern | Current owner | Remaining work |
| --- | --- | --- |
| Setup semantics | Recorded execution in `setup-run.ts` | Expand supported recording boundaries through discriminating source tests |
| Captured values | Explicit values and per-closure environments in `producer.ts` | Broader runtime-expression lowering without reinterpreting setup |
| Unknown source inputs | Producer diagnostics for unrecognized tags, options, schemas, lifecycle operations and handles | Extend the same fail-closed rule to each newly supported operation |
| IR correctness | Strict validator before and after rewrites | Keep type, reference, effect and ownership checks aligned with new IR forms |
| Synchronous helper calls | `expandActionHelpers` | Reduce duplicated continuations while preserving call-site return semantics |
| Publication and effects | `resolveSegments` and explicit `commit` | Optimize staged values only where reads, failure and notifications remain equivalent |
| Owned task suspension and publication | Shared `TaskPlan` with static field groups, target continuation emission | Reduce duplicated host scheduling construction and expand independent traces |
| Capability declarations and availability | `CAPABILITY_REGISTRY`, checked by the middle end | Implement missing native bindings and update their supported option slices together |
| Domain synthesis | Focus/preferences in `lowerDomains`; controlled inputs in `lowerControlledInputs` | Keep newly implemented portable domains in checked middle passes |
| Source printing | Factory-built Web expressions/imports and complete local React modules; general shells retain `CodeWriter` | Finish general TypeScript, Rust and Dart AST lowering |
| Runtime support | Reached modules and native crates | Remove mechanisms proven unnecessary for a component, using equivalent host baselines |

The [middle-end description](middle-end.md) names the checked pass plan, consumed target descriptions and independently lowered reference subset. The reference owns a test scheduler and stays outside production artifacts. Remaining native realization choices and complete reference coverage are still implementation work.

## Implementation order

### 1. Keep unknown values visible

Unsupported source lowering reports compiler-missing; invalid authoring operations report source-invalid; unavailable host implementation reports backend-missing. All prevent the requested emission. Assertions such as `as any` cannot create a renderer, event, lifecycle operation or capability.

The producer retains actual captured values instead of fabricating TypeScript literals. Runtime-dependent renderers and actions stay statically analyzed in their declared phases. Executing setup is not permission to sample a runtime branch at build time.

### 2. Keep segment semantics shared

Synchronous actions publish through explicit commits. Helper size, helper early returns and target language cannot change that ordering. Verification runs after each rewrite, and every expression occurrence has its own identity for ownership analysis.

Test signals, cancellation, start effects, failures and carried locals on both sides of suspension. Keep earlier committed effects intact when a later segment fails. Expand independent reference traces before optimizing the representation.

### 3. Make host costs conditional

Record why a component needs an ownership lease, reentry queue, synchronous snapshot, observer subscription or task scheduler. Remove a mechanism only when its absence preserves the observable contract. Compare the result with a handwritten host component that supports the same public interface and lifetime semantics.

Text validation at an external input boundary, task cancellation and logical child ownership have different purposes. Their costs must be reported separately rather than covered by a blanket zero-overhead claim.

### 4. Keep capability support honest

The registry defines portable capability kinds, metadata and authored option names, together with each target's implemented input, callback and policy slice. Shared target analysis checks the supplied declaration. Printers own concrete widget and event bindings and consume the admitted declaration.

GPUI implements observers, view epochs and root input plus window-global pointers; global keys and unavailable event facts diagnose. Flutter remains a probe with shared commits, view-owned tasks, native epochs and scoped global pointers. Both targets reject supplied capability options they cannot implement. A placeholder callback or ignored declaration cannot count as a host implementation.

### 5. Refactor for readability

Compiler source participates in normal Prettier formatting. Split large producer and emitter functions by semantic responsibility when doing so removes coupling. Descriptive names, comments and module boundaries are ordinary engineering tools, not byte-budget regressions.

Delete an obsolete semantic path when its replacement lands. Do not keep a second printer-side transaction algorithm to satisfy a historical output snapshot.

## Measurements and gates

`test/slim-budget.node-test.mjs` retains its path for workflow compatibility. It reports source bytes and file count without upper bounds. It no longer strips whitespace or comments and calls the result semantic size. The dependency-free workflow is named **Compiler source inventory**.

| Measurement | Purpose |
| --- | --- |
| Source bytes and file count | Reviewable inventory and trend only |
| Formatted source and package boundaries | Maintainability and import ownership |
| Semantic traces | Same reads, writes, effects, failure and lifecycle observations |
| Native compilation | Generated TypeScript, Rust and selected probe syntax/type validity |
| Consumer artifact size | Actual retained production code, including reached support |
| Initialization and interaction cost | Cost against an equivalent handwritten host implementation |
| Cold, warm and incremental compile time | Compiler performance on the same source and capability scope |

Set an artifact or performance budget only after an equivalent-semantics baseline exists. A faster or smaller program that drops an event or changes failure behavior is an incorrect compilation.

## Focused commands

```sh
node --test packages/compiler/test/slim-budget.node-test.mjs
node --test packages/compiler/test/producer-fail-closed.node-test.mjs
node --test packages/compiler/test/middle-end.node-test.mjs
node --test packages/compiler/test/flutter-target.node-test.mjs
NODE_OPTIONS=--max-old-space-size=4096 corepack pnpm@10.32.1 check:types:packages
```

Run real host traces for changed native behavior. Keep broad browser and native acceptance suites in their established lanes; add a local test when it distinguishes a concrete semantic risk.
