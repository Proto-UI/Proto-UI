# Terminology ledger

This living ledger gives every campaign codename and internal shorthand a human-readable replacement, states whether it is public, and fixes the migration scope and deadline. Authors of new code, tests, and documents use the human-readable names immediately.

## Scope & Limits

This ledger governs naming and migration tracking for the project tidy-up plan; [spec entities](../../spec/README.md) remain the sole normative authority for protocol semantics. Public API and preset values keep their established spellings where consumers depend on them.

Upstream project names, license attributions, and frozen files under `internal/records/` retain their original wording as provenance. Renaming a test file changes its name and import sites while preserving every behavior and assertion it verifies.

## Term decisions

| Current name (当前名称) | Human-readable name (人类可理解名称) | Public (是否公开) | Retain (是否保留) | Replacement scope (替换范围) | Migration deadline (迁移截止时间) |
| --- | --- | --- | --- | --- | --- |
| `Finf`, `finf`, `FINF_*` | Development budget exception, rapid-development budget policy, and delivery quality entries | No. Internal policy and campaign label; already removed from CLI registry source, README files, non-record filenames, and active budget flags. | Retire codename in current docs, code, flags, and test names; keep in dated records and explicit guard-test fixtures. | CLI registry constants/filenames, policy doc, budget flag cutover, and non-record `finf-*` filenames are already landed (see mapping below). Env handoff landed: browser evidence env vars now use `PUI_*` and `PROTO_UI_PRODUCTION_*` names without the campaign segment. Historical record citations and guard fixtures retain original text. | 2026-12-30 (Phase 2) |
| `Poppy` | External community edge service (proper noun); intranet preview service for `scripts/preview/` | Only the external edge/community service is an external proper name. The preview service here is intranet infrastructure. | Keep external proper noun when naming that external service; retire as a synonym for `scripts/preview`. | [preview README](../../scripts/preview/README.md), [ci-cd.md](ci-cd.md), `ci-cd.zh-CN.md`, [collaboration-model.md](collaboration-model.md). No path renames. | Inventory 2026-12-23; wording check by 2026-12-30 |
| `Rhea` (`rhea`) | Shadcn upstream `rhea` visual style preset (one of eight upstream presets) | Yes. Exposed as a style preset value, demo prop, and recipe documentation. | Yes. Upstream preset identifier; add `rhea` to naming-check allowlist. | No rename. Keep `style-rhea.css`, `preset-rhea` demos, `shadcn-rhea-demo-policy.test.ts`, and recipe values unchanged. | Permanent allowlist entry |
| `asHook` (`as-hook`) | Subjectless composable prototype form attached to a caller prototype | Yes. Spec family C-AS-HOOK-0001 to 0009 (draft, since 0.1.0), `defineAsHook` in `@proto.ui/core`, and public wiki pages. | Yes. Protocol contract and API name, not a battle label. | Keep spelling and hyphenated `as-hook` paths. Link [as-hook.v0.md](../contracts/as-hook/as-hook.v0.md) as background; authority stays in spec. | Permanent contract name; review if spec status changes |
| `shadow-s4` (family `shadow-s2` to `shadow-s5`) | Shadow DOM style split admission, motion, dialog focus, and paint cleanup tests | No. Route slug `shadow-split` is an internal site page, not a public package API. | Retire `s2` to `s5` stage suffixes; keep `shadow` and descriptive `shadow-split` wording. | 35 named source/test/fixture files plus `DemoMatrix.astro`, 2 `shadow-split.mdx` pages, `data-shadow-sN` attributes, and `runS*` helpers. Keep route slug `shadow-split`. | 2027-01-06 (Phase 3) |
| `waveN` (`wave2` to `wave16`, `wave0c2`) | Behavior-specific regression test names | No. Internal delivery-batch labels. | Retire `wave` prefix in filenames, suite titles, and golden directory names. | 49 non-golden `wave*` files, 2 golden snapshot directories (`wave5-middle-producer-regressions`, `wave9-probes-regressions`), and `compiler-pr-tests.json` entries for 7 compiler tests. | Compiler `wave*` files by 2026-12-30; all others by 2027-01-06 |
| `native-no-legacy-guard` | Orthogonal emitter module and golden corpus guard | No. Internal selected compiler test and cross-OS job label. | Rename filename and labels; keep every assertion and its selected gate membership. | Rename `native-no-legacy-guard.node-test.mjs` to `orthogonal-emit-corpus-guard.node-test.mjs`; update `compiler-pr-tests.json`, `compiler-pr-tests.test.mjs`, and `compiler-04-cross-os-matrix.yml`. | 2026-12-30 (Phase 2) |
| `GPUI v6` (`gpui-v6`) | GPUI target-local HIR program fixtures (v6 is the HIR schema label, not a GPUI release version) | No. Internal fixture module and golden snapshot folder. | Keep HIR schema meaning explicit; retire ambiguous "GPUI v6" phrasing. | Rename `gpui-v6-programs.ts` to `gpui-hir-programs.ts` and golden folder `gpui-v6-programs` to `gpui-hir-programs` via golden capture/check tooling; update `gpui-native.node-test.mjs`. | 2027-01-06 (Phase 3) |
| `liquidGL` | Web material lens shader kernel (generated asset) vs `Liquid Glass` prototype style | Upstream shader name in attribution; kernel file internal; `Liquid Glass` / `liquid-glass` is a draft public-named style. | Retain `liquidGL` in upstream attribution and license text; retire it from our own kernel filename. | Rename `liquidgl-kernel.generated.ts` to `web-material-kernel.generated.ts` in the generator, `.prettierignore`, and 12 consumer/test files. Keep `@proto.ui/prototypes-liquid-glass` slug unchanged. | 2027-01-06 (Phase 3) |
| `Ashook` (`ashook`) | Runtime session and `asHook` orchestrator regression tests | No. Sprint shorthand present in one test filename and its describe label. | Retire `ashook` and `wave2` in this test name; keep `as-hook` API spelling. | Renamed the session orchestrator test to `session-orchestrator-lifecycle.test.ts` and updated its `describe` title (landed; see mapping below). | 2027-01-06 (Phase 3; may land earlier with wave2) |

