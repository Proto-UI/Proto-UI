# Compiler simplification plan

[Compiler 99](https://github.com/Proto-UI/Proto-UI/issues/2519) measures shared behavior in working hosts. Replay one async Tabs recording on React, Vue 2, Vue 3, Web Components, GPUI and Flutter. Apply that method to Shenko and Verdant before extending the host surface.

## Scope & Limits

The [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) governs compiler semantics. The issue owns C01–C60, their evidence and completion count. The work below extends those checks without rescoring prior runs. Five official targets are partial. Flutter, the sixth, is in pre-acceptance. Qt/C++ stays an extension probe.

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
| Source printing | Native TypeScript, Rust and Dart ASTs for the six official targets | Keep decisions in checked passes and test the emitted behavior. Enforce the [printer rules](review-rules.md) against text assembly and reparsing |
| Runtime support | Reached modules and native crates | Remove mechanisms proven unnecessary for a component, using equivalent host baselines |

The [middle-end description](middle-end.md) names the checked pass plan, consumed target descriptions and independently lowered reference subset. The reference owns a test scheduler and stays outside production artifacts. Remaining native realization choices and complete reference coverage are still implementation work.

## Cross-host acceptance for Compiler 99

| Existing scope | Next check | Evidence |
| --- | --- | --- |
| C20–C22, C30–C31, C48, C51 | Replay [async Tabs](../../packages/compiler/test/fixtures/tabs-replay.json) in Chromium, a GPUI test app and a Flutter widget test. Keep the inputs separate from the expected observations. | First differing step and host, including a wrong result all targets could share. Flip the post-await check in each artifact and verify that it fails at the expected step. |
| C23–C36 | Extend the recording pattern to a second unrelated interaction before sharing a runner. Use the same source and independent expectations across applicable targets, including Adapter and upstream checks where contracts overlap. | Record run, rejection, skip and unsupported capability separately for every family and target. Exercise focus, semantics and disposal in the real hosts. |
| C37–C42 | Identify the most expensive retained support, duplicate work and regeneration in a real feature. Move pure work out of the event path only when captures and ownership allow it. | Compare cold, warm and one-edit builds, retained bytes, and p50/p95 interaction latency on identical inputs. Report the 10× speed goal per named workload and track maintainable source reduction separately. |
| C43–C45 | Change one rule in the list and edit fixture without changing either binding. Then run [Shenko and Verdant](application-consumers.md) through their own manifests. | Show the intended change in both generated test apps. Capture application adoption and host-specific visual and input checks separately. |
| C46 | If either application needs a foreign calling convention, evaluate a static library behind an explicit C ABI as an extension experiment. | Generate bindings from checked declarations. Check version mismatch, two instances, reentry, strings, ownership, rollback and disposal. Compare cost against direct host output before admission. |
| C55, C60 | Repeat recorded scenarios on the candidate and report the actual tools and target versions. | Keep generation, type check, execution, visual quality and packaging results distinct. Missing execution leaves its check open. |

### What stays portable

Headless tests supply time, inputs, provider changes and completions. Checked plans own decisions about selection, publication, failure and ownership. Bind actual focus, IME, capture, accessibility, scheduling and painting in the host.

Include host-callable entries in reachability before pruning. Derive audit explanations and emission from the same facts. Keep the independent reference and its scheduler out of the shipped artifact.

For each hand-written workaround in [the architecture review](https://github.com/Proto-UI/Proto-UI/issues/3332), name the missing capability, the code to delete and the behavior that will prove the replacement. Remove the workaround with the replacement. A second consumer should reuse the capability without another name check or a target-specific business rule.

### Material and design checks

For C29 and [the material benchmark](https://github.com/Proto-UI/Proto-UI/issues/2538), start with the [optical model](../models/liquid-glass/generate.mjs). Trace the reads of a tinted control through the existing effect passes. Omit unused blur only when no visible output consumes it. Keep a wide shadow that still reads the source.

Compare a moving background, a theme change, a source resize and reduced transparency. Require equivalent pixels within a declared tolerance and measure draw count, readbacks and frame time on the same hardware. Report opaque fallback separately.

Use each application's type scale, spacing and interaction conventions. Compare legibility, keyboard focus, motion and recovery states on real screens. Treat platform references as evidence about behavior and usability. Design the composition and assets for each application.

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
node --test packages/compiler/test/gpui-react-longitudinal-differential.node-test.mjs
node --test packages/compiler/test/slim-budget.node-test.mjs
node --test packages/compiler/test/producer-fail-closed.node-test.mjs
node --test packages/compiler/test/middle-end.node-test.mjs
node --test packages/compiler/test/flutter-target.node-test.mjs
NODE_OPTIONS=--max-old-space-size=4096 corepack pnpm@10.32.1 check:types:packages
```

Run real host traces for changed native behavior. Keep broad browser and native acceptance suites in their established lanes; add a local test when it distinguishes a concrete semantic risk.
