# @proto.ui/prototypes-lucide

Lucide-based icon prototype helpers for Proto UI.

## Purpose

Provides:

- a standalone `lucide-icon` prototype (`asHook` + prototype form)
- per-icon static entrypoints for tree-shaking (`@proto.ui/prototypes-lucide/icons/*`)
- `renderLucideIcon()` helper for compatibility name-based rendering
- generated manifest/snippets/loaders for docs and lazy loading scenarios

## Source Attribution

- Icon visual definitions are derived from [Lucide](https://lucide.dev/).
- This package is a Proto UI-side consumption layer and is **not** an official Lucide package.
- Please keep upstream Lucide license/attribution in distribution and documentation workflows.
- The current generated baseline is `lucide-static@1.8.0`; the generated manifest exports the exact package, version, and license metadata.

## Package Role

Prototype-oriented icon utilities for Proto UI render templates.

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/prototypes-lucide@0.4.0-alpha.0
```

## Internal Structure

- `src/icon/` (hand-written icon prototype, renderer helpers, and thin barrels)
- `src/icons/` (generated single-icon prototype modules plus hand-written `index.ts` barrel)
- `src/shapes/` (generated shape-only modules for lazy preview/name lookup)
- `src/generated/` (generated `icon-names.ts`, `manifest.ts`, `loader.ts`, `snippets.ts`, `icon-registry.ts`, `icon-exports.ts`)
- `data/manifest.json` and `data/icons/<name>.json` (generated JSON manifest and per-icon source data)
- `src/index.ts`
- `icons.config.json`
- `scripts/generate-icons.mjs`
- [`GENERATION.md`](./GENERATION.md) (inventory, git commit policy, and automated update lane)

## Generation

Generate icon modules from `lucide-static` using `icons.config.json`.

- `icons: "all"` means generate all upstream Lucide icons.
- `icons: [...]` means generate only the provided subset.

```bash
pnpm --filter @proto.ui/prototypes-lucide run generate:icons
```

Generated outputs include:

- `src/icons/<icon-name>.ts` and `src/shapes/<icon-name>.ts`
- `src/generated/manifest.ts`, `src/generated/loader.ts`, `src/generated/snippets.ts`
- `src/generated/icon-registry.ts` and `src/generated/icon-exports.ts`
- `data/manifest.json` and `data/icons/<icon-name>.json`

The generator formats every emitted TypeScript file with the repository Prettier configuration before writing it. Running generation repeatedly without changing the config or upstream package must therefore leave the working tree byte-for-byte unchanged.

Verify committed outputs without modifying any file via `pnpm --filter @proto.ui/prototypes-lucide run check:icons` (or root `corepack pnpm@10.32.1 -w -s check:lucide-icons`), which runs `generate-icons.mjs --check`. Every generated file header records the exact `lucide-static` version and generation command, and icon names use locale-independent codepoint sorting.

## Recommended Consumption

- Static, tree-shakable import:
  - `import { renderLucideCheckIcon } from '@proto.ui/prototypes-lucide/icons/check'`
- Dynamic on-demand import by name:
  - `import { loadLucideIcon } from '@proto.ui/prototypes-lucide/loaders'`
  - `import { loadLucideIconShape } from '@proto.ui/prototypes-lucide/loaders'`
- Manifest/snippet for docs:
  - `import { LUCIDE_ICON_MANIFEST } from '@proto.ui/prototypes-lucide/manifest'`
  - `import { getLucideIconSnippet } from '@proto.ui/prototypes-lucide/snippets'`

## Related Internal Packages

- `@proto.ui/core`

## License

The Proto UI integration code is MIT-licensed. Generated icon definitions are derived from `lucide-static` and retain the upstream Lucide/Feather notices in [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md). The current upstream package declares ISC and includes an additional MIT notice for Feather-derived icons. Do not interpret the Proto UI package license field as replacing those upstream notices.
