# Compiler golden snapshots

Byte-level baselines for what the compiler generates, so that "the tests are green" also proves the generated artifacts did not move. Generated names are order-dependent (`internType` appends `data:N`, `NameAllocator` appends `_2`/`_3`), so a refactor that only reorders work silently renames output; these baselines make that a test failure.

For every program in `manifest.mjs` the baseline holds two things:

1. `ir.json.golden` — the ComponentIR the producer yields for the program;
2. one file per Tier-1 target — `react.tsx.golden`, `vue3.ts.golden`, `vue2.ts.golden`, `web-components.ts.golden`, `gpui.rs.golden`, `flutter.dart.golden` — the code the emitter generates for that IR.

The emitters are pure string generators, so no Flutter or cargo toolchain is needed. A target that legitimately refuses a program (a `ComponentIRDiagnostic`) is recorded as `<target>.rejected.json.golden` instead of being skipped; any other emitter error fails the test.

## Commands

```sh
# default: compare, print a readable diff per changed file, exit 1 on change
node packages/compiler/test/golden/capture.mjs
node --test packages/compiler/test/golden-snapshot.node-test.mjs

# after an intended change: rewrite the baselines
node packages/compiler/test/golden/capture.mjs --update

# read the baselines as plain text
node packages/compiler/test/golden/capture.mjs --export /tmp/golden-text
```

`--against DIR` compares the current output with a directory of plain or encoded baselines, `--out DIR` retargets `--update` / `--export`, and `--plain` makes `--update` write text.

## What is covered

`manifest.mjs` lists every program the compiler test suite hands to `produceComponentIR` that yields a component, plus every IR program exported by `test/fixtures/*-programs.ts`:

- `source` — an authored `.proto.ts.txt` on disk (optionally with a test's source override). Every file under `test/fixtures/authoring-*/` and `internal/compiler/examples/` is a manifest entry; a test fails if one is not.
- `virtual` — a project a test writes to a temporary directory, replayed in memory from the files the compiler read while building and producing it.
- `ir` — hand-built ComponentIR from the shared fixture modules.

Not covered: programs whose `produceComponentIR` call returns `unavailable` (negative tests) and IR literals a test builds inline and hands straight to an emitter without going through the producer.

## Storage

The plain text of the baselines is about 7.5 MB, far over the 2 MB budget, so each file is stored losslessly: a header line with the sha256 and byte length of the text, then the raw-deflated text. Nothing is truncated or sampled; the test asserts the stored size stays within `MAX_BASELINE_BYTES` and `capture.mjs --export` writes the text back out.

Determinism: line endings are pinned to LF and the checkout path is replaced by `<repo>`; virtual projects are replayed under the checkout with an empty `tsconfig.json` standing in for the temporary project's missing one. The same baselines pass from a checkout at another path.

## Maintenance

`tools/inventory.mjs` keeps the manifest in step with the suite:

```sh
node packages/compiler/test/golden/tools/inventory.mjs record   /tmp/golden.jsonl
node packages/compiler/test/golden/tools/inventory.mjs check    /tmp/golden.jsonl
node packages/compiler/test/golden/tools/inventory.mjs generate /tmp/golden.jsonl
node packages/compiler/test/golden/capture.mjs --update
```

`record` runs the suite with `tools/hooks.mjs` loaded, `check` reports programs the manifest misses and replays every entry to prove it reproduces the IR the suite got, and `generate` rewrites `manifest.mjs`.
