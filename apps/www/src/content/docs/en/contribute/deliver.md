---
title: 'Deliver a change'
description: 'Take a focused change through implementation, verification, review, and release.'
---

## Before editing

Start from current `main` on a short-lived branch. Check the applicable spec entities, implementation, tests, exports, CLI surfaces, and public docs.

If the work introduces a new semantic identity, public API, Host Capability, or lifecycle change, keep unsettled guarantees in `draft` and note any unresolved product choice before making irreversible changes.

## Build one coherent change

Add focused tests at the owning layer and implement the smallest complete behavior. Keep affected spec entities, tests, exports, demos, and public pages in sync within the same PR.

Run focused local checks first, then expand to type, docs, package, or conformance checks proportional to the touched surfaces. Record the exact commands you ran in the PR description.

Use `git commit -s` (DCO). External PRs must disclose third-party sources and material AI assistance, explain what changed and why, and link relevant issues or spec entities.

## Acceptance and regression

Automated checks verify deterministic behavior, types, and build outputs. Review checks scope, semantics, and architectural boundaries. A regression fix should begin with a failing test that reproduces the behavior under the governing contract.

Internal same-repository PRs merge linearly once focused local checks, PR CI, and DCO pass. External/fork PRs require independent approval before merge.

## Release

Release preparation creates reviewable repository state (manifests, BOM, release notes, and rehearsal verification). Publication, tag creation, and stable lifecycle activation are attended maintainer operations performed from `main`.

Exact commands and contribution requirements live in [CONTRIBUTING.md](https://github.com/Proto-UI/Proto-UI/blob/main/CONTRIBUTING.md).
