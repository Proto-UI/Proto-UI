# Compiler 90% Slimming Runbook (6 Tier-1 Targets: `1,736 KB -> ~197 KB`)

> **Branch**: `refactor/compiler-slim-90` (branched from `origin/main` @ `7f4cf502d`) **Constraint**: Preserve independent Proto 0.4 semantics and all six Tier-1 targets (`react`, `vue3`, `vue2`, `web-components`, `gpui`, `flutter`). Retire Qt Quick only. Never shift compiler code into `packages/modules` without deleting the duplicated implementation — net monorepo bytes must drop alongside `packages/compiler`.

## 1. Exact Baseline vs. Target Budget

Measured on `HEAD` (`7f4cf502d`, excluding `test/`, `tests/`, `*.md`, `*.json`, `*.toml`, `*.lock`):

| Bucket | Baseline Bytes | Files | Target Bytes | Target Structure | Delta |
| --- | --: | --: | --: | --- | --: |
| `src/probes` (old Flutter/Qt probes) | 116,412 B (113.7 KB) | 7 | 0 B | Delete experimental probe layer; retire Qt Quick | -100.0% |
| Flutter Tier-1 (`emit/flutter` + `support/flutter`) | 19,574 B (19.1 KB support) | 1 | ~21 KB | `src/emit/flutter.ts` + `targets/flutter.ts` (~16 KB) + `proto_support.dart` (~5 KB) | -81.5% vs legacy |
| `targets/validation` + `targets/gpui/src/check*` | 252,334 B (246.4 KB) | 19 | ~2 KB | Construct-validates-once in producer; keep `targets/validate.ts` shim | -99.2% |
| `targets/*` core IR & tables | 48,257 B (47.1 KB) | 8 | ~11 KB | `src/ir.ts` (~5 KB) + `src/capabilities.ts` (~6 KB) | -76.6% |
| `src/frontend` + `src/cli*` + `source-manifest.ts` | 141,754 B (138.4 KB) | 13 | ~22 KB | `src/frontend.ts` + CLI/index (with `flutter` wired) | -84.1% |
| `src/producer` | 290,800 B (284.0 KB) | 14 | ~28 KB | `src/producer.ts` (TS AST -> Structured HIR directly) | -90.1% |
| `src/middle` | 104,319 B (101.9 KB) | 11 | ~10 KB | `src/middle.ts` (single-pass structured analysis) | -90.2% |
| `targets/typescript` + `react` + `vue*` + `web-components` | 407,941 B (398.4 KB) | 28 | ~55 KB | `emit/code-writer.ts`, `ts-common.ts`, `react.ts`, `vue.ts`, `web-components.ts` | -86.2% |
| `targets/gpui/src/*` (excl. `check*`) | 165,024 B (161.2 KB) | 13 | ~22 KB | `src/emit/gpui.ts` (TS emits Rust directly; delete Rust generator crate) | -86.4% |
| `src/support` + `support/gpui` | 204,033 B (199.3 KB) | 30 | ~16 KB | Deduplicate with `packages/modules/*/src/web`; ~10 KB TS + ~6 KB Rust glue | -92.0% |
| `prelude/*.d.ts` | 27,184 B (26.5 KB) | 2 | ~10 KB | Slimmed `authoring.d.ts` + `proto.d.ts` | -62.3% |
| **TOTAL (6 Tier-1 Targets)** | **1,777,640 B (1,736.0 KB)** | **147** | **~197 KB** | CI budget gate `<= 220 KB` (stretch `<= 190 KB`) | **-88.7%** |

## 2. Seven Core Architectural Decisions

1. **Structured HIR (`src/ir.ts`, ~5 KB), NO CFG and NO raw `ts.Block`**:
   - Strict acyclic dependency order: `frontend -> producer -> ir -> middle -> emit/*`.
   - Loop-free Proto actions lower directly to Structured HIR (`Stmt`: `let | if | match | return | set | emit | call | await | fail`; `Expr`: `lit | ref | prop | state | context | derived | bin | unary | field | record | list | cond | call | capOp`).
   - Eliminates `producer/behavior-flow.ts`, `middle/structure.ts`, `targets/typescript/block-behavior.ts`, `probes/flutter/cfg.ts`, and dual general-lowering paths.

2. **Declarative Capability Registry (`src/capabilities.ts`, ~6 KB)**:
   - Replace hardcoded UI-specific fields in `ComponentBody` (`anatomy`, `presentation`, `nativeControl`, `traits`, `materialRules`, `nativeTag()`) with unified `capabilities: CapabilityUse[]`.
   - Adding a new component capability registers bindings in the capability table instead of editing IR, validators, middle-end, and all 6 emitters.

