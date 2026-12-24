# Repository governance

These maintained documents describe contribution and delivery procedures. They do not replace [spec lifecycle and semantic authority](../../spec/README.md). Use the [documentation guide](documentation-policy.md) for placement, source ownership, retirement, and verification.

## Release and packages

- [Release entry](../../RELEASE_CHECKLIST.md): navigation to current release requirements.
- [0.3 plan](release-0.3-plan.md) and [acceptance list](release-0.3-list.md): scope, stages, and development versus acceptance tracking.
- [Release workflow](release-workflow.md) / [中文](release-workflow.zh-CN.md): preparation, rehearsal, publication, and immutable evidence.
- [Versioning policy](versioning-policy.md) / [中文](versioning-policy.zh-CN.md): version meaning and compatibility boundaries.
- [Launch package policy](launch-package-policy.md) / [中文](launch-package-policy.zh-CN.md): public package commitment and machine-readable release policy.
- [Package surface map](package-surface-map.md) / [中文](package-surface-map.zh-CN.md): current package roles and delivery boundaries.
- [Package identity and version policy](package-identity-and-versions.md): explicit workspace status/role/release fields, non-lockstep version policies, and per-public-package existence review.
- [Development budget exception](development-budget-exception.md): the scoped development policy and strict restoration boundary.

## Contribution and operation

- [Collaboration model](collaboration-model.md) and [contribution provenance](contribution-provenance.md): roles, review, attribution, licensing, and DCO.
- [Engineering writing guide](engineering-writing-guide.md) and [prototype docs style guide](prototype-docs-style-guide.md): concise human-readable writing standards for `internal/**` and public `ui-libraries/` pages.
- [CI/CD](ci-cd.md) / [中文](ci-cd.zh-CN.md): the actual workflow inventory and regression cadence.
- [Governance slimming rationale](../records/2026-11-29-slim-governance-and-gates.md): why Proto UI keeps agent scaffolding, static gates, and CI workflows lean.
- [Module capability index](module-capability-index.md) / [中文](module-capability-index.zh-CN.md): navigation into Module and host responsibilities.
- [Terminology ledger](terminology.md): campaign codenames, retained public contract and upstream terms, replacement scopes, and migration deadlines.
- [Generated artifact and fixture metadata](generated-artifact-metadata.md): field ownership, matching precedence, and coverage rules for `artifact-metadata.json`.
- [Project V2 design](project-v2-design.md): board design; a proposed board model is not evidence that a live board or automation is operating.

Follow the linked owner instead of copying its requirements into a new checklist. A changed release state must be supported by its version entity and evidence, not inferred from edits to this index.
