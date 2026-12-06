---
title: 'Collaboration model'
description: 'Use each GitHub surface for one job and keep permissions, readiness, and verification clear.'
---

Proto UI moves quickly when work is easy to locate, review, and verify. Each collaboration surface carries one kind of state.

## Where work lives

Discussions hold open questions. Issues hold bounded outcomes. A pull request is one focused integration unit. Internal same-repository PRs merge linearly after fast focused local checks, lightweight PR CI, and native DCO; independent review is mandatory for external/fork PRs and privileged or release changes. Heavy integration, browser, and release suites run in Scheduled CI. Actions record machine evidence. Deployments and Releases record external delivery facts.

Milestones group a release outcome or an independent program. Labels remain a small search vocabulary for work type, owning area, and readiness.

## Ready work

An implementation-ready Issue tells a contributor:

- what problem or outcome is in scope;
- which authority and lifecycle apply;
- what has already been decided and what is excluded;
- how the result will be verified.

Existing governed direction, acceptance criteria, and draft entities are enough to begin a bounded implementation and collect tests. When two materially incompatible product directions remain unresolved, record the smallest open product choice instead of guessing.

## Permissions and review boundaries

GitHub permissions control repository operations. Local checks verify deterministic behavior, while independent review evaluates scope, semantics, and provenance on external PRs. Human approval is required for genuinely unresolved product direction and privileged or irreversible operations such as npm publication, releases, access, secrets, and repository-rule changes.

For the full contribution guide, read [CONTRIBUTING.md](https://github.com/Proto-UI/Proto-UI/blob/main/CONTRIBUTING.md).
