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

The default layout is one plain UTF-8 text file per logical baseline under `baseline/snapshots/`, named exactly by its logical file name. `baseline/snapshots.index.json` lists those names in sorted order. The files are the sole authority for snapshot bytes. A content change affects only that snapshot in Git. Adding or removing a logical name also changes the index.

`readBaseline` loads the index into the same logical file map used by comparison and per-file diffs. It requires the stored files to be exactly the indexed set (no missing, unlisted or duplicate paths) and decodes every file as strict canonical UTF-8 before accepting it. Entries must have unique relative POSIX names. Empty path segments, dot segments, backslashes, drive separators and control characters are rejected, and an index entry may not escape the snapshot directory. Every logical file has a program directory and a `.golden` suffix.

Every recorded baseline is UTF-8 text, so the layout stores no binary snapshot. The writer rejects ill-formed Unicode.

The legacy single `snapshots.archive.golden` (a v1 envelope carrying a raw-deflated JSON array of `[name, text]` pairs) and directories of individual plain or v1-encoded files remain readable. The layouts cannot be mixed. `--update` writes the complete next layout beside the current one, checks both budgets before installation, then swaps the directories and removes stale files from the previous one. An interrupted swap restores the previous layout on the next read if the destination is absent. With both trees present, reads use the installed layout and writes stop until the `.golden-swap` directory is reconciled. An unrelated `.backup` sibling is never used. `--plain` and `--export` preserve the flat individual-file workflow. A shared compiler change can therefore rewrite many per-entry files, which keeps review possible while the diff remains large. `baselineBytes` measures actual stored files, `canonicalBytes` measures the same payload re-encoded as the legacy archive, and `capture.mjs` enforces both the `MAX_BASELINE_BYTES` budget of 2 MiB on canonical content and the `MAX_BASELINE_STORAGE_BYTES` budget of 16 MiB on the committed tree. `verify-archive.mjs` checks the committed layout and can compare it against a legacy archive. These checks protect storage and byte reproducibility. They do not establish that the generated output is semantically correct, so snapshot changes still require an independent semantic review:

```sh
node packages/compiler/test/golden/verify-archive.mjs
node packages/compiler/test/golden/verify-archive.mjs --archive "$SAVED_V1_ARCHIVE"
```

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

Inventory identities include the selected producing file, the complete sorted root set, compiler configuration, and captured source overrides. A batch project's first root is not necessarily its selected entry. Shared replay inputs are emitted once in the manifest; each export still has its own canonical entry. Temporary project names and symlink aliases are normalized, while distinct source revisions and compiler options remain distinct. The recorder captures external project/configuration reads on every platform and marks calls through the golden replay harness explicitly; replay provenance never suppresses a unique program. Only identical complete input signatures collapse, including repeated harness observations. Stable IDs remain labels for mapped programs; the complete replay signature, not the spelling of an ID, owns identity. Conflicting produced IR for identical replay inputs blocks generation.

Generation also refuses to remove an existing source/virtual replay input silently. When an intentional authoring migration changes those inputs, review a JSON object mapping each changed old entry ID to a nonempty array of recorded canonical IDs, then pass `generate <recording.jsonl> --migration-map <mapping.json>`. Every mapping target must exist in that recording. Keep the reviewed mapping and before/after audit with the migration's external evidence or PR; do not replace missing coverage with an empty mapping. Explicit IR fixture entries remain retained independently, including with `--preserve-ir-from`.

Effective path mappings retain the canonical files behind temporary package symlinks. An escaping relative import can be rebound through a same-length replay-only path alias to its recorded repository declaration; this preserves both its binding and UTF-16 span offsets without depending on the temporary directory depth. Imported project files and package metadata are captured together, including temporary `node_modules` declarations.
