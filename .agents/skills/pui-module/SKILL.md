---
name: pui-module
description: Implement or refactor portable semantics in packages/core, packages/runtime, packages/modules, or host capabilities.
---

# Implement a module, runtime, or host capability change

1. Trace the governing `spec/**` entities (Module, Contract, Host Capability, Test) and check their lifecycle status before editing.
2. Keep boundaries crisp:
   - Modules own portable semantics, resource lifetimes, and explicit dependencies.
   - Host Capabilities own minimal host responsibilities and cleanup without leaking raw framework/DOM objects into portable state.
   - Delete superseded paths completely rather than keeping compatibility shims.
3. Add or update executable tests at the owning layer (unit, conformance, and failure/cleanup paths).
4. Register any new runtime/host wiring cleanly across affected Adapters (`packages/adapters/*`, `native/gpui` where applicable).
5. Validate proportionally:

```sh
corepack pnpm@10.32.1 check:types:packages
corepack pnpm@10.32.1 exec vitest run <touched-tests>
```
