# Proto UI Agent Guide

Entry point for coding agents working in this repository. Keep instructions short, direct, and grounded in engineering invariants rather than ceremony. Communicate with the user in their language while keeping paths, entity IDs, API names, and code identifiers canonical.

## Start here

1. Read the user request and inspect the affected code, specs, and tests before editing.
2. Check governing entities under `spec/**` (follow relations and lifecycle status, not just filenames).
3. Use `internal/contracts/**` only as a transitional fallback when no `spec/**` entity owns the subject yet.
4. For a snapshot-centered overview, run `corepack pnpm@10.32.1 spec:docs:agent` and read the Git-ignored `internal/agent/PROJECT-UNDERSTANDING.zh-CN.md`.

When work is performed by several machines or agents, read `.agents/skills/pui-worktree/SKILL.md` before creating a checkout. A path on another machine is never a source contract. Use a remote branch, commit, checksum-bound patch, or published artifact for handoff.

## Engineering principles

- **Definition-first:** `spec/**` is the machine-governed source of truth. Follow [prototype upstream conformance](internal/governance/prototype-upstream-conformance.md). Define missing portable semantics before inventing host-specific workarounds or Web-only bypasses.
- **Thin compiler:** Follow [the thin compiler completion standard](internal/compiler/atomic-lowering-completion.md). Compile shared definitions through compile-time IR into native target code—never hard-code component-name dispatch or ship a second framework runtime.
- **Target parity:** Derive target cohorts from the existing registry; never count missing native capability or English error-message assertions as feature passes. Track explicit gaps by structured diagnostic identity and actual issue, and test positive native behavior.
- **Delete old logic cleanly:** When refactoring or retiring code, delete obsolete paths completely. Do not leave compatibility shims just to keep old tests green. Red intermediate states during a refactor are expected—follow errors forward to the new architecture instead of welding old paths back in.
- **Test behavior, not source hashes:** Tests and CI should enforce observable behavior, types, contracts, and real build outputs—never lock source files by SHA-256 allowlists or keep historical tombstone fixtures.
- **Small PRs and fast local loops:** Give each PR one purpose. Run focused checks while iterating and verify the candidate merge tree before squashing into `main`. Verify core semantics in fast local unit/conformance tests instead of blocking inner loops on multi-minute browser shards.
- **Ship early, driven by real consumers:** Prioritize work pulled by real apps, demos, and user issues over speculative abstractions built in a spec vacuum. Release working slices frequently rather than holding publication for months waiting on theoretical all-platform completeness.
- **Gates are not one-way ratchets:** If a check or workflow costs more to maintain than the real risk it prevents, simplify or delete it along with its obsolete assertions.
- **Present-tense docs, plain commits:** Update living docs in place so they describe the current system. Do not dump one-off debugging logs or forensic receipts into `internal/records/**`; keep ephemeral evidence in PR descriptions or CI artifacts. Write concise commit messages and PR descriptions stating what changed, why, and what commands you ran—skip defensive legal disclaimers.

Rationale for this lean governance model: [2026-11-29-slim-governance-and-gates.md](internal/records/2026-11-29-slim-governance-and-gates.md).

## Authority and conflicts

Entity lifecycle in `spec/**` matters:

- `active`: current stable project guarantee.
- `draft`: cataloged direction; do not present as a stable guarantee.
- `deprecated` / `removed`: follow `deprecatedSince`, `replacedBy`, and `removedSince`.

Precedence when sources disagree:

1. Applicable `spec/**` entity over `internal/contracts/**`, records, code, tests, and docs.
2. `internal/contracts/**` fills uncataloged gaps only; it never overrides `spec/**`.
3. `internal/records/**` is non-normative engineering history.
4. Code and tests are evidence of current behavior; drift against `spec/**` is a bug to fix or report, not an implicit spec change.
5. `README.md` and `apps/www/**` are reader projections; fix them when they drift.

## PR and CI workflow

