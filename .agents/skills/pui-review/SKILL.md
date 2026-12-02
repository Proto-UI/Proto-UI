---
name: pui-review
description: Independently review a Proto UI pull request or diff for semantic correctness, architectural boundaries, tests, and provenance/DCO.
---

# Review a Proto UI change

1. Read the actual diff against `spec/**` and `AGENTS.md` principles (Definition-first, Thin Compiler, clean deletion with no dead compatibility shims).
2. Check whether behavior changes have real executable tests at the owning layer—not skipped assertions, mocks masking regressions, or stale snapshot updates.
3. Check cross-layer projections: exports, CLI registry, generated files, and docs updated where needed.
4. For **external / fork PRs**, verify independent review, license/provenance cleanliness, and DCO (`Signed-off-by`) before approval or merge.
5. For **internal same-repo PRs**, linear merge after focused local checks, lightweight PR CI, and DCO pass—do not block on second-Agent review loops.
6. Report concrete findings with file/line references and exact commands run; skip bureaucratic disclaimers.
7. When the review ends in a merge, check the tracking checkbox that the merge actually satisfies, citing the merge SHA and the command whose output proves the behavior. A merged bounded change completes its own development checkbox even while an unrelated family criterion stays open; that is separate from whether a test proves nothing, which is a finding to reject, not a reason to withhold a checkbox that real evidence supports.
