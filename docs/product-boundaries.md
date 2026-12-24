# Proto UI product boundaries (0.3 vs 0.4)

Proto UI has two separate product surfaces today: the published **0.3 runtime/Adapter train** and the in-development **0.4 native compiler train**. Use this page to decide which surface a task, consumer, or CI check belongs to. Protocol semantics remain owned by [spec entities](../spec/README.md).

## Quick answers

| Question | Current answer | Canonical source |
| --- | --- | --- |
| What is 0.3? | Stable runtime/Adapter release (`0.3.0`, tag `v0.3.0`, npm `latest`): 47 public `@proto.ui` packages sharing one exact version, built around Prototype -> runtime Adapter -> Host component. | [V-PROTO-UI-0012](../spec/versions/V-PROTO-UI-0012.yaml), [0.3.0 release notes](../internal/releases/0.3.0/release-notes.md) |
| What is 0.3 not? | Not the native compiler release and not a static-code-only toolchain: compiler rebuild, app layer, non-Base/Shadcn/Brutalist/Lucide UI families, and GPUI native obligations were deferred to 0.4. | [V-PROTO-UI-0012](../spec/versions/V-PROTO-UI-0012.yaml), [0.3 plan](../internal/governance/release-0.3-plan.md) |
| Is the 0.4 compiler for end users? | For prototype authors and native-target consumers to evaluate and build with in the workspace. It is alpha/draft (`0.4.0-alpha.0` draft train, compiler contracts still draft, five targets `partial` plus Flutter at pre-acceptance `probe` stage), not a stable compatibility promise. | [V-PROTO-UI-0016](../spec/versions/V-PROTO-UI-0016.yaml), [compiler README](../packages/compiler/README.md) |
| Can the compiler be installed standalone? | Not from npm today. `@proto.ui/compiler` is `private: true`, has no `version` and no `bin`, and exports `./src/*.ts`. Run it from a workspace checkout on Node.js 24 after building its public dependencies. | [compiler package.json](../packages/compiler/package.json), [compiler README](../packages/compiler/README.md) |
| May the compiler change the 0.3 runtime? | No. Existing `v0.3` prototypes run unchanged on published `v0.3` runtime Adapters. The compiler consumes `@proto.ui/core/authoring` and emits native host source; it must not patch or silently drift 0.3 runtime behavior. | [Compatibility and migration](../packages/compiler/docs/compatibility-and-migration.md), [review rules](../internal/compiler/review-rules.md) |
| Is GPUI officially supported or experimental? | Split by train: GPUI is **not** in the 0.3 stable Web Adapter commitment (`@proto.ui/adapter-gpui-peer` is private). In the 0.4 compiler it is one of the **six official targets** with a locked host ABI, at **`partial`** completion (not `probe`, and not a finished stable release promise). | [Compatibility and migration](../packages/compiler/docs/compatibility-and-migration.md), [0.3 plan](../internal/governance/release-0.3-plan.md) |
| Is Vue 2 officially supported or compatibility-only? | **Officially supported** in both trains, not an experimental probe: 0.3.0 published `@proto.ui/adapter-vue2` (Vue 2.6), current launch governance puts it in `launchCommitmentPackages`, and compiler target `vue2` is one of the six official targets at `partial` completion. | [launch-package-governance.json](../internal/governance/launch-package-governance.json), [Compatibility and migration](../packages/compiler/docs/compatibility-and-migration.md) |

## 0.3 surface and version identity

- **Release identity**: `V-PROTO-UI-0012` (`status: active`, `channel: stable`, `npmDistTag: latest`) governs `0.3.0`. All 47 public `@proto.ui` packages share exact version `0.3.0` and an immutable spec snapshot digest. `V-PROTO-UI-0012` links to commit `1e3ecdd` and tag `v0.3.0`.
- **Architecture**: components run through runtime Adapters (`@proto.ui/adapter-react`, `@proto.ui/adapter-vue` for Vue 3, `@proto.ui/adapter-vue2` for Vue 2.6, `@proto.ui/adapter-web-component`) on top of `@proto.ui/core` and the module/runtime support packages. Applications scaffold and install with `@proto.ui/cli@0.3.0`.
- **Promised prototype libraries**: Base, Shadcn, Brutalist, and Lucide, plus the CLI and website surfaces. Other prototype libraries such as Duostrap and Liquid Glass are outside the 0.3 published commitment (for example, `@proto.ui/prototypes-liquid-glass` is marked `private: true` draft source).
- **What 0.3 explicitly leaves to 0.4**: the native compiler rebuild, app-layer surface, other UI library families, and independent native targets such as GPUI (`@proto.ui/adapter-gpui-peer` is `private: true` with no version and is excluded from the 47 public packages).

