/**
 * Golden baseline capture / check CLI.
 *
 *   node packages/compiler/test/golden/capture.mjs --update      rewrite the baselines
 *   node packages/compiler/test/golden/capture.mjs               print a diff, exit 1 on change
 *   node packages/compiler/test/golden/capture.mjs --export DIR  write the baseline as plain text
 *   node packages/compiler/test/golden/capture.mjs --against DIR compare against DIR
 *                                                               (plain or encoded baselines)
 *
 * `--out DIR` selects the directory `--update` / `--export` / the default
 * comparison work on; `--plain` makes `--update` write flat text files without
 * the snapshot index (the export layout).
 */
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  baselineDir,
  compareBaseline,
  MAX_BASELINE_BYTES,
  MAX_BASELINE_STORAGE_BYTES,
  readBaseline,
  renderAll,
  writeBaseline,
} from './harness.mjs';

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
  console.log(`golden: exported ${baseline.size} baseline files as plain text to ${exportDir}`);
  process.exit(0);
}

const rendered = await renderAll();
const fileCount = [...rendered.values()].reduce((sum, files) => sum + files.size, 0);

if (update) {
  mkdirSync(outDir, { recursive: true });
  const { written, removed, bytes, canonicalBytes } = writeBaseline(rendered, outDir, { plain });
  console.log(
    `golden: ${rendered.size} programs, ${fileCount} logical files -> ${outDir} (${written} stored files written, ${removed.length} removed, ${bytes} bytes on disk, ${canonicalBytes} canonical bytes)`
  );
  for (const rel of removed) console.log(`  removed ${rel}`);
  if (!plain && canonicalBytes > MAX_BASELINE_BYTES) {
    console.error(
      `golden: canonical baseline is ${canonicalBytes} bytes, over the ${MAX_BASELINE_BYTES} byte budget; report it and agree on a storage plan instead of growing it silently`
    );
    process.exit(1);
  }
  if (!plain && bytes > MAX_BASELINE_STORAGE_BYTES) {
    console.error(
      `golden: stored baseline is ${bytes} bytes, over the ${MAX_BASELINE_STORAGE_BYTES} byte budget; reduce the committed snapshot tree before updating it`
    );
    process.exit(1);
  }
  process.exit(0);
}

const target = against ?? outDir;
if (!existsSync(target)) {
  console.error(`golden: no baseline directory at ${target}; run with --update first`);
  process.exit(2);
}
const problems = compareBaseline(rendered, target);
if (problems.length === 0) {
  console.log(`golden: ${rendered.size} programs, ${fileCount} files identical to ${target}`);
  process.exit(0);
}
console.error(`golden: ${problems.length} mismatch(es) against ${target}\n`);
for (const problem of problems) console.error(`${problem}\n`);
process.exit(1);
