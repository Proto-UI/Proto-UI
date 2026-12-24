# Lucide icon generation inventory and policy

## Scope & Limits

This page inventories how `@proto.ui/prototypes-lucide` icon files and indexes are generated, consumed, published, and committed. Protocol semantics remain owned by [P-LUCIDE-ICON](../../../spec/prototypes/P-LUCIDE-ICON.yaml) and the package README; this page owns only the generation workflow facts.

## Generator, source baseline, and commands

- **Icon data generator**: only one, `scripts/generate-icons.mjs`. It reads `icons.config.json` plus `lucide-static` `icon-nodes.json` and package manifest from the installed dependency tree. Package JavaScript and declaration compilation into `dist/` is the shared workspace build (`scripts/build/public-packages.mjs` via `tsc`), not an icon-data generator.
- **Source baseline**: upstream package `lucide-static`, resolved exact version `1.8.0` and license `ISC` (lockfile-resolved). The exact `icon-nodes.json` SHA-256 digest is recorded in `data/manifest.json` under `source.iconNodesSha256`, and every generated file embeds the exact version in its header.
- **Generate command**: `pnpm --filter @proto.ui/prototypes-lucide run generate:icons` (package script `generate:icons`).
- **Check command**: `pnpm --filter @proto.ui/prototypes-lucide run check:icons`, or root `corepack pnpm@10.32.1 -w -s check:lucide-icons`, which runs `generate-icons.mjs --check`. Check mode never creates, deletes, or rewrites any file.
- **Determinism**: `computeLucideGeneratedOutputs` is pure and formats outputs with the repository Prettier configuration. Icon names use a locale-independent codepoint comparator for both `icons: "all"` and explicit array configs. `planLucideSync` compares expected content against disk and reports missing, mismatched, stale, and retired files.

## Consumers and publish entry points

All published subpaths below compile from `src/` to `dist/` through the shared package build, and their TypeScript `paths` entries in root `tsconfig.json` and `apps/www/tsconfig.json` point to the same source files.

| Surface | Source file | Consumers and role |
| --- | --- | --- |
| `@proto.ui/prototypes-lucide` (root `.`) | `src/index.ts` | Root library entry: `lucide-icon` prototype, per-icon named exports, manifest/snippet/loader helpers, and `LUCIDE_ICON_NAMES`. |
| `./icons/*` | `src/icons/<name>.ts` | Tree-shakable single-icon entry points. Imported directly by `apps/www` previewer/search files, `package-budgets.mjs` (`lucide/icons/x`), and `packages/compiler/test/lucide-authoring-parity.node-test.mjs`. |
| `./icons` and `./all` | `src/icons/index.ts` and `src/generated/icon-exports.ts` | Barrel re-exports of per-icon named exports (`./all` targets the generated barrel directly). |
| `./manifest` | `src/generated/manifest.ts` | Manifest metadata (`LUCIDE_UPSTREAM_*`, `LUCIDE_ICON_MANIFEST`, `LUCIDE_ICON_MANIFEST_MAP` and types) with zero runtime value imports (`LUCIDE_ICON_NAMES` lives in `src/generated/icon-names.ts` and is exported via root and `./icons`) (safe for docs without loading glyphs). |
| `./loaders` | `src/generated/loader.ts` | Per-icon lazy `import()` loader index (`loadLucideIcon`, `loadLucideIconShape`) plus module types; emits only dynamic imports, never eager icon bodies. |
| `./snippets` | `src/generated/snippets.ts` | Pure `getLucideIconSnippet(name, kind)` function over compact name/Pascal pairs with zero runtime module edges (avoids materializing an unused 1.1MB literal string map) and two snippet types. |
| Internal name-based lookup | `src/icon/icons.ts` to `src/generated/icon-registry.ts` | Used by `src/icon/icon.proto.ts`, `src/icon/render-icon.ts`, and `src/icon/index.ts` (`renderLucideIcon`, `lucide-icon` prototype) to index `src/shapes/` shape factories. Excluded from fixed single-icon closures. |