## Finf replacement mapping

Finf names the 68-item delivery-plan campaign and its temporary package-size advisory policy. Current code and policies express both directly. Status on main (verified 2026-12-24): the policy document, budget flag, CLI registry filenames/constants, delivery quality test filename, and all non-record `finf-*` file names are already migrated. The table below records the canonical replacements:

| Current token or label | Replacement |
| --- | --- |
| `Finf package budgets` / `finf-package-budgets.md` | `development budget exception` / `development-budget-exception.md` |
| `Finf development policy` / `--finf-development` flag | `rapid-development budget policy` / `--development-budget-exception` flag |
| `Finf quality entries` (`packages/cli/test/finf-quality-entries.test.ts`) | `delivery quality entries` (`delivery-quality-entries.test.ts`) |
| `FINF_BUDGET_ENTRIES`, `FINF_WORKSPACE_COMPONENT_ENTRIES`, `finf-components.ts` | `DEVELOPMENT_BUDGET_ENTRIES`, `WORKSPACE_DELIVERY_COMPONENT_ENTRIES`, `workspace-delivery-entries.ts` |
| 24 `apps/www` `finf-*` test and helper files | Behavior names describing the component or recipe under test (for example, `dropdown-recipe-projection.test.ts` instead of `finf-dropdown-recipe-evidence.test.ts`) |

Verified landed state (enforced by `scripts/docs/test/terminology-ledger.test.mjs`): retired paths are absent and replacements are in place and referenced:

- Policy doc: `development-budget-exception.md` replaces `finf-package-budgets.md`.
- CLI registry: `workspace-delivery-entries.ts` (imported via `packages/cli/src/registry/components.ts`) replaces `src/registry/finf-components.ts`.
- Quality test: `delivery-quality-entries.test.ts` replaces `test/finf-quality-entries.test.ts`. Zero non-record filenames contain that codename.

The `--finf-development` flag already moved to `--development-budget-exception` with no compatibility alias: `package-budget-policy.mjs` rejects it and `package-budget-policy.test.mjs` pins that rejection.

Code identifiers follow the same clean-cutover rule: `scripts/docs/repo-hygiene.mjs` exports `checkPublicDocCodenameLeaks` with no old-name re-export. Once all 68 delivery ledger items complete, the budget script enforces strict budgets automatically.

Remaining scheduled scope and intentional exceptions:

- Env handoff (landed): browser evidence environment variables formerly prefixed `PUI_FINF_` or `PROTO_UI_PRODUCTION_FINF_` now use `PUI_FEATURE_*` / `PUI_*` and `PROTO_UI_PRODUCTION_TOGGLE_EVIDENCE_DIR`.
- Guard fixtures: negative leak-detector, retired-flag rejection, and filename-blacklist test inputs keep the codename literal to prove detection, not as labels or aliases.
- Provenance: dated files under `internal/records/`, cost snapshots in `scripts/test/fixtures/`, and `internal/baselines/` keep original wording.

## Shadow and HIR scope notes

The shadow family spans three kinds of surfaces that move together in one rename commit:

1. **Website preview hosts**: four `ShadowSplitS*.astro` hosts, seven `shadow-split-s*` modules, five `demo-shadow-split-*` browser tests, plus references in `DemoMatrix.astro` and both `internal/shadow-split.mdx` locale pages.
2. **Adapter and analysis scripts**: the Web Component shadow admission test and 14 scripts under `scripts/analysis/` (`shadow-s2` through `shadow-s5`). Root `package.json` `test:runtime` names `shadow-s4-paint-cleanup.test.mjs` explicitly and updates in the same commit.
3. **Fixtures and markers**: four fixture files under `scripts/analysis/fixtures/shadow-s*` and `data-shadow-s2` through `data-shadow-s5` markers move in lockstep between Astro hosts and browser checks.

