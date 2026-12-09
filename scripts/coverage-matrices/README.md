# Coverage matrix utilities

Lightweight scripts for consumer matrix views and website bundle/markup verification.

## Scripts

- `render-consumer-matrices.mjs` (`pnpm coverage:matrices:render` / `pnpm coverage:matrices:check`): keeps `internal/website/self-hosting-coverage-matrix.md` and `internal/agent-harness/dogfood-coverage-matrix.md` synced with their canonical `.json` sources.
- `api-convergence.mjs` (`pnpm coverage:api-convergence` / `pnpm coverage:api-convergence:write`): incremental S0a inventory for the 1,033 Proto files and 3,078 prototype exports, a deterministic governed-import resolution census, the observed D3 diagnostic checklist, and real lowering/validation/emission receipts for eight fixed samples across six targets. It uses the compiler frontend and target APIs, never CLI service internals or compiler behavior overrides. The sample phase has a 30-second wall-clock guard; the census is reported separately and is not a full 3,078-entry compile.
- `check-website-production-bundle.mjs` (`pnpm check:website-production-bundle`): validates the built `apps/www` Rollup module graph so server-only prerender modules and lazy demo runtimes stay out of static browser entries.
- `website-markup-provenance.mjs`: HTML/DOM comparison helpers used by `apps/www/test/docs/website-markup-provenance.browser.test.ts`.

## Validation

```sh
corepack pnpm@10.32.1 coverage:matrices:check
corepack pnpm@10.32.1 check:coverage-matrices
corepack pnpm@10.32.1 coverage:api-convergence
corepack pnpm@10.32.1 test:api-convergence
```

`api-convergence-baseline.json` is the stable index; inventory, resolution and receipt shards live in `api-convergence-baseline/`. Every JSON shard stays below 200 KiB. `--check` compares semantic content while ignoring the dynamic ref envelope and timing fields; use `--write-baseline` only after reviewing an intentional inventory or diagnostic change. D2 always reports `nonLucide / lucide / total`, and D4 is explicitly marked `sample`.