3. **Ordered-Commit Semantics Without 4x Branch Duplication (Preserving `asHook` Composition)**:
   - Inline composed `defineAsHook` helpers at Structured HIR level so cross-hook state writes still commit together atomically.
   - Replace `segments.ts` 4x branch-tail duplication and mid-action rollback with compile-time write-before-emit ordering enforcement and a ~60-line structured publication planner for Vue sync cells.

4. **Pay-Only-For-What-You-Use Runtime**:
   - Single-pass `src/middle.ts` computes `needsSyncRecord`, `observedFields`, `usedCapabilities`, `reads/writes`, and Rust `lastUse`.
   - Simple components emit bare `useState`, `ref`, `#field`, Rust struct fields, or Dart `State` fields with zero instance record, zero action queue, zero input lease, and zero runtime type checks.

5. **Tagged-Template `CodeWriter` + Unified Vue 2/3 Emitter**:
   - Replace `ts.factory` AST builders (~398 KB) with ~3 KB `CodeWriter` + ~14 KB `emit/ts-common.ts`, ~10 KB `emit/react.ts`, ~14 KB unified `emit/vue.ts` (Vue 3 + Vue 2.6), and ~14 KB `emit/web-components.ts`.
   - Output validity verified by `tsc --noEmit` and Chromium consumer tests.

6. **TS-to-Rust GPUI Emitter + Deduplicated Host Primitives**:
   - Delete `packages/compiler/targets/gpui/` (254.5 KB Rust crate); emit formatted Rust from `src/emit/gpui.ts` (~22 KB) verified by `cargo test` in `packages/compiler/test/consumers/gpui/`.
   - Consolidate duplicate UI primitives in `packages/compiler/src/support/*` with `packages/modules/*/src/web` into shared zero-Adapter host primitives so Adapter and Compiler share one implementation.

7. **Promote Flutter / Dart to First-Class Tier-1 Target (`<= 21 KB`)**:
   - Replace legacy `src/probes/flutter*` and the global `_pending` queue in `support/flutter/proto_support.dart` (710 lines) with `src/emit/flutter.ts` + `src/targets/flutter.ts` (~16 KB) consuming Structured HIR + `CodeWriter`, plus ~5 KB thin `proto_support.dart` glue.
   - Emit idiomatic Dart `StatefulWidget` / `State` / `setState` / `InheritedWidget` / `ValueKey` / owned `Future` tasks / Flutter capability bindings.
   - Wire `'flutter'` across `PROTO_TARGETS`, `COMPILER_STATUS.targets.flutter`, `selectExternBindings` (`flutter: { import, name }`), CLI `--target flutter`, `packages/compiler/package.json` (`./targets/flutter`), and `packages/app` (`emitFlutter`).

## 3. Preserved External Entrypoints (`packages/compiler/package.json` & `packages/app`)

Keep these public package exports working (plus new `./targets/flutter`):

- `.` / `./browser` (`COMPILER_STATUS` with `targets.flutter`)
- `./frontend` (`createProtoProgram`, `analyzeProto`, `PROTO_TARGETS`, set `analysisComplete: true` once frontend rules complete)
- `./producer` (`produceComponentIR`)
- `./targets/validate` (`validateComponent`, `ComponentIRDiagnostic`)
- `./targets/extern-bindings` (`selectExternBindings`, `requireExternBinding`, including `flutter`)
- `./targets/{react,vue3,vue2,web-components,gpui,flutter}` (`emitReact`, `emitVue3`, `emitVue2`, `emitWebComponents`, `emitGpui`, `emitFlutter`)

## 4. Neon Swarm Work-Package Sharding Plan

All workers use **Gemini 4 Neon** and `workspace: "share"` with strict non-overlapping file ownership:

### Stage 1: `core-pipeline` (1 worker, lands first)

- **Budget**: `<= 85 KB`.
- **Gate**: Frontend, lint, producer, middle-end, and extern-bindings tests pass; `ComponentIR`, `CapabilityUse`, and `flutter` target registry contracts freeze and merge to `refactor/compiler-slim-90`.

```text
Owns:
  src/ir.ts, src/capabilities.ts, src/frontend.ts, src/producer.ts, src/middle.ts
  src/emit/code-writer.ts, src/emit/ts-common.ts
  src/targets/validate.ts, src/targets/extern-bindings.ts
  src/index.ts, src/editor.ts, src/cli-entry.mjs, src/compile-cli.mjs, src/lint-cli.mjs
  prelude/*
Deletes:
  src/probes/, src/targets/validation/
  old src/frontend/*, src/producer/*, src/middle/*, src/source-manifest.ts
```

