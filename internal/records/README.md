# Internal Records

Dated design memos, ADRs, and architecture investigations referenced by specs or active work.

## Scope & Limits

- Records are **non-normative, time-bound observations**; they never override `spec/**` entities or establish release commitments.
- Prefer updating living documents (`spec/**`, `internal/governance/**`, `internal/contracts/**`, `apps/www/**`) in place rather than appending dated process diaries.
- Keep one-off debugging logs, CI evidence dumps, screenshots, and archives in PR comments or GitHub Actions artifacts—never commit them to `main`. Historical binary evidence is indexed in [EVIDENCE_ARCHIVE.md](EVIDENCE_ARCHIVE.md), and retired historical records remain in Git history.

## Writing a new record

Add a record here only when documenting an architectural decision (ADR) or cross-cutting design exploration that cannot yet live directly in `spec/**`. Follow the [internal engineering writing guide](../governance/engineering-writing-guide.md) (conclusion first, single-slot scope & limits, concise prose):

```yaml
---
kind: decision | design | investigation | audit
status: active | promoted | superseded
date: YYYY-MM-DD
---
```

## Reference examples

- [2026-11-29-slim-governance-and-gates.md](2026-11-29-slim-governance-and-gates.md) — architectural decision record explaining why governance, skills, and static gates stay lean
- `2026-04-06-dialog-design.md` — concise design exploration
- `2026-06-29-focus-logical-tree-model.zh-CN.md` — focused conceptual model with diagrams
- `AUDIT-2026-08-20.zh-CN.md` — structured engineering audit without defensive bloat
