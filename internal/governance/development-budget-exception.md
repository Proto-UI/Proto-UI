# Package budgets and the development budget exception

The 2026-10-08 maintainer direction permits unrestricted size growth during the 68-item delivery ledger rapid-development budget phase. This development budget exception remains available for local development diagnostics only. Strict enforcement governs the default, complete-regression, and snapshot entrypoints. Every mode records measurements; feature acceptance, source claims, and releases follow their own gates.

## Scope and invocation

- `pnpm check:package-budgets`, `node scripts/analysis/package-budgets.mjs`, and `analysis:monorepo` enforce strict whole-entry budgets. The full regression retains the JSON measurement artifact even on failure. Policy and source-binding controls run in the same CI job.
- Canonical CI passes `--require-clean --expected-sha "$GITHUB_SHA"`. A dirty tree or another revision fails that candidate check. Local diagnostics may omit these constraints, and their receipt records the observed dirty state and source identity.
- `pnpm check:package-budgets:development` explicitly selects `--development-budget-exception` for a development diagnostic. There is no environment-variable, branch-name, or CI-error-based implicit exemption. Unknown or repeated flags fail, including the retired campaign flag. Removing the opt-in from acceptance leaves all 68 ledger completion flags unchanged.
- The advisory scope applies only to the nine existing entry paths listed in `DEVELOPMENT_BUDGET_ENTRIES` in `scripts/analysis/package-budget-policy.mjs`. Additional entries stay strict. Baseline literals, entry points, tree shaking, external dependency boundary, minification, target, and level-9 gzip stay unchanged.
- Scope derives from [prototype-coverage-matrix.json](../coverage-matrices/prototype-coverage-matrix.json). `deliveryPlan.items` holds 55 full-delivery goals (including `baseline.button`, `baseline.table`, and the Overlay repair) and `deliveryPlan.priorWork` holds 13 closeout goals.
- Core, Runtime, and the three measured Adapters implement those cross-host obligations. Base and Shadcn Button cover `baseline.button`. The six libraries in `candidateSource.prototypeInventory` include Lucide and its icon entry. These are integrated package measurements rather than new upstream authority.

## Whole-entry gzip ceiling policy

- A whole-entry gzip ceiling is the measured gzip size multiplied by `1.005`, rounded to the nearest 100 bytes. The margin separates ordinary compression-ratio movement from a package regression without treating every small gzip change as accepted growth.
- The 2026-12-09 adapter rebaseline applied that policy to triage measurements after #2242 moved shared runtime code into `adapters/base`. The three packages became about 13 KB smaller when minified, while gzip grew by 199 bytes for React, 315 for Vue, and 521 for Web Component.
- The attribution window covered 374 commits without a net adapter-closure byte increase. Earlier ceilings in #2006 sat less than 0.06% above their measurements, too narrow to separate a regression from a compression-rate change.
- The 2026-12-25 rebaseline follows the move to 0.4 authoring. A Button or an icon now measures the shared authoring code of Core, about 23 KB of gzip that an app loads once. The part itself keeps about 2 KB of minified code.
- In the same window the adapters gained spring motion, light under a finger, moving menu surfaces and more pointer geometry. Names that only compiler checks read were removed from every bundle first.
- The 2026-12-30 rebaseline follows five days of feature work. Each adapter grew by about 7 KB of gzip: live glass with its lens shader, axis samples with pixels, keys and presses, a drawer and a toast that settle on springs, a Select list over its control, and surfaces placed at a point or a box.
- A Button or an icon grew by 0.7 to 0.9 KB of gzip in the same window. Which code grew was not attributed.
- The 2026-12-31 rebaseline follows the lens that bends labels, layers that melt out of their control and list, date and axis operations in 0.4. Each adapter grew by about 2.2 KB of gzip, and a Button or an icon by 1.6 KB.
- Every ceiling change remains a source-bound numeric transaction under #654. Its evidence identifies the Node, zlib, esbuild, and platform environment and includes the SHA-256 of the minified artifact that produced the measurement.

## Reporting and failure boundaries

- Every entry retains raw minified bytes, SHA-256, actual gzip bytes, the budget, and the factual `pass` comparison. `overBudgetBytes` records the exact positive difference. `pass` stays `false` when an advisory overrun exits with `exitCode: 0`; text output labels that row `ADVISORY` rather than `PASS`.
- `withinBudgets` summarizes the numeric comparisons separately from `exitCode` and each row's `blocking` flag. JSON records toolchain, build and compression settings, the external dependency boundary, policy scope and expiry, and the delivery-ledger hash and completion count.
- The receipt binds Git head and tree, package and measurement-source fingerprint (including the delivery ledger), clean state, and before-and-after stability. Dependency metadata binds every esbuild input to its source hash and byte count; missing metadata, out-of-tree inputs, and source changes fail closed.
- Per-input and per-package `bytesInOutput` attribution covers all inputs, including zero-retained ones. Those figures are minified bytes before gzip: they show eager closure and duplicated inputs and cannot be summed into package gzip deltas. Input hashes and budget comparisons measure size only.

## Ledger validation and failure modes

- Exception mode reads the delivery ledger on every run. It requires tracker #870, exactly 55 core items and 13 prior-work items, 68 unique item IDs, Boolean completion states, and a consistent `checkedCoreTodos` count. Mode is `development-budget-advisory` while fewer than 68 items are recorded complete and `strict` once all 68 are recorded complete.
- Missing or malformed ledger state fails closed. Build errors, absent or empty output, invalid measurements (including NaN, nonfinite, nonpositive byte counts, and invalid artifact hashes), missing toolchain data, and unknown or repeated arguments also fail closed.
- The separate coverage validator enforces goal identities, acceptance receipts, source bindings, and generated-view integrity. Coverage checks remain the authority for ledger item acceptance; the budget policy only reads completion counts.
- Diagnostic consumer build and measurement errors remain blocking. Tests, source authenticity, coverage acceptance, types, DCO, review, permissions, and branch protections apply in both modes. A local report becomes candidate evidence only when canonical exact-head CI reproduces it.

## End of phase and restoration

- `recordedCompleteItems` is a ledger observation; synthetic completion fixtures belong to tests only. Read the live ledger for the current count, since this policy never edits a completion flag. At 68 recorded completions, even the development opt-in returns to strict automatically.
- Before final acceptance of the delivery ledger, the integrator reruns canonical strict budgets on the full final source and restores a separately reviewed, evidence-backed budget where accepted growth needs new ceilings.
- Retain old baselines, prior red runs, and growth attribution. Remaining overruns stay blocking until reduced or approved through a separate numeric review. Completion flags must reflect real recorded state rather than artificial delays of strict enforcement.
- Re-entering advisory after all 68 items complete requires a new explicit maintainer decision. Numeric-budget maintenance alone cannot reopen this phase, and no registry publication or release action is authorized here.

## Historical record

The original baseline and same-source strict/advisory measurements were originally recorded at `internal/records/2026-10-08-finf-development-budget.json` and remain available in Git history. The [terminology ledger](terminology.md) records why current rules use descriptive budget and delivery names.
