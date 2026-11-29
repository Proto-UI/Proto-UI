---
name: pui-spec
description: Create or revise Proto UI spec entities (Contract, Prototype, Module, Adapter profile, Decision, Host Capability, Test, Version, Knowledge) under spec/**.
---

# Author a spec change

1. Read `AGENTS.md`, `spec/README.md`, and related entities under `spec/**` by following relations and lifecycle status (`active`, `draft`, `deprecated`, `removed`), not just filenames.
2. Check `internal/contracts/**` only as a transitional fallback when no spec entity owns the subject yet.
3. Model one coherent semantic slice: write addressable criteria, directional relations, version bounds, sources, `lifecycleRationale`, and executable `T-*` test mappings.
4. Do not create empty placeholder entities just to match directory or package counts.
5. Update generated projections via their generators (never hand-edit generated outputs).
6. Validate before handoff:

```sh
corepack pnpm@10.32.1 check:spec-authoring -- --base <base-sha>
corepack pnpm@10.32.1 check:prototype-catalog
corepack pnpm@10.32.1 check:types:packages
```
