/** Compile performance samples for empty, single and edit-incremental workloads.
 * node --expose-gc packages/compiler/test/benchmark-compile.mjs [repeats=7]
 * Output hashes are checked across samples; batch and pressure benchmarks remain in
 * benchmark.mjs and benchmark-hot-paths.mjs.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const script = fileURLToPath(import.meta.url);
const toggleEntry = path.join(repoRoot, 'internal/compiler/examples/controlled-toggle.proto.ts.txt');
const badgeEntry = path.join(repoRoot, 'internal/compiler/examples/readonly-badge.proto.ts.txt');
const examplesProject = path.join(repoRoot, 'internal/compiler/examples/tsconfig.json');
const emptySource = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'empty-probe',
  setup() {
    return (view) => view.el('div', {}, []);
  },
});
`;
const options = { trustedHostTypes: true, minimumReact: '19.2' };
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const median = (values) => {
  const ordered = [...values].sort((a, b) => a - b);
  return (
    (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2
  );
};

if (process.argv.includes('--cold-child')) {
  const importStart = performance.now();
  const [{ createProtoProgram }, { produceComponentIR }, { emitReact }] = await Promise.all([
    import('../src/frontend.ts'),
    import('../src/producer.ts'),
    import('../src/targets/react.ts'),
  ]);
  const compileStart = performance.now();
  const program = createProtoProgram({ rootNames: [toggleEntry], project: examplesProject });
  const produced = produceComponentIR(program, {
    fileName: toggleEntry,
    exportName: 'default',
    publicName: 'ControlledToggle',
  });
  if (produced.status !== 'produced') throw new Error(JSON.stringify(produced.diagnostics));
  const output = emitReact(produced.component, options);
  console.log(
    JSON.stringify({
      importMs: compileStart - importStart,
      compileMs: performance.now() - compileStart,
      digest: sha256(output),
    })
  );
  process.exit(0);
}

const repeats = Number(process.argv[2] ?? 7);
if (!Number.isInteger(repeats) || repeats < 1)
  throw new Error('repeats must be a positive integer');

const [{ createProtoProgram, analyzeProtoProgram, AUTHORING_DECLARATIONS }, { produceComponentIR }, { emitReact }] =
  await Promise.all([
    import('../src/frontend.ts'),
    import('../src/producer.ts'),
    import('../src/targets/react.ts'),
  ]);

function compile(entry, source, publicName) {
  const program = createProtoProgram({
    rootNames: [entry],
    project: examplesProject,
    ...(source === undefined ? {} : { sourceOverrides: { [entry]: source } }),
  });
  const produced = produceComponentIR(program, {
    fileName: entry,
    exportName: 'default',
    publicName,
  });
  if (produced.status !== 'produced') throw new Error(JSON.stringify(produced.diagnostics));
  return produced.component;
}

function measure(prepare) {
  const samplesMs = [];
  const prepareSamplesMs = [];
  let digest;
  for (let pass = 0; pass <= repeats; pass++) {
    globalThis.gc?.();
    const start = performance.now();
    const component = prepare();
    const prepared = performance.now();
    const output = emitReact(component, options);
    const elapsed = performance.now() - start;
    const next = sha256(output);
    if (digest && next !== digest) throw new Error('compile output changed between samples');
    digest = next;
    if (pass) {
      samplesMs.push(elapsed);
      prepareSamplesMs.push(prepared - start);
    }
  }
  return { samplesMs, prepareSamplesMs, medianMs: median(samplesMs), digest };
}

const empty = measure(() => compile(toggleEntry, emptySource, 'EmptyProbe'));
const single = measure(() => compile(toggleEntry, undefined, 'ControlledToggle'));

const sharedProgram = createProtoProgram({ rootNames: [toggleEntry], project: examplesProject });
const shared = measure(() => {
  const produced = produceComponentIR(sharedProgram, {
    fileName: toggleEntry,
    exportName: 'default',
    publicName: 'ControlledToggle',
  });
  if (produced.status !== 'produced') throw new Error(JSON.stringify(produced.diagnostics));
  return produced.component;
});
if (shared.digest !== single.digest) throw new Error('shared output differs from fresh output');

const coldProcessSamplesMs = [];
const coldCompileSamplesMs = [];
let coldDigest;
for (let pass = 0; pass <= repeats; pass++) {
  const start = performance.now();
  const result = spawnSync(process.execPath, [script, '--cold-child'], { encoding: 'utf8' });
  const wallMs = performance.now() - start;
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  const row = JSON.parse(result.stdout);
  if (coldDigest && row.digest !== coldDigest) throw new Error('cold output changed');
  coldDigest = row.digest;
  if (pass) {
    coldProcessSamplesMs.push(wallMs);
    coldCompileSamplesMs.push(row.compileMs);
  }
}
if (coldDigest !== single.digest) throw new Error('cold output differs from warm output');

const toggleSource = readFileSync(toggleEntry, 'utf8');
const badgeSource = readFileSync(badgeEntry, 'utf8');
const authoringImport = "import { definePrototype, tw } from '@proto.ui/core/authoring';";
const toggleLabel = "renderer.get(active) ? 'On' : 'Off'";
const toggleStyle = "tw('authoring-toggle')";
const badgeRead = 'renderer.get(props.label)';
const toggleText = toggleSource
  .replace(authoringImport, `${authoringImport}\nimport { offLabel, onLabel } from '@shared';`)
  .replace(toggleLabel, 'renderer.get(active) ? onLabel() : offLabel()');
const badgeText = badgeSource
  .replace(authoringImport, `${authoringImport}\nimport { badgeLabel } from '@shared';`)
  .replace(badgeRead, 'badgeLabel(renderer.get(props.label))');
const sharedText = ({ prefix }) => `export function onLabel(): string { return 'On'; }
export function offLabel(): string { return 'Off'; }
export function badgeLabel(label: string): string { return ${JSON.stringify(prefix)} + label; }
`;
const directory = mkdtempSync(path.join(tmpdir(), 'proto-compile-benchmark-'));
try {
  const toggleFile = path.join(directory, 'toggle.proto.ts');
  const badgeFile = path.join(directory, 'badge.proto.ts');
  const sharedFile = path.join(directory, 'shared.ts');
  writeFileSync(toggleFile, toggleText);
  writeFileSync(badgeFile, badgeText);
  writeFileSync(sharedFile, sharedText({ prefix: '[' }));
  writeFileSync(
    path.join(directory, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          paths: {
            '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS],
            '@shared': [sharedFile],
          },
        },
        files: ['toggle.proto.ts', 'badge.proto.ts'],
      },
      null,
      2
    )
  );
  const cache = new Map();
  const compileIncremental = (entry, publicName) => {
    const program = createProtoProgram({
      rootNames: [entry],
      currentDirectory: directory,
      project: path.join(directory, 'tsconfig.json'),
    });
    const analysis = analyzeProtoProgram(program, { target: 'react' });
    const key = `${analysis.sourceClosure.digest}\0${analysis.analysisConfigurationHash}\0react`;
    const cached = cache.get(key);
    if (cached) return { output: cached, hit: true };
    const missAt = performance.now();
    const produced = produceComponentIR(program, {
      fileName: entry,
      exportName: 'default',
      publicName,
    });
    if (produced.status !== 'produced') throw new Error(JSON.stringify(produced.diagnostics));
    const output = emitReact(produced.component, options);
    cache.set(key, output);
    return { output, hit: false, missAt };
  };
  const initialToggle = compileIncremental(toggleFile, 'ControlledToggle').output;
  const initialBadge = compileIncremental(badgeFile, 'AuthoringBadge').output;
  const editedSamplesMs = [];
  const editLookupSamplesMs = [];
  const reusedSamplesMs = [];
  const hits = [];
  for (let iteration = 1; iteration <= repeats; iteration++) {
    writeFileSync(
      toggleFile,
      toggleText.replace(toggleStyle, `tw('authoring-toggle-${iteration}')`)
    );
    const editStart = performance.now();
    const edited = compileIncremental(toggleFile, 'ControlledToggle');
    editedSamplesMs.push(performance.now() - editStart);
    if (edited.hit) throw new Error('edited entry must invalidate');
    editLookupSamplesMs.push(edited.missAt - editStart);
    const reuseStart = performance.now();
    const reused = compileIncremental(badgeFile, 'AuthoringBadge');
    reusedSamplesMs.push(performance.now() - reuseStart);
    if (!reused.hit) throw new Error('unchanged entry must reuse its cached output');
    if (reused.output !== initialBadge) throw new Error('reused output changed');
    if (iteration === 1 && edited.output === initialToggle)
      throw new Error('edited output did not change');
    hits.push(reused.hit);
  }
  writeFileSync(toggleFile, toggleText);
  cache.clear();
  const freshToggle = compileIncremental(toggleFile, 'ControlledToggle').output;
  const freshBadge = compileIncremental(badgeFile, 'AuthoringBadge').output;
  if (freshToggle !== initialToggle || freshBadge !== initialBadge)
    throw new Error('clean rebuild differs from incremental result');
  console.log(
    JSON.stringify(
      {
        node: process.version,
        repeats,
        gc: typeof globalThis.gc === 'function',
        workloads: {
          empty,
          single,
          sharedProgram: shared,
          editIncremental: {
            editedSamplesMs,
            editLookupSamplesMs,
            editedMedianMs: median(editedSamplesMs),
            reusedSamplesMs,
            reusedMedianMs: median(reusedSamplesMs),
            hits,
          },
          coldProcess: {
            wallSamplesMs: coldProcessSamplesMs,
            wallMedianMs: median(coldProcessSamplesMs),
            compileSamplesMs: coldCompileSamplesMs,
            compileMedianMs: median(coldCompileSamplesMs),
            digest: coldDigest,
          },
        },
        batchBenchmarks: [
          'node --expose-gc packages/compiler/test/benchmark.mjs . 5',
          'node --expose-gc packages/compiler/test/benchmark-hot-paths.mjs . 7',
        ],
      },
      null,
      2
    )
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