## 0.4 train and compiler boundary

- **Workspace version**: root `VERSION` is `0.4.0-alpha.0`. `V-PROTO-UI-0016` is still `status: draft` and `channel: prerelease` (target npm dist-tag `next`). Its identity criterion states that publication evidence (npm `next`, tag, GitHub prerelease) must be verified before it becomes active. Do not read `0.4.0-alpha.0` in a workspace manifest as proof of an npm publication.
- **47 public packages in 0.4**: [launch-package-governance.json](../internal/governance/launch-package-governance.json) classifies them into 9 `launchCommitmentPackages` (React, Vue 3, Vue 2, Web Components adapters, CLI, Base, Shadcn, Brutalist, Lucide), 4 `publicNonLaunchCommitmentPackages` (`adapter-base`, `core`, `types`, `hooks`), and 34 `internalOrDependencyDirectedPackages` (shared modules and internals). `@proto.ui/compiler` and `@proto.ui/adapter-gpui-peer` are outside those 47 (`private: true`).

### Who the compiler serves and how it is run

The compiler serves **prototype authors and consumers of generated native source** who want `Prototype protocol -> Compiler -> Host component code` instead of running the Web Adapter runtime. Root [README](../README.md) documents direct `.proto.ts` compilation to GPUI (`.rs`) and Flutter (`.dart`) and static compilation for Web targets.

Current entry points from a repository checkout with Node.js 24 and built public dependencies:

```sh
node packages/compiler/src/cli-entry.mjs --status
node packages/compiler/src/cli-entry.mjs compile packages/prototypes/shadcn/src/button/button.proto.ts --target gpui --name ShadcnButton --out shadcn_button.rs
```

Library consumers inside the workspace import subpaths such as `@proto.ui/compiler/frontend`, `/producer`, `/middle`, and `/targets/*` (for example `emitReact`). Outside the repository there is no supported npm installation of `@proto.ui/compiler` today: it is private, has no `version` or `bin` entry, and its `exports` map points to TypeScript `src/*.ts` rather than built `dist/*.js`. Any future standalone npm distribution requires a separate release decision that gives it a public package policy, built `dist` exports, and publication receipts.

### Non-drift contract with 0.3 runtime

- Published `v0.3` prototypes continue to run unchanged on `v0.3` runtime Adapters; the 0.3 spec snapshot and package versions are immutable.
- The compiler consumes the closed-world authoring surface `@proto.ui/core/authoring` (14 portable value exports plus `Definition` namespaces), not 0.3 runtime internals. Portable `.proto.ts` files that import 0.3 `@proto.ui/core` runtime APIs are rejected with located diagnostics.
- Compiler review follows "a compiler diagnostic is preferable to successful emission with different behavior". Compiler code must not modify 0.3 Adapter/runtime semantics to make an output pass, and upstream or adapter behavior changes are treated as explicit parity decisions, never silent patches.

## Target support matrix across trains

| Target | 0.3 stable runtime/Adapter train | 0.4 compiler target tier | 0.4 compiler ABI status |
| --- | --- | --- | --- |
| React | Official published adapter | Official target | `partial` (locked ABI) |
| Vue 3 (`vue`) | Official published adapter | Official target | `partial` (locked ABI) |
| Vue 2.6 (`vue2`) | Official published adapter (`@proto.ui/adapter-vue2`) | Official target | `partial` (locked ABI) |
| Web Components | Official published adapter | Official target | `partial` (locked ABI) |
| GPUI | Outside 0.3 commitment (`adapter-gpui-peer` private) | Official target (Rust host code) | `partial` (locked ABI) |
| Flutter | Outside 0.3 commitment | Official target (pre-acceptance, `probe` stage label) | Sixth official target; not yet passed acceptance and ABI not locked end-to-end; missing capabilities fail closed |

