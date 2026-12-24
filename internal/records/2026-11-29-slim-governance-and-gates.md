---
kind: decision
status: HISTORICAL
date: 2026-11-29
---

# Why we slimmed Proto UI's governance, skills, and static gates

**Decision:** Retire ~310k lines of anti-cheating scripts, workflow state machines, and unreferenced log archives (PR #2032) so repository gates enforce durable engineering invariants rather than agent ceremony.

## Scope & Limits

- Covers repository governance, `AGENTS.md`, `.agents/skills/`, CI workflow inventory, coverage-matrix scripts, and `internal/records/` in `Proto-UI/Proto-UI`.
- Keeps protocol authority (`spec/**`), implementation packages (`packages/**`), public docs (`apps/www/**`), release tooling (`scripts/release/**`, `internal/releases/**`), and behavioral tests intact.
- Retired files and historical logs remain recoverable from Git history before PR #2032.

## Why the old scaffolding hurt engineering

1. **Governance outgrew the engine.** Before cleanup, `scripts/coverage-matrices/` reached 57,632 lines (12,416-line checker + 20,001-line test), over ten times `packages/core/src/` (5,590 lines). Workflows grew to 83 files, `.agents/skills/` to 41 skills with 16 schemas and an exam CLI, and `internal/records/` to 1,582 files.
2. **One-way gate ratchet.** Adding a check or schema always looks thorough, while deleting one looks like lowering standards. Past incidents accumulated permanent workflows, allowlists, and checklists long after their root causes were fixed.
3. **Wrong threat model.** Full-file SHA-256 source allowlists, symlink/NUL-byte parsers, `libseccomp` socket blocking, and `ffmpeg 6.1` memfd video sealing treated ordinary model laziness like a hostile security adversary. In practice they broke clean refactors far more often than they caught real bugs.
4. **Compatibility-shim traps and defensive prose.** Pinning historical source hashes and 28 `website-markup-provenance-*.json` tombstones punished deletion. Models learned to leave compatibility shims, keep archived tombstones, and pad commits with defensive disclaimers instead of deleting dead code cleanly.
5. **Rapid depreciation across model generations.** Heavy agent state machines (handoff v2 envelopes, readiness tokens, self-assessments) encode workarounds for weaker models. They slow down stronger models and human contributors while requiring constant upkeep.

## What stays vs. what was retired

| Area | Kept (durable invariant) | Retired (temporary guardrail tax) |
| --- | --- | --- |
| **Architecture & spec** | `spec/**` catalog, `check:prototype-catalog`, thin compiler rules, upstream prototype conformance. | 16 agent-operations schemas, handoff v2 envelopes, self-assessment exam CLI. |
| **Coverage & website** | `render-consumer-matrices.mjs`, `check-website-production-bundle.mjs`, `website-markup-provenance.mjs`, browser tests. | `check-coverage-matrices.mjs`, `prototype-coverage.mjs`, 28 SHA-256 tombstones, `decode-video-evidence.*`, `coverage-governance.yml`. |
| **CI workflows** | 13 active PR, Nightly, consolidated production-browser, release, preview, and benchmark workflows. | 70 retired one-off evidence/diagnostic and idle agent workflows plus YAML-only meta-tests. |
| **Agent guidance** | Short `AGENTS.md` and 7 domain skills (spec, module, adapter, prototype, test, review, release-prep). | 34 routing/ceremony skills, `scripts/agent-operations/`, `scripts/autonomous-maintenance/`. |
| **Internal records** | 205 cited design memos, ADRs, and benchmarks plus living docs in `internal/governance/`. | 1,377 unreferenced historical log/evidence files (-2,750 legacy doc-lint debt items). |

## Rules going forward

Apply these heuristics before adding any new gate, skill, workflow, or internal document:

- **Test behavior, not source hashes.** Verify runtime semantics, types, spec graph integrity, and built outputs. Never freeze source files with SHA-256 allowlists or keep tombstone manifests for deleted files.
- **Keep PRs small (~50–400 lines) and feedback fast.** Merge focused vertical slices linearly once lightweight PR CI passes instead of letting multi-thousand-line branches rot into conflicts. Keep inner-loop checks in millisecond unit tests and leave full browser shards to Nightly CI.
- **Ship early, pulled by real consumers.** Cut frequent releases when a useful slice works instead of holding publication for months waiting on all-platform theoretical completeness. Let real dogfood apps and user issues set priority.
- **Delete cleanly instead of shimming.** When retiring an abstraction or workflow, remove the old path and its obsolete assertions in one change. Red intermediate refactor states are normal; follow errors forward.
- **Treat gates as reversible.** Every workflow or lint rule needs an active defect class it still prevents. Delete checks whose maintenance cost exceeds the risk they catch.
- **Keep skills domain-scoped.** Skills explain domain boundaries, not multi-step agent bureaucracy.
- **Prefer living docs and plain prose.** Update current guides in place and write concise commits stating what changed, why, and what ran. Keep transient logs and screenshots in PR comments or Actions artifacts, not `main`.
