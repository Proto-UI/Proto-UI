/** Run the complete golden corpus, including all six target emitters.
 * node --expose-gc packages/compiler/test/benchmark.mjs [checkout] [repeats] [comparison-checkout]
 * Each checkout warms up once. Paired runs alternate order and require identical outputs.
 * PUI_BENCH_COMPILER_ROOT selects compiler sources while keeping input paths fixed.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const checkout = path.resolve(
  process.argv[2] ?? fileURLToPath(new URL('../../../', import.meta.url))
);
const repeats = Number(process.argv[3] ?? 5);
if (!Number.isInteger(repeats) || repeats < 1)
  throw new Error('repeats must be a positive integer');
const compilerRoot = process.env.PUI_BENCH_COMPILER_ROOT;
if (compilerRoot) {
  if (process.argv[4]) throw new Error('Use one input checkout when selecting compiler sources');
  const directory = path.join(checkout, 'packages/compiler/src') + path.sep;
  const prefix = pathToFileURL(directory).href;
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      return url.startsWith(prefix)
        ? {
            ...result,
            source: readFileSync(
              path.join(
                compilerRoot,
                'packages/compiler/src',
                path.relative(directory, fileURLToPath(url))
              ),
              'utf8'
            ),
          }
        : result;
    },
  });
}
const checkouts = [checkout, ...(process.argv[4] ? [path.resolve(process.argv[4])] : [])];
const runs = await Promise.all(
  checkouts.map(async (root) => ({
    checkout: root,
    renderAll: (
      await import(pathToFileURL(path.join(root, 'packages/compiler/test/golden/harness.mjs')))
    ).renderAll,
    samplesMs: [],
    cpuSamplesMs: [],
  }))
);
let expected;
for (let pass = 0; pass <= repeats; pass++) {
  for (const run of pass % 2 ? runs : [...runs].reverse()) {
    globalThis.gc?.();
    const cpu = process.cpuUsage(),
      start = performance.now();
    const output = await run.renderAll();
    const elapsed = performance.now() - start,
      usedCpu = process.cpuUsage(cpu);
    const hash = createHash('sha256');
    let files = 0;
    for (const [id, entries] of output)
      for (const [name, text] of entries) {
        hash.update(`${id}\0${name}\0${text}`);
        files++;
      }
    const digest = hash.digest('hex');
    if (expected && digest !== expected)
      throw new Error('Compilation output differs between passes or checkouts');
    expected = digest;
    if (pass) {
      run.samplesMs.push(elapsed);
      run.cpuSamplesMs.push((usedCpu.user + usedCpu.system) / 1000);
    }
    console.error(
      JSON.stringify({ checkout: run.checkout, pass, programs: output.size, files, ms: elapsed })
    );
  }
}
const median = (values) => {
  const ordered = [...values].sort((a, b) => a - b);
  return (
    (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2
  );
};
console.log(
  JSON.stringify({
    node: process.version,
    compilerRoot,
    repeats,
    runs: runs.map(({ renderAll, ...run }) => ({
      ...run,
      medianMs: median(run.samplesMs),
      medianCpuMs: median(run.cpuSamplesMs),
      minMs: Math.min(...run.samplesMs),
      maxMs: Math.max(...run.samplesMs),
    })),
    digest: expected,
  })
);
