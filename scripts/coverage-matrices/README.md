# Coverage matrix utilities

Lightweight scripts for consumer matrix views and website bundle/markup verification.

## Scripts

- `render-consumer-matrices.mjs` (`pnpm coverage:matrices:render` / `pnpm coverage:matrices:check`): keeps `internal/website/self-hosting-coverage-matrix.md` and `internal/agent-harness/dogfood-coverage-matrix.md` synced with their canonical `.json` sources.
- `check-website-production-bundle.mjs` (`pnpm check:website-production-bundle`): validates the built `apps/www` Rollup module graph so server-only prerender modules and lazy demo runtimes stay out of static browser entries.
- `website-markup-provenance.mjs`: HTML/DOM comparison helpers used by `apps/www/src/content/docs/zh-cn/website-markup-provenance.browser.test.ts`.

## Validation

```sh
corepack pnpm@10.32.1 coverage:matrices:check
corepack pnpm@10.32.1 check:coverage-matrices
```
