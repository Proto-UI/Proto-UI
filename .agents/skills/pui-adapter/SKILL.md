---
name: pui-adapter
description: Implement or update a Proto UI Adapter translation layer under packages/adapters/* or native/gpui.
---

# Implement an adapter change

1. Check the governing Adapter profile, Host Capability, and Module specs under `spec/**` before changing translation behavior.
2. Preserve cross-adapter behavioral parity unless the applicable spec explicitly defines a host-specific difference.
3. Keep physical host details (DOM/Shadow DOM, React/Vue reactivity, GPUI elements, event dispatch, teardown) inside the Adapter boundary—never leak host quirks back into portable prototypes.
4. Add or update adapter conformance and lifecycle teardown tests.
5. Validate:

```sh
corepack pnpm@10.32.1 check:types:packages
corepack pnpm@10.32.1 exec vitest run <touched-adapter-tests>
```

For `native/gpui` edits, also run `cargo fmt --all --check`, `cargo clippy`, and `cargo test` in `native/gpui`.
