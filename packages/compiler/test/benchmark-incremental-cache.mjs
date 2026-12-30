/** Measure cold, warm and single-component-edit incremental CLI compilation.
 * node packages/compiler/test/benchmark-incremental-cache.mjs [components=24] [warmRepeats=5] [editRepeats=3]
 * All compilations run in-process through runCompileCli against one persistent cache directory.
 * Output hashes and changed-manifest counts are checked on every timed pass.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { runCompileCli } from '../src/compile-cli.mjs';

const authoring = fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url));
const components = Number(process.argv[2] ?? 24);
const warmRepeats = Number(process.argv[3] ?? 5);
const editRepeats = Number(process.argv[4] ?? 3);
for (const [name, value] of [
  ['components', components],
  ['warmRepeats', warmRepeats],
  ['editRepeats', editRepeats],
]) {
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);
}

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const median = (values) => {
  const ordered = [...values].sort((left, right) => left - right);
  return (
    (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2
  );
};

function componentSource(index, version) {
  return `import { definePrototype } from '@proto.ui/core/authoring';
import { label } from '@shared';
export default definePrototype({ name: 'bench-${index}-v${version}', setup() {
  return view => view.el('div', {}, [label(), 'component-${index}-v${version}']);
}});
`;
}

function manifestSnapshot(cacheDir) {
  const directory = path.join(cacheDir, 'v1', 'manifests');
  let names = [];
  try {
    names = readdirSync(directory).filter((name) => name.endsWith('.json'));
  } catch {
    return new Map();
  }
  return new Map(
    names.sort().map((name) => [name, sha256(readFileSync(path.join(directory, name)))])
  );
}

function changedManifests(before, after) {
  let changed = 0;
  for (const [name, digest] of after) if (before.get(name) !== digest) changed++;
  for (const name of before.keys()) if (!after.has(name)) changed++;
  return changed;
}

const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'proto-incremental-benchmark-'));
const cwd = path.join(root, 'library');
const cacheDir = path.join(root, 'cache');
mkdirSync(cwd);
writeFileSync(path.join(cwd, 'shared.ts'), 'export function label(): string { return "Shared"; }\n');
writeFileSync(
  path.join(cwd, 'tsconfig.json'),
  JSON.stringify({
    compilerOptions: {
      paths: {
        '@proto.ui/core/authoring': [authoring],
        '@shared': [path.join(cwd, 'shared.ts')],
      },
    },
  })
);
const entries = Array.from({ length: components }, (_, index) => `component-${index}.proto.ts`);
const versions = new Map(entries.map((entry) => [entry, 1]));
for (const [index, entry] of entries.entries()) {
  writeFileSync(path.join(cwd, entry), componentSource(index, versions.get(entry)));
}

async function compile(entry) {
  let stdout = '';
  let stderr = '';
  const code = await runCompileCli(
    ['compile', entry, '--target', 'react', '--cache-dir', cacheDir],
    {
      stdout: { write: (text) => (stdout += text) },
      stderr: { write: (text) => (stderr += text) },
    }
  );
  if (code !== 0) throw new Error(`${entry} failed (${code}): ${stderr}`);
  if (!stdout.includes('export ')) throw new Error(`${entry} produced no export`);
  return stdout;
}

async function compileAll() {
  const outputs = [];
  const samplesMs = [];
  for (const entry of entries) {
    const start = performance.now();
    outputs.push(await compile(entry));
    samplesMs.push(performance.now() - start);
  }
  return { outputs, samplesMs, totalMs: samplesMs.reduce((sum, value) => sum + value, 0) };
}

const previousCwd = process.cwd();
process.chdir(cwd);
try {
  const cold = await compileAll();
  const coldManifests = manifestSnapshot(cacheDir);
  assert.equal(coldManifests.size, components, 'cold build writes one manifest per component');
  assert.equal(new Set(cold.outputs).size, components, 'cold outputs are distinct');
  const coldDigest = sha256(cold.outputs.join('\0'));

  const warmPasses = [];
  for (let pass = 0; pass < warmRepeats; pass++) {
    globalThis.gc?.();
    const before = manifestSnapshot(cacheDir);
    const warm = await compileAll();
    const after = manifestSnapshot(cacheDir);
    assert.equal(changedManifests(before, after), 0, 'warm pass rewrites no manifests');
    assert.deepEqual(warm.outputs, cold.outputs, 'warm outputs match cold outputs');
    warmPasses.push({ totalMs: warm.totalMs, samplesMs: warm.samplesMs });
  }
  const warmTotalMs = median(warmPasses.map((pass) => pass.totalMs));
  const warmComponentMs = median(warmPasses.flatMap((pass) => pass.samplesMs));

  const singleWarmSamples = [];
  for (let pass = 0; pass < warmRepeats; pass++) {
    const start = performance.now();
    const output = await compile(entries[0]);
    singleWarmSamples.push(performance.now() - start);
    assert.equal(output, cold.outputs[0]);
  }
  const singleWarmMs = median(singleWarmSamples);

  const coldSteadyMs = median(cold.samplesMs.slice(1));
  let currentOutputs = [...cold.outputs];
  const editPasses = [];
  for (let round = 0; round < editRepeats; round++) {
    const index = round % entries.length;
    const entry = entries[index];
    const nextVersion = versions.get(entry) + 1;
    versions.set(entry, nextVersion);
    writeFileSync(path.join(cwd, entry), componentSource(index, nextVersion));
    globalThis.gc?.();
    const before = manifestSnapshot(cacheDir);
    const edited = await compileAll();
    const after = manifestSnapshot(cacheDir);
    const changed = changedManifests(before, after);
    assert.equal(changed, 1, `editing ${entry} must rewrite exactly one manifest, wrote ${changed}`);
    assert.notEqual(edited.outputs[index], currentOutputs[index], 'edited output changes');
    for (let other = 0; other < entries.length; other++) {
      if (other !== index) {
        assert.equal(edited.outputs[other], currentOutputs[other], `unaffected ${entries[other]}`);
      }
    }
    currentOutputs = edited.outputs;
    editPasses.push({ totalMs: edited.totalMs, changedManifests: changed, samplesMs: edited.samplesMs });
  }
  const editTotalMs = median(editPasses.map((pass) => pass.totalMs));

  // Fresh no-cache compilation of the last edited entry must match the incremental output.
  const lastIndex = (editRepeats - 1) % entries.length;
  const lastEntry = entries[lastIndex];
  const freshCache = path.join(root, 'fresh-cache');
  let freshStdout = '';
  const freshCode = await runCompileCli(
    ['compile', lastEntry, '--target', 'react', '--cache-dir', freshCache],
    {
      stdout: { write: (text) => (freshStdout += text) },
      stderr: { write: () => {} },
    }
  );
  assert.equal(freshCode, 0);
  assert.equal(freshStdout, currentOutputs[lastIndex], 'incremental output matches a clean build');

  console.log(
    JSON.stringify(
      {
        node: process.version,
        components,
        warmRepeats,
        editRepeats,
        note: 'in-process runCompileCli; cold includes first TypeScript/producer load',
        cold: {
          totalMs: cold.totalMs,
          firstComponentMs: cold.samplesMs[0],
          steadyComponentMedianMs: coldSteadyMs,
          digest: coldDigest,
        },
        warm: {
          totalMs: warmTotalMs,
          componentMedianMs: warmComponentMs,
          speedupVsCold: cold.totalMs / warmTotalMs,
          componentSpeedupVsCold: coldSteadyMs / warmComponentMs,
          manifestsRewritten: 0,
        },
        singleWarm: {
          medianMs: singleWarmMs,
          speedupVsCold: coldSteadyMs / singleWarmMs,
        },
        incrementalEdit: {
          totalMs: editTotalMs,
          speedupVsCold: cold.totalMs / editTotalMs,
          manifestsRewrittenPerEdit: 1,
          editPasses: editPasses.map(({ totalMs, changedManifests }) => ({
            totalMs,
            changedManifests,
          })),
        },
      },
      null,
      2
    )
  );
} finally {
  process.chdir(previousCwd);
  rmSync(root, { recursive: true, force: true });
}
