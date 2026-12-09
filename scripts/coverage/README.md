# Prototype compiler coverage

This directory measures how the current compiler consumes `packages/prototypes` source. It is a reproducible inventory, not a quality score or a workload estimate.

## Run

The compiler imports TypeScript 5.9.3, so a workspace install is required. There is no build step, and this script does not reuse the CLI resolver.

```sh
corepack pnpm@10.32.1 install --frozen-lockfile
node --import tsx scripts/coverage/prototype-compiler-coverage.mjs --write-baseline
node --import tsx scripts/coverage/prototype-compiler-coverage.mjs --check
```

Use `--family base` (or a comma-separated list) for a bounded run. Successful family runs are cached under `node_modules/.cache/prototype-compiler-coverage`; `--no-cache` forces recomputation. A complete `--write-baseline` or `--check` always covers every family. Family-only runs do not rewrite the committed baseline.

## Frozen measurement contract

- **D1:** `packages/prototypes/**/*.proto.ts` and `packages/prototypes/**/*.ts` are separate scopes. The second includes the first; the script never adds them.
- **D2:** `3,078` from [the gap map](../../internal/compiler/prototype-03-gap-map.md) is a recorded value, not a validated denominator. The measured value counts direct exported call sites in `*.proto.ts` whose resolved callee is the `definePrototype` symbol from the compiler authoring prelude. It does not expand runtime factories such as `createLucideFixedIcon`.
- **D3:** diagnostic vocabulary cardinalities are recorded without percentages. `frontend/*`, `producer/*`, bare kebab keys, `proto/*` rule IDs, `PUI_TYPESCRIPT_<n>` and `PUI_COMPILER_MISSING` remain separate namespaces. One blocker can appear under both a capability key and a rule ID.
- **D4:** every discovered entry is run through every target in `PROTO_TARGETS`. `ProtoAnalysis.targets` is target-blind: one global invalid/missing state is copied to all targets. It is therefore not authoritative; the baseline records actual middle-end and emitter results per target.
- **L1:** records frontend `sourceValid` and `analysisComplete` for source files and entries.
- **L2a:** counts frontend per-occurrence buckets. `PUI_TYPESCRIPT_<n>` is retained as `frontend/typescript-<n>`, not discarded as noise, because prelude under-declaration is reported at this layer.
- **L2b:** records the first blocker as a fail-fast ordering artifact. It is not an effort estimate. Frontend source-invalid lists and the producer's single-issue catch are different exit paths.
- **L2c:** records `ComponentIRDiagnostic.code` separately from `OrderingDiagnostic.code` (`write-after-emit`). No per-code count is inferred from documentation.
- **Silent mislowering:** detects non-literal `tw` first arguments, `def.feedback.*`, callback-shaped `def.lifecycle.*`, and unknown `def.anatomy.*` methods. These sites are reported independently and exclude their entry from the covered numerator. A non-literal `tw` site is confirmed as an empty-token lowering only when produced IR contains an empty token literal at the same source span.

## Measurement configuration

[`tsconfig.coverage.json`](tsconfig.coverage.json) copies every path entry from the root [`tsconfig.json`](../../tsconfig.json), then adds exact mappings for both `@proto.ui/core` and `@proto.ui/core/authoring` to [`packages/compiler/prelude/authoring.d.ts`](../../packages/compiler/prelude/authoring.d.ts). The exact `@proto.ui/core` mapping is necessary: current prototypes import authoring APIs from the package root, and the root wildcard would otherwise resolve them to the core implementation instead of the compiler prelude. This is the only intentional path-mapping addition. `pathsBasePath` is explicitly the repository root. The config also sets `customConditions: ["proto"]`; explicit prototype paths take precedence, so the condition is present but is not the mechanism that selects implementation files.

The script passes the parsed config as `createProtoProgram` compiler options. It imports the compiler frontend directly and does not reuse CLI service modules, whose `.js` specifiers do not resolve to TypeScript sources under Node type-stripping.

## Authored-scope boundary

The script classifies closure files using only specifier and resolved-path ownership:

| Resolved path | Classification |
| --- | --- |
| `packages/prototypes/**` | authored prototype source |
| `packages/compiler/prelude/**` | compiler prelude |
| `packages/hooks/**`, `packages/modules/**`, `packages/adapters/**`, `packages/runtime/**` | host implementation |
| `packages/core/**` | core implementation |
| anything else | other |

Host implementation files are not counted as authored prototype files. Every host file observed in an entry closure is listed in the family baseline as an explicit registration. Extra prototype files reached through package specifiers are also listed per entry.

Four assertions must pass before the script exits successfully:

1. The authoring identity set is non-empty, every identity declaration is a declaration file, and both `@proto.ui/core` and `@proto.ui/core/authoring` resolve to the compiler prelude rather than `dist/` or the core implementation. Every resolved authoring import records its path, declaration-file status, and whether it is under `dist/`.
2. Every entry closure contains at least one authored prototype file; every additional prototype file is explained by a resolved `@proto.ui/prototypes-*` specifier. Host implementation files are separately classified and registered.
3. Every resolved `@proto.ui/prototypes-*` specifier resolves to an implementation `.ts`, not a declaration file or `dist/`.
4. Silent-mislowering sites are reported for both D1 scopes and excluded from the covered numerator.

The baseline records every unique `@proto.ui/*` resolution with its source file, specifier, resolved path, declaration-file flag, `dist/` flag and authored-scope classification.

## Baseline and refs

[`baseline.json`](../../internal/compiler/coverage/baseline.json) is the stable index. Its `ref` is the commit whose compiler/prototypes tree was measured. `sourceTree` also hashes the measurement script and config, so a ref change alone does not force a false mismatch when those bytes are unchanged.

Family payloads live in `baseline-<family>.json` files. If a family exceeds the 200 KiB internal JSON budget, its `entries`, `resolutions`, `authoringResolutions` and `registeredHostFiles` arrays are packed into numbered parts listed by the index. Concatenating each array in part order reconstructs the same logical baseline; each part also records its own counts.

`--check` fails when the current measured source tree differs. If `HEAD` has advanced but `sourceTree` is unchanged, it compares against the stored envelope ref and reports the ref difference without failing. Two writes at the same ref and source tree are byte-identical. The baseline JSON files are excluded from Prettier for this reason.

## Known limits

- The script needs workspace dependencies; it is not zero-dependency.
- Direct exported `definePrototype` discovery is not the runtime export inventory. Factory-created Lucide entries are outside the measured D2 value.
- The existing [`prototype-coverage-matrix`](../../internal/coverage-matrices/prototype-coverage-matrix.md) has no live generator and is not checked by this script or the PR lane. The active matrix check remains `node scripts/coverage-matrices/render-consumer-matrices.mjs --check`.
- Emitter success means the compiler produced source without a thrown diagnostic. It does not type-check or execute that source.
- Ordering diagnostics are recorded from middle-end analysis; they are not thrown by the default emitter path.
- This slice does not change compiler semantics, diagnostics, budgets, CI, prototypes, modules, core, adapters or the CLI.