### Stage 2: 5 Parallel Target Emitters (after Stage 1 merges)

| Worker | Owned Files | Deleted Legacy Paths | Budget | Acceptance Gate |
| --- | --- | --- | --- | --- |
| `emit-react` | `src/emit/react.ts`, `src/targets/react.ts`, `src/support/react.ts` | `src/targets/react/*`, `src/support/react/*` | `<= 15 KB` | React tests + Toggle `< 2x` handwritten |
| `emit-vue` | `src/emit/vue.ts`, `src/targets/vue3.ts`, `src/targets/vue2.ts` | `src/targets/vue/*`, `src/targets/vue2/*`, `src/targets/vue3/*` | `<= 15 KB` | Vue 3 + Vue 2 tests pass |
| `emit-wc` | `src/emit/web-components.ts`, `src/targets/web-components.ts`, `src/support/element.ts` | `src/targets/web-components/*` | `<= 18 KB` | Web Components tests pass |
| `emit-gpui` | `src/emit/gpui.ts`, `src/targets/gpui.ts`, `support/gpui/*` | `packages/compiler/targets/gpui/` | `<= 28 KB` | `gpui-target`, `gpui-segments`, consumer `cargo test` |
| `emit-flutter` | `src/emit/flutter.ts`, `src/targets/flutter.ts`, `support/flutter/proto_support.dart`, `test/flutter-target.node-test.mjs` | `test/probe-flutter.node-test.mjs` | `<= 21 KB` | `flutter-target.node-test.mjs` passes (+ `dart` checks if SDK present) |

### Stage 3: 2 Parallel Integration Workers (after Stage 2 merges)

| Worker | Scope & Ownership | Acceptance Gate |
| --- | --- | --- |
| `dedup-primitives` | Consolidate `src/support/*` UI logic with `packages/modules/*/src/web` into shared zero-Adapter host primitives (`<= 10 KB` TS glue left) | Adapter + Compiler Chromium host tests pass; net monorepo bytes drop |
| `verify-library` | Update `packages/app` (incl. `flutter`), add `<= 220 KB` CI byte gate (stretch `<= 190 KB`), run 6-target official library matrix and 3,078 export scan | All package & `packages/app` tests pass; zero bloat-shifting |

## 5. Absorbed Handoff Items (Post-`98184f2a4`)

Work absorbed from the `98184f2a4` main-sync handoff maps directly onto our slimming stages:

| Handoff Item | Target Stage / Owner | Execution Decision |
| --- | --- | --- |
| `origin/main` `98184f2a4` (`#2258`–`#2260`, `#2250`, `#2237`) | Coordinator (post-Stage 1) | Merge `origin/main` into `refactor/compiler-slim-90` right after Stage 1 lands and before Stage 2 worktrees fork |
| PR `#2237` (`--minimum-react 19.2`) + `PR2237-NATIVE-RESIDUE-001` | Stage 2 `emit-react` / Stage 3 `verify-library` | Carry `--minimum-react 19.2` import split into `emit/react.ts`; record earlier-React (`18.3–19.1`) support under `NATIVE` in `D-COMPILER-FOUNDATION-0001.md` |
| GPUI Waves 1–3 native lowering | Stage 2 `emit-gpui` | Superseded by `src/emit/gpui.ts` emitting native Rust directly (retiring `targets/gpui/src/check.rs`) |
| Official 0.3 prototype migration (`0 / 3,078`, `authoring.ts`, 4 shared-source fixes) | Stage 3 `verify-library` | Execute directly against the slim 6-target compiler, never against the retiring 1.73 MB compiler |
| Overlay `rAF` scroll throttle + `test:compiler-analysis` concurrency + English comments | `dedup-primitives` / all Stages | Throttle capture `scroll` with `rAF` in `packages/modules/overlay/src/web/index.ts`; set `--test-concurrency=2`; use English-only comments in `packages/compiler/src/` |
| PR `#2261` (`packages/cli`) & `0.4.0-alpha.*` publishing | Separate / Post-Stage 3 | `#2261` is orthogonal; un-privatizing and publishing `0.4.0-alpha.*` waits until all 6 Tier-1 targets pass Stage 3 |

Container verification defaults: pass `--test-concurrency=2` on `node --test`, use `TMPDIR=/tmp`, and pin `RUSTUP_TOOLCHAIN=1.98.1-x86_64-unknown-linux-gnu` for isolated Cargo tests.