- **Internal PRs (same-repo branches in `Proto-UI/Proto-UI`):** Run fast, focused local checks, open the PR, let lightweight PR CI (`pr-typecheck`, `lockstep-check`, `ci-config-audit`, `internal-docs-lint`, `public_package_plan`, `test-plan`) and native **DCO** (`git commit -s`) pass, and use the [developer-side merge procedure](scripts/ci/integration/README.md) to verify and squash into `main`. AI contributors may open, review, fix and merge their own PRs. Follow the stack replay procedure in `CONTRIBUTING.md`.
- **External / fork PRs:** Independent human or peer review (`APPROVED`), provenance/license verification, and DCO remain mandatory before merge.
- **Check the tracking checkbox when the bounded work lands.** A development criterion is complete once its behavior is implemented, its discriminating validation ran, and the reviewed change is merged — not once the family or the release is finished. Update the Issue checkbox in the same action as the merge with the PR number, merge SHA and the proving command. When one checkbox mixes a done behavior with a larger obligation, keep its original wording and expose the done part as a child checkbox, then check that child. Never substitute "cannot count as complete yet" for checking what is done, and never check anything whose evidence was not run.
- **Pause only for real gates:** Stop for genuinely unresolved product direction or privileged/irreversible actions (npm publication, releases, access, secrets, rulesets, security disclosure).
- **Package budgets:** Follow strict budgets by default; during explicitly authorized rapid-development work, follow [development-budget-exception.md](internal/governance/development-budget-exception.md).

## Skills

Optional focused engineering guides under `.agents/skills/`:

| Skill              | Scope                                                                      |
| ------------------ | -------------------------------------------------------------------------- |
| `pui-spec`         | Author or revise `spec/**` entities                                        |
| `pui-module`       | `packages/core`, `packages/runtime`, `packages/modules`, Host Capabilities |
| `pui-adapter`      | `packages/adapters/*` and `native/gpui`                                    |
| `pui-prototype`    | `packages/prototypes/*`, CLI registry, presets, demos                      |
| `pui-test`         | Focused unit, conformance, browser, and docs tests                         |
| `pui-review`       | Independent PR/diff review                                                 |
| `pui-release-prep` | Global exact-version release preparation and rehearsal                     |
| `pui-worktree`     | Low-I/O local clones, sparse worktrees, cross-machine handoff, and cleanup |

## Repository map

- `spec/**` — cataloged contracts, prototypes, modules, adapter profiles, decisions, host capabilities, tests, versions.
- `packages/spec/**` — schema, loader, graph validation, and snapshot tooling.
- `packages/core/**`, `packages/runtime/**`, `packages/modules/**` — protocol primitives, runtime, and semantic modules.
- `packages/adapters/**`, `native/gpui/**` — React, Vue 3, Vue 2, Web Components, and GPUI host layers.
- `packages/prototypes/**` — Base, Shadcn, Brutalist, Lucide, and experimental families.
- `packages/compiler/**`, `packages/cli/**` — 0.4 compiler work and CLI facade generator.
- `packages/app/**` — application layer (`pui`): one manifest, build and watch for every compiler target; see `internal/app/README.md`.
- `apps/www/**`, `apps/workspace/**` — public docs/demos site and internal spec workspace.
- `internal/governance/**`, `internal/contracts/**`, `internal/releases/**` — release/doc governance, legacy contract prose, release notes/BOMs.

## Commands and verification

Use Node.js 24 and Corepack `pnpm@10.32.1`. Use focused checks during development. Full verification runs on the candidate merge tree through the developer-side merge procedure and on the existing scheduled Nightly CI (`.github/workflows/ci.yml`).

```sh
# Fast local PR checks (pick what matches your change)
corepack pnpm@10.32.1 exec vitest run <touched-tests>
corepack pnpm@10.32.1 check:types:packages
corepack pnpm@10.32.1 coverage:matrices:check
corepack pnpm@10.32.1 check:prototype-catalog
corepack pnpm@10.32.1 check:internal-docs
corepack pnpm@10.32.1 check:repository-docs
corepack pnpm@10.32.1 check:agent-doc
```

Change generated files only through their generators. Keep `internal/agent/PROJECT-UNDERSTANDING.zh-CN.md` uncommitted. Follow [engineering-writing-guide.md](internal/governance/engineering-writing-guide.md) when editing `internal/**` docs (never commit binary screenshots, logs, or archives to `main`).
