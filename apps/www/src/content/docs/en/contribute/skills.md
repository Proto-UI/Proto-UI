---
title: 'Agent skill catalog'
description: 'The seven focused engineering skills available under .agents/skills/.'
---

Proto UI organizes agent guidance into seven small, domain-focused skill files under `.agents/skills/`. Each skill can be read directly without an external router or handoff schema.

| Skill | Scope |
| --- | --- |
| `pui-spec` | Create or revise `spec/**` entities (Contract, Prototype, Module, Adapter profile, Decision, Host Capability, Test, Version, Knowledge) |
| `pui-module` | Implement or refactor `packages/core`, `packages/runtime`, `packages/modules`, and Host Capabilities |
| `pui-adapter` | Implement or update host translation layers under `packages/adapters/*` and `native/gpui` |
| `pui-prototype` | Implement or maintain Base and design-language prototypes under `packages/prototypes/*`, CLI registry, presets, and demos |
| `pui-test` | Write and run focused unit, conformance, browser, and docs tests |
| `pui-review` | Independently review PR diffs against `spec/**`, architectural boundaries, tests, and DCO/provenance |
| `pui-release-prep` | Prepare and rehearse global exact-version releases, BOMs, and `V-*` entities |

See [AGENTS.md](https://github.com/Proto-UI/Proto-UI/blob/main/AGENTS.md) for repository-wide principles and fast local verification commands.