Boundary tests guarding consumers: `packages/prototypes/lucide/test/icon.test.ts` (all icons render identically to upstream geometry), `apps/www/src/components/site-command-icons.dependencies.test.ts` (static import closure of each fixed icon entry never reaches `icon-registry.ts` or `manifest.ts`), and `apps/www/src/components/site-command-icons.test.ts` (command startup never evaluates the full catalog).

## Publish entry points and package files

`package.json` `exports` exposes `.`, `./icons`, `./icons/*`, `./all`, `./manifest`, `./loaders`, and `./snippets`, all mapped to `./dist/` JavaScript plus `.d.ts` declarations. Manifest `files` is maintained by `scripts/build/sync-public-manifests.mjs` and includes `dist/`, `README.md`, `THIRD_PARTY_NOTICES.md`, and `.proto.ts` source files for proto exports. The `data/` directory and `GENERATION.md` are development and review metadata: they are not needed inside the npm tarball because published consumers use compiled `dist/` modules.

## Git commit necessity and rebuildability evaluation

Every artifact class below is fully rebuildable from `lucide-static` and `icons.config.json`. Committing versus ignoring is decided by whether repository source consumers resolve it before any build step runs:

| Artifact class | Committed in git? | Reason and removal prerequisite |
| --- | --- | --- |
| `dist/**` | No (gitignored) | Pure build output regenerated by `pnpm build` (`prepack` runs it automatically). Never imported by source-level tests before build. |
| `src/icons/<name>.ts` and `src/shapes/<name>.ts` | Yes | Directly imported by repo source files, compiler tests, package-budget measurements, and tsconfig `paths` without a pre-test generation hook. Removing them from git requires running icon generation before every workspace typecheck, compiler test, and website dev/test task; doing so would couple unrelated PR lanes to icon regeneration. |
| `src/generated/*.ts` | Yes | Canonical TypeScript indexes consumed through tsconfig `paths` and package `exports`. Verified byte-for-byte in PR CI by `generate-icons.mjs --check` so stale or hand-edited outputs fail review. |
| `data/manifest.json` and `data/icons/<name>.json` | Yes | Split per-icon JSON metadata layer required for non-TypeScript tools and reviewable source data. Keeps each icon upstream nodes in its own small file instead of repeating node data inside one giant TypeScript literal. |
| Legacy `*.generated.ts` aggregate paths | Retired (deleted) | Replaced by `src/generated/` equivalents. The generator removes them on write and `--check` fails if any retired path reappears. |

## Size budgets, CI growth report, and dedicated update PRs

- **Single-file thresholds**: `scripts/analysis/check-change-budgets.mjs` `DEFAULT_LIMITS` sets `generatedWarnLines: 6000` (non-blocking warning), `generatedMaxLines: 8000` and `generatedMaxBytes: 1048576` (ratchet/block ceilings), `prGeneratedGrowthMaxLines: 20000`, `sourceMaxLines: 2500`, and `testMaxLines: 1500`. Warnings never change `ok` or the exit code in either `--size-mode` setting. Files under `src/generated/`, `*.generated.*`, `auto-generated` headers, and JSON with `"generated": true` are classified as `generated`.
- **CI growth reporting**: `pr-typecheck` runs `check-change-budgets` with `--size-mode report` on every PR and writes category violation counts and `generatedGrowthLines` to the GitHub Step Summary. The filename blacklist remains blocking even in report mode, and warning lines are printed to the job log and included in the JSON report.
- **Dedicated generated-change PRs**: `.github/workflows/lucide-icons-update.yml` is a `workflow_dispatch` lane (no cron, preserving `ci.yml` as the single schedule owner per `check-ci-schedule.mjs`). It regenerates from `main`, runs `--check` for reproducibility, commits only Lucide generated directories on a fresh `bot/lucide-icons-update-*` branch with signoff, and opens a Lucide-only PR (exiting cleanly when there is no diff). Upstream `lucide-static` version bumps belong in that dedicated PR rather than mixed into feature changes.