Locked compiler host ABIs live in `TARGET_DESCRIPTIONS` (`packages/compiler/src/target-description.ts`) and are guarded by `packages/compiler/test/c59-version-compat-migration.node-test.mjs`. "Official (`partial`)" means the target tier is official and its public ABI is pinned, while feature slices outside that partial surface reject with diagnostics until complete. Per the maintainer decision (2026-12-22, refined 2026-12-24), all six targets in `PROTO_TARGETS` (React, Vue 3, Vue 2, Web Components, GPUI, and Flutter) are official compiler targets. Flutter is the sixth official target: its `probe` value in `COMPILER_STATUS.targets` is the pre-acceptance stage label, not an experimental or non-official tier, and pre-acceptance status never counts as passed acceptance. `qt-cpp` (Qt Widgets C++) is the only non-official extension probe and sits outside `PROTO_TARGETS`. (`scripts/ci/compiler-matrix-report.mjs` keeps its historical C55 matrix `OFFICIAL_TARGETS` and `PROBE_TARGETS` accounting buckets unchanged, with Flutter's pre-acceptance cells in `PROBE_TARGETS` and never counted as passed official C55 cells.)

## How the boundary maps to tests and CI

- Changes to 0.3 Adapter/runtime behavior are validated by the runtime, adapter, module, and consumer test suites and the strict package-budget and release gates for the 0.3 commitment.
- Changes to compiler semantics and target lowering belong to compiler gates (`check:compiler-gates`) and compiler review rules. Compiler fixtures and pre-acceptance (`probe` stage) outputs must not redefine the release scope of 0.3 stable packages, and 0.3 release acceptance does not depend on closing deferred 0.4 compiler obligations.
- Package release scope is read from [launch-package-governance.json](../internal/governance/launch-package-governance.json) and version entities, never inferred solely from directory location or from whether a manifest has a `version` field.
- **Logical isolation across surfaces (0.3 adapters, 0.4 compiler, probes, docs/site, release CI):**
  - Directory and manifest boundary: `packages/adapters/*` and `packages/core` serve the 0.3 runtime train, `packages/compiler` is a `private: true` 0.4 package outside `launchCommitmentPackages`, pre-acceptance and probe stages stay out of 0.3 release acceptance, extension probes such as `qt-cpp` sit outside `PROTO_TARGETS`, and `apps/www` hosts the docs/site surface. Release closure is governed by `launch-package-governance.json` and `check:package-hygiene` (keeping `private` packages out of the public release closure and verifying `exports` targets), never guessed from directories.
  - CI event and dependency boundary in `.github/workflows/ci.yml`: PR updates run the lightweight `pr-typecheck` lane (`if: github.event_name == 'pull_request'`), with triggers and job guards audited by `scripts/ci/check-ci-schedule.mjs` and `scripts/ci/test/ci-scheduling-policy.test.mjs`. Full `test-*` suites, `production-suites`, `type-check`, `rust*`, `public_package_build`, and `release-*` lanes carry `github.event_name != 'pull_request'` and must not depend (directly or transitively) on PR-only jobs, so 0.3 adapter, 0.4 compiler, docs/site, and release lanes do not block one another on PRs. Compiler emission is also barred from dispatching on target or component-library names by `check:architecture-boundary` in PR CI.

## References

- [0.3.0 release notes](../internal/releases/0.3.0/release-notes.md)
- [Release 0.3 execution plan](../internal/governance/release-0.3-plan.md) and [owner scope decision](../internal/governance/release-0.3-list.md)
- [Launch package policy](../internal/governance/launch-package-policy.md)
- [Compiler package README](../packages/compiler/README.md) and [internal compiler notes](../internal/compiler/README.md)
- [Vue 2 adapter manifest](../packages/adapters/vue2/package.json) and [GPUI peer manifest](../packages/adapters/gpui-peer/package.json)
