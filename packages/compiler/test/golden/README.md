# Compiler golden snapshots

Byte-level baselines for what the compiler generates, so that "the tests are green" also proves the generated artifacts did not move. Generated names are order-dependent (`internType` appends `data:N`, `NameAllocator` appends `_2`/`_3`), so a refactor that only reorders work silently renames output; these baselines make that a test failure.

For every program in `manifest.mjs` the baseline holds two things:

1. `ir.json.golden` — the ComponentIR the producer yields for the program;
2. one file for each required target and the experimental Flutter probe — `react.tsx.golden`, `vue3.ts.golden`, `vue2.ts.golden`, `web-components.ts.golden`, `gpui.rs.golden`, `flutter.dart.golden` — the code the emitter generates for that IR.

The emitters are pure string generators, so no Flutter or cargo toolchain is needed. A target that legitimately refuses a produced component (a `ComponentIRDiagnostic`) is recorded as `<target>.rejected.json.golden` instead of being skipped; any other emitter error fails the test. A recorded program that no longer produces ComponentIR fails capture and comparison. Producer failure cannot replace the program's six target snapshots. Each program's logical file set is checked exactly, so old target code cannot coexist silently with a new rejection.

## Commands

```sh
# default: compare, print a readable diff per changed file, exit 1 on change
node packages/compiler/test/golden/capture.mjs
node --test packages/compiler/test/golden-snapshot.node-test.mjs
node --test packages/compiler/test/golden-storage.node-test.mjs

# after an intended change: rewrite the baselines
node packages/compiler/test/golden/capture.mjs --update

# read the baselines as plain text
node packages/compiler/test/golden/capture.mjs --export /tmp/golden-text
```

`--against DIR` compares the current output with an archive or a directory of plain or encoded baselines. `--out DIR` retargets `--update` / `--export`, and `--plain` makes `--update` write individual text files. Export also writes individual text files and removes stale files in its destination; exporting in place converts an archive to the plain layout.

## What is covered

`manifest.mjs` lists every program the compiler test suite hands to `produceComponentIR` that yields a component, plus the shared IR fixture modules selected by `IR_MODULES` and explicitly retained IR entries:

- `source` — an authored `.proto.ts.txt` on disk (optionally with a test's source override). Every file under `test/fixtures/authoring-*/` and `internal/compiler/examples/` is a manifest entry; a test fails if one is not.
- `virtual` — a project a test writes to a temporary directory, replayed in memory from the files the compiler read while building and producing it.
- `ir` — hand-built ComponentIR from the shared fixture modules.

Not covered: programs whose `produceComponentIR` call returns `unavailable` (negative tests) and IR literals a test builds inline and hands straight to an emitter without going through the producer.

## Storage

The default layout is one `snapshots.archive.golden` file. It contains the complete logical file map as a JSON array of `[relativeName, text]` pairs, sorted by name and raw-deflated together. Shared compression retains repeated output without dropping programs, targets, diagnostics or bytes. The v1 envelope records the SHA-256 and uncompressed UTF-8 byte length of the entire JSON payload. The stored archive must remain within the unchanged `MAX_BASELINE_BYTES` budget of 2 MiB.

`readBaseline` unfolds the archive into the same logical file map used by comparison and per-file diffs. It checks the header, compressed stream, trailing bytes, digest, length and UTF-8 encoding before accepting the JSON. Entries must have unique relative POSIX names and string values. Empty path segments, dot segments, backslashes, drive separators and control characters are rejected. Every logical file has a program directory and a `.golden` suffix.

Existing individually compressed v1 files and plain files remain readable. An archive mixed with individual files is rejected, so neither layout can silently shadow the other. `--update` replaces the previous layout and removes stale files; `--plain` and `--export` preserve the individual-file workflow. `baselineBytes` measures actual stored files, while comparisons operate on every expanded logical file.

Determinism: line endings are pinned to LF and the checkout path is replaced by `<repo>`; virtual projects are replayed under the checkout with an empty `tsconfig.json` standing in for the temporary project's missing one. The same baselines pass from a checkout at another path.

## Maintenance

`tools/inventory.mjs` keeps the manifest in step with the suite:

```sh
node packages/compiler/test/golden/tools/inventory.mjs record   /tmp/golden.jsonl
node packages/compiler/test/golden/tools/inventory.mjs check    /tmp/golden.jsonl
node packages/compiler/test/golden/tools/inventory.mjs generate /tmp/golden.jsonl
node packages/compiler/test/golden/capture.mjs --update
```

`record` runs the suite with `tools/hooks.mjs` loaded, `check` reports programs the manifest misses and replays every entry to prove it reproduces the IR the suite got, and `generate` rewrites `manifest.mjs`. Recording retains the explicit compiler options and every source override, including imported helpers and project files. These inputs are replayed together; dropping an authoring path mapping can select a different declaration from the surrounding project.

Generation merges the existing explicit IR entries with all function exports of `IR_MODULES`. This retains selected programs from modules that also export helpers requiring parameters. A retained entry whose function disappears fails generation until its removal is explicit. To restore entries from an earlier manifest during a migration, supply `generate <recording.jsonl> --preserve-ir-from <previous-manifest.mjs>`; future generations retain them without that option. The Flutter global-pointer and view-task probes use these explicit entries, while structured task-flow exports are discovered through `IR_MODULES`.
