---
name: pui-prototype
description: Implement or maintain Base and design-language prototypes under packages/prototypes/*, plus CLI registration, styles, tests, and docs.
---

# Implement a prototype change

1. Follow `AGENTS.md` (Definition-first) and `internal/governance/prototype-upstream-conformance.md`.
2. Trace the applicable `P-*` / `C-*` / `T-*` entities in `spec/**` first. Keep Base portable semantics in `packages/prototypes/base` and design-language styling/deltas in the owning family (`shadcn`, `brutalist`, `bootstrap-2-3-2`, `liquid-glass`).
3. Do not add Web-only bypasses or compiler special cases to make a demo pass.
4. Keep exports, `packages/cli` registry entries, generated style/component presets, tests, and `apps/www` bilingual docs/demos in sync in the same change.
5. Validate:

```sh
corepack pnpm@10.32.1 check:prototype-catalog
corepack pnpm@10.32.1 check:types:packages
corepack pnpm@10.32.1 check:styles:preset
corepack pnpm@10.32.1 exec vitest run <touched-prototype-tests>
```
