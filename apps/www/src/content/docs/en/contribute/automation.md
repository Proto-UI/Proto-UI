---
title: 'Agent automation'
description: 'How PR checks, scheduled regression cycles, and human approval boundaries work in Proto UI.'
---

Proto UI separates fast pull-request feedback from heavy scheduled regression runs so branches merge linearly without piling up stale conflicts.

## Lightweight PR checks vs. scheduled cycles

- **On pull requests (`ci.yml`):** Runs fast compile, type, lockstep, internal-docs lint, package planning, and CI config checks plus native DCO.
- **On scheduled cycles (`00:00`, `08:00`, `16:00` UTC) and manual dispatch (`ci.yml`):** Runs the full workspace typecheck, Astro docs build and bundle check, Rust/GPUI checks, full unit and sharded browser suites, production suites, and isolated React/CLI release consumer smokes.

## Boundaries for automated actions

- **Internal PRs:** Same-repository maintainer and collaborator PRs merge linearly once focused local checks, lightweight PR CI, and DCO pass.
- **External / fork PRs:** Always require independent review, provenance/license verification, and DCO before merge.
- **Privileged and irreversible actions:** Publishing packages (`release-packages.yml`), creating release tags, changing repository access, secrets, rulesets, or security disclosures always require explicit human authorization.
