/** node --expose-gc packages/compiler/test/benchmark-shared-output.mjs <base> <candidate> [repeats=5]
 * 单个工作树基线用 <checkout> --single [repeats=5]，省去第二次编译。
 * Compare fresh-Program React builds and the deployable ES modules for all Web hosts.
 * Each checkout must have dependencies installed and @proto.ui/core built.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { sharedReads } from './fixtures/shared-reads.mjs';

const ids = [
  'base/progress/root',
  'base/meter/root',
  'base/slider/root',
  'shadcn/dropdown/trigger',
  'brutalist/toggle-group/root',
  'shadcn/card/root',
  'shadcn/card/content',
  'base/accordion/heading',
];
const repeats = Number(process.argv[4] ?? 5);
assert.ok(Number.isSafeInteger(repeats) && repeats > 0);
const runs = [];
const count = process.argv[3] === '--single' ? 1 : 2;
for (const checkout of process.argv.slice(2, 2 + count)) {
  const root = path.resolve(checkout);
  const resolveDir = path.resolve(root, 'packages/compiler/test');
  const fixture = pathToFileURL(path.join(resolveDir, 'fixtures/web-hosts.mjs'));
  const { createParts, webEmitters } = await import(fixture);
  const esbuild = createRequire(fixture)('esbuild');
  runs.push({ checkout, root, resolveDir, createParts, webEmitters, esbuild, metrics: {} });
}
assert.equal(runs.length, count);
if (count === 2) assert.equal(runs[0].esbuild.version, runs[1].esbuild.version);

const workloads = {
  official({ createParts }) {
    const part = createParts(ids);
    return ids.map((id) => part(id));
  },
  shared18({ createParts }) {
    return [sharedReads(createParts, 18)];
  },
};

for (const [name, prepare] of Object.entries(workloads)) {
  // Alternate checkout order. Exclude hashing, bundling and one warmup from timings.
  for (let i = 0; i <= repeats; i++) {
    for (const run of i % 2 ? runs : [...runs].reverse()) {
      // Diagnostic source spans are relative to the Program's working directory.
      // Keep path lengths and filenames independent of the checkout location.
      process.chdir(run.root);
      globalThis.gc?.();
      const start = performance.now();
      const parts = prepare(run);
      const prepared = performance.now();
      const output = parts.map((ir) => run.webEmitters.react(ir));
      const ms = performance.now() - start;
      const digest = createHash('sha256').update(output.join('\0')).digest('hex');
      if (!i) run.metrics[name] = { digest, samplesMs: [], prepareSamplesMs: [], bytes: {} };
      else {
        assert.equal(digest, run.metrics[name].digest);
        run.metrics[name].samplesMs.push(ms);
        run.metrics[name].prepareSamplesMs.push(prepared - start);
      }
    }
  }
  for (const run of runs) {
    process.chdir(run.root);
    const measurement = run.metrics[name];
    const sorted = measurement.samplesMs.toSorted((a, b) => a - b);
    measurement.medianMs =
      (sorted[Math.floor((repeats - 1) / 2)] + sorted[Math.floor(repeats / 2)]) / 2;
    globalThis.gc?.();
    const parts = prepare(run);
    for (const [target, emit] of Object.entries(run.webEmitters)) {
      globalThis.gc?.();
      const sources = parts.map((ir) => emit(ir));
      measurement.bytes[target] = await retained(run, sources);
      if (name === 'official') {
        // Separate import paths can retain different subsets of the support library.
        measurement.standalone ??= {};
        const sizes = (measurement.standalone[target] = {});
        for (const [i, source] of sources.entries()) sizes[ids[i]] = await retained(run, [source]);
      }
    }
  }
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      zlib: process.versions.zlib,
      esbuild: runs[0].esbuild.version,
      ids,
      repeats,
      warmups: 1,
      gc: !!globalThis.gc,
      runs: runs.map(({ checkout, metrics }) => ({ checkout, metrics })),
    },
    null,
    2
  )
);

// Bundle all exported parts into one consumer entry, so shared support is counted once.
async function retained({ esbuild, resolveDir, root }, sources) {
  const { outputFiles } = await esbuild.build({
    absWorkingDir: root,
    stdin:
      sources.length === 1
        ? { contents: sources[0], loader: 'tsx', resolveDir }
        : {
            contents: sources.map((_, i) => `export * as part${i} from 'part:${i}';`).join('\n'),
            resolveDir,
          },
    plugins:
      sources.length === 1
        ? []
        : [
            {
              name: 'parts',
              setup(build) {
                build.onResolve({ filter: /^part:/ }, ({ path }) => ({
                  path: path.slice(5),
                  namespace: 'part',
                }));
                build.onLoad({ filter: /.*/, namespace: 'part' }, ({ path }) => ({
                  contents: sources[Number(path)],
                  loader: 'tsx',
                  resolveDir,
                }));
              },
            },
          ],
    bundle: true,
    write: false,
    minify: true,
    format: 'esm',
    jsx: 'automatic',
    target: 'es2022',
    external: ['react', 'react-dom', 'vue'],
  });
  const bytes = outputFiles[0].contents;
  return { minified: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
}
