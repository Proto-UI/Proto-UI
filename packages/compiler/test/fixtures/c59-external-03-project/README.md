# C59 External 0.3 Consumer Project Fixture

This directory is a real multi-file `v0.3` Proto UI consumer project stored on disk. The C59 migration and ABI digest tests copy the whole directory into a fresh temporary directory (`mkdtempSync` under `os.tmpdir()`) and operate on disk file paths throughout; the fixture in the repository is never modified by tests.

## Legacy dependency provenance

`package.json` declares `"private": true` and `"@proto.ui/core": "0.3.0"`. `0.3.0` is the real published Proto UI release version of `@proto.ui/core`:

- Set by release commit `b56093e9f9924fe3d39cd66205a8b4615b0361fe` (`chore(release): prepare Proto UI 0.3.0`, 2026-12-05), which set `packages/core/package.json` `"version"` to `0.3.0` for the stable release train.
- Still `"0.3.0"` immediately before commit `1efc26c571ff63e8633e8028b5733e85ad61560d` (`chore(release): prepare Proto UI 0.4.0-alpha.0`, 2026-12-23) bumped it to `0.4.0-alpha.0`.

## Project structure

- `src/theme-context.ts`: declares the shared context key `EXTERNAL_THEME_TONE_KEY` (`'external-theme-tone'`).
- `src/toggle.proto.ts`: `ExternalToggle` with presence `active`, defaulted `defaultActive` and `disabled`, `active`/`disabled` exposed state, `activeChange` payload event, style rules, and slot view.
- `src/counter.proto.ts`: `ExternalCounter` with defaulted `step` (`1`) and `disabled` (`false`), optional `label`, `count`/`disabled` exposed state, `countChange` payload event, numeric and disabled rules, and slot view.
- `src/theme-panel.proto.ts` and `src/theme-badge.proto.ts`: `ExternalThemePanel` provides `tone` (`'neutral'` or `'accent'`) via context to `ExternalThemeBadge` (0.3 wires slot child plus context updates; migrated 0.4 uses `r.child` plus `def.context.provide`/`consume`).
- `src/index.ts`: external consumer barrel exporting all four components and the context key.

## How tests migrate and verify it

1. Copy this directory to a temp dir with `cpSync` and clean up in `t.after`.
2. Bundle unmigrated `src/index.ts` from disk via an on-disk bootstrap using esbuild `entryPoints` and run the legacy React Adapter baseline trace (run twice to confirm determinism).
3. Rewrite `.proto.ts` and `theme-context.ts` files on disk using the bounded migration rules in the test (repository CLI exposes `compile` and `lint`, with no codemod command). Tests read migrated files back from disk and assert they import `@proto.ui/core/authoring` and no longer import bare `@proto.ui/core`.
4. Recompile migrated disk files with `createProtoProgram`, `analyzeProtoProgram`, and `produceComponentIR` (`status === 'produced'`, zero diagnostics), emit React, Vue 3, Vue 2, and Web Components, write emitted `.ts` files to disk, run `typecheckNativeModule`, and compare full interaction traces against the 0.3 baseline.
5. Compute ABI content manifests and sha256 digests and compare both against `expected-abi-lock.json`. Native support-crate Cargo build fingerprints belong to C44 scope and are not covered here.