Rename exported helpers such as `runS4Journey` and `runS4PaintJourney` to behavior names such as `runDialogFocusJourney` and `runShadowPaintCleanupJourney`. The hyphenated `shadow-split` route slug and `shadow` concept word stay unchanged.

For the orthogonal emitter guard:

- The `native-no-legacy-guard` test checks that `src/emit` holds only orthogonal language modules and that four targets match golden corpus and rejection counts.
- Keep it in `compiler-pr-tests.json` `selected`. Update the 4 `reason` strings citing its old name plus the pinned path in `compiler-pr-tests.test.mjs` and `compiler-04-cross-os-matrix.yml`.

## Test naming and classification migration

Test filenames follow `<behavior>-<object>` with the execution environment carried by the runner suffix (`.test.ts` for Vitest DOM/node behavior, `.node-test.mjs` for native Node tests, `.integration.test.ts` for multi-owner integration, `.browser.test.ts` for Playwright Chromium, and `.type-test.ts` for compile-time contracts).

Landed in this cutover:

- Retired `wave2` through `wave15` prefixes (including `wave2a` and `wave2b`), `shadow-s2` and `shadow-s4` test prefixes, `demo-shadow-split-s1` to `s5` stage-suffix browser test names, hyphenless `ashook` in the session orchestrator test name, `legacy` bucket filenames (including `native-no-legacy-guard` to `orthogonal-emit-corpus-guard.node-test.mjs`), and generic `regression` or `recovery` bucket filenames. `finf` test filenames were already zero and remain zero.
- Retained two explicit test filename exceptions in the machine ledger: hyphenated `as-hook` public contract tests (protocol API, per the ledger above) and `lazy-chunk-recovery.test.ts` (unit test of the sibling source module `lazy-chunk-recovery.ts`).
- Cleaned campaign stage labels and `regressions` bucket wording from `describe`/`suite` titles and leading `Wave N` labels from `test` titles. Domain words describing actual behavior inside individual test cases stay unchanged.
- Renamed golden snapshot groups `override/wave5-middle-producer-regressions` to `override/producer-context-read-order` and `virtual/wave9-probes-regressions` to `virtual/flutter-capability-probes` through the golden capture tooling. Shadow preview hosts, modules, fixtures, `data-shadow-*` selectors, and `runShadow*` helper names moved in lockstep while keeping the `shadow-split` route slug.
- Every test file resolves to exactly one of nine type categories: `behavior`, `contract`, `integration`, `browser`, `consumer`, `generated-output`, `release`, `static-analysis`, and `benchmark`. Tests combining more than three strong domain harness signals must be split (`multi-domain-test-split-required`).

Canonical artifacts (checked on every pull request by `corepack pnpm@10.32.1 -s check:test-classification` and `scripts/test/test-classification.test.mjs`):

- Machine-readable mapping, overrides, support moves, and retained exceptions: [`scripts/test/test-classification.json`](../../scripts/test/test-classification.json).
- Human-readable one-time migration and retained-exception table: [test-naming-migration.md](test-naming-migration.md).

Remaining scheduled scope outside test filenames: the `GPUI v6` fixture/HIR folder label and `liquidGL` kernel filename keep their Phase 3 rows above. Guard-test fixtures, `internal/records/`, `internal/releases/` snapshots, and historical browser cost JSON snapshots keep original provenance strings.

## Naming-check allowlist

Project naming checks reject new filenames containing `wave[0-9]`, `shadow-s[0-9]`, `finf`, or `ashook` unless a token is listed here.

| Allowed token | Where allowed | Why |
| --- | --- | --- |
| `rhea` | Preset identifiers, fixture name `style-rhea.css`, preset demos and policy tests | Upstream shadcn style preset name; renaming it would break public preset values. |
| `as-hook` (hyphenated) | Existing public protocol paths, slugs, and spec filenames | Public protocol contract spelling. New test filenames with an `as-hook` segment are blocked by `check-change-budgets` and by the test classification ledger unless explicitly listed in `retained`. |
| `liquidGL` | License and provenance header lines in the generated material kernel and third-party notices | Required attribution to the upstream MIT shader project by NaughtyDuk; filename patterns are unaffected because the token stays inside comment text. |

Retained public product naming is `Liquid Glass` and the slug `liquid-glass` (`@proto.ui/prototypes-liquid-glass`, a private draft package). Writers use `Liquid Glass` or `web material lens kernel` in prose and reserve `liquidGL` for upstream attribution.

## Migration discipline and verification

Run Finf and wave renaming as separate focused pull requests from unrelated compiler refactoring. Update import sites, test manifests, and workflow file lists in the same commit as each rename. When renaming golden snapshot parent directories, regenerate or move snapshots through the golden tooling and verify the golden check in the same pull request.

Dated records under `internal/records/` and frozen release evidence keep their original wording. Current entry documents link to this ledger instead of copying term decisions.

Validate documentation changes from the repository root with the Node baseline in `AGENTS.md`:

```sh
corepack pnpm@10.32.1 check:internal-docs
corepack pnpm@10.32.1 check:repository-docs
```
