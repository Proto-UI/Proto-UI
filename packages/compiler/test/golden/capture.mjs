/**
 * Golden baseline capture / check CLI.
 *
 *   node packages/compiler/test/golden/capture.mjs --update      rewrite the baselines
 *   node packages/compiler/test/golden/capture.mjs               print diffs, exit 1 on change
 *   node packages/compiler/test/golden/capture.mjs --export DIR  write the scoped baseline as plain text
 *   node packages/compiler/test/golden/capture.mjs --against DIR compare against DIR
 *                                                               (plain or encoded baselines)
 *
 * `--out DIR` selects the directory `--update` / `--export` / the default
 * comparison work on; `--plain` makes `--update` write flat text files without
 * the snapshot index (the export layout).
 *
 * The default check verifies BOTH the compact full-manifest hash gate (all
 * programs, every IR and target outcome) and the exact full-text snapshots of
 * the scoped corpus. `--update` regenerates both only after the intended
 * change has been reviewed; it renders every one of the 4,283 programs.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  baselineDir,
  compareBaseline,
  readBaseline,
  renderAll,
  writeBaseline,
} from './harness.mjs';
import { compareHashGate, computeHashGate, serializeHashGate } from './hash-gate.mjs';
import { isScoped } from './scope.mjs';

const args = process.argv.slice(2);
const valueOf = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? path.resolve(args[index + 1]) : null;
};
const outDir = valueOf('--out') ?? baselineDir;
const against = valueOf('--against');
const update = args.includes('--update');
const exportDir = valueOf('--export');
const plain = args.includes('--plain');

if (exportDir) {
  const baseline = readBaseline(outDir);
  const rendered = new Map();
  for (const [rel, text] of baseline) {
    const split = rel.lastIndexOf('/'),
      id = rel.slice(0, split),
      name = rel.slice(split + 1);
    if (!rendered.has(id)) rendered.set(id, new Map());
    rendered.get(id).set(name, text);
  }
  writeBaseline(rendered, exportDir, { plain: true });
  console.log(
    `golden: exported ${baseline.size} scoped baseline files as plain text to ${exportDir}`
  );
  process.exit(0);
}

const rendered = await renderAll();
const fileCount = [...rendered.values()].reduce((sum, files) => sum + files.size, 0);
const scoped = new Map([...rendered].filter(([id]) => isScoped(id)));
const scopedFileCount = [...scoped.values()].reduce((sum, files) => sum + files.size, 0);

if (update) {
  const hashGate = serializeHashGate(computeHashGate(rendered));
  const { written, removed, bytes, canonicalBytes } = writeBaseline(scoped, outDir, {
    plain,
    hashGate: plain ? undefined : hashGate,
  });
  console.log(
    `golden: ${rendered.size} programs (${fileCount} logical files) hash-gated, ` +
      `${scoped.size} scoped programs (${scopedFileCount} logical files) -> ${outDir} ` +
      `(${written} stored files written, ${removed.length} removed, ${bytes} bytes on disk, ` +
      `${canonicalBytes} canonical bytes)`
  );
  for (const rel of removed) console.log(`  removed ${rel}`);
  process.exit(0);
}

const target = against ?? outDir;
if (!existsSync(target)) {
  console.error(`golden: no baseline directory at ${target}; run with --update first`);
  process.exit(2);
}
const gateProblems = compareHashGate(rendered, target);
const textProblems = compareBaseline(scoped, target);
const problems = [...gateProblems, ...textProblems];
if (problems.length === 0) {
  console.log(
    `golden: ${rendered.size} programs hash-identical and ${scoped.size} scoped programs ` +
      `byte-identical to ${target}`
  );
  process.exit(0);
}
console.error(`golden: ${problems.length} mismatch(es) against ${target}\n`);
for (const problem of problems) console.error(`${problem}\n`);
process.exit(1);
