---
name: pui-test
description: Design, run, and debug Proto UI unit, conformance, browser, and docs tests.
---

# Write and run Proto UI tests

1. Test real behavioral contracts and failure paths—not static file SHA-256 hashes or YAML text snapshots.
2. Put tests at the owning layer:
   - Core/runtime/module/adapter logic: `packages/**/test/**/*.test.ts`
   - Cross-adapter behavior: shared conformance suites in `packages/adapters/base/test/fixtures/` or `packages/web-conformance/`
   - Real browser rendering/interaction: `*.browser.test.ts`
3. When deleting obsolete code or workflows, delete their obsolete tests too; do not keep compatibility shims just to keep legacy assertions green.
4. Keep local PR checks fast and focused:

```sh
corepack pnpm@10.32.1 exec vitest run <focused-files>
corepack pnpm@10.32.1 check:types:packages
corepack pnpm@10.32.1 coverage:matrices:check
corepack pnpm@10.32.1 check:internal-docs
```

Heavy full-repo suites (`pnpm test`, full `check:types`, full browser shards, Rust/GPUI, release consumers) run in scheduled Nightly CI (`ci.yml`).
