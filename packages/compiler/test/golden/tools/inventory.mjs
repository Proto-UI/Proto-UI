/**
 * Manifest inventory: record what the compiler test suite hands to the
 * producer, and keep `manifest.mjs` in step with it.
 *
 *   node packages/compiler/test/golden/tools/inventory.mjs record   <file.jsonl>
 *   node packages/compiler/test/golden/tools/inventory.mjs check    <file.jsonl>
 *   node packages/compiler/test/golden/tools/inventory.mjs generate <file.jsonl>
 *     [--preserve-ir-from <previous-manifest.mjs>]
 *
 * `record` runs the whole compiler test suite with `tools/hooks.mjs` loaded;
 * it is a maintenance tool, not part of the default test run. Use it after
 * changing tests so that a new or edited test-local program is baselined too:
 * `generate` rewrites `manifest.mjs` from the recording, `check` reports drift
 * and replays every manifest entry to prove it reproduces the suite's IR.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import prettier from 'prettier';
import { loadProgram } from '../harness.mjs';
import {
  canonical,
  hash,
  irDigest,
  observe,
  preservationErrors,
  preserveManifestIds,
  signature,
} from './inventory-model.mjs';
import { IR_MODULES, MANIFEST } from '../manifest.mjs';

const repoRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const [command, file, ...options] = process.argv.slice(2);
const flags = new Map();
for (let index = 0; index < options.length; index += 2)
  flags.set(options[index], options[index + 1]);
if (
  !['record', 'check', 'generate'].includes(command) ||
  !file ||
  (options.length &&
    !(
      command === 'generate' &&
      options.length % 2 === 0 &&
      [...flags].every(
        ([key, value]) => ['--preserve-ir-from', '--migration-map'].includes(key) && value
      )
    ))
) {
  console.error(
    'usage: inventory.mjs record|check|generate <file.jsonl> [--preserve-ir-from <previous-manifest.mjs>] [--migration-map <mapping.json>]'
  );
  process.exit(2);
}

if (command === 'record') {
  rmSync(file, { force: true });
  const hooks = fileURLToPath(new URL('./hooks.mjs', import.meta.url));
  const result = spawnSync(
    'node',
    ['--test', '--test-concurrency=2', 'packages/compiler/test/*.node-test.mjs'],
    {
      cwd: repoRoot,
      shell: true,
      stdio: 'inherit',
      env: {
        ...process.env,
        GOLDEN_INVENTORY: path.resolve(file),
        NODE_OPTIONS: `--import ${hooks}`,
      },
    }
  );
  console.log(`inventory written to ${file} (test suite exit code ${result.status})`);
  process.exit(0);
}

const records = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const { observed, anomalies } = observe(records);
const irEntries = async () => {
  // Some fixture modules also export helpers requiring parameters. Their
  // explicitly selected IR programs must survive regeneration even though
  // the entire module is not listed in IR_MODULES.
  const restored = flags.has('--preserve-ir-from')
    ? (await import(pathToFileURL(path.resolve(flags.get('--preserve-ir-from'))).href)).MANIFEST
    : [];
  if (!Array.isArray(restored)) throw new Error('The previous manifest must export MANIFEST.');
  const entries = new Map(),
    ids = new Map();
  const add = (entry) => {
    const key = signature(entry),
      previous = entries.get(key),
      previousKey = ids.get(entry.id);
    if (previous && previous.id !== entry.id)
      throw new Error(`IR ${entry.module}#${entry.export} has conflicting manifest ids.`);
    if (previousKey && previousKey !== key)
      throw new Error(`IR manifest id ${entry.id} names distinct programs.`);
    entries.set(key, entry);
    ids.set(entry.id, key);
  };
  for (const entry of [...MANIFEST, ...restored]) if (entry.kind === 'ir') add(entry);
  for (const module of IR_MODULES) {
    const exported = await import(new URL(`../../fixtures/${module}`, import.meta.url));
    for (const name of Object.keys(exported).sort()) {
      if (typeof exported[name] !== 'function') continue;
      const entry = {
        id: `ir/${module.replace(/\.ts$/, '')}/${name}`,
        kind: 'ir',
        module,
        export: name,
      };
      if (!entries.has(signature(entry))) add(entry);
    }
  }
  for (const entry of entries.values()) {
    const exported = await import(new URL(`../../fixtures/${entry.module}`, import.meta.url));
    if (typeof exported[entry.export] !== 'function')
      throw new Error(
        `${entry.id}: retained IR fixture ${entry.module}#${entry.export} is missing; retire its manifest entry explicitly.`
      );
  }
  return [...entries.values()].sort((a, b) => a.id.localeCompare(b.id));
};
const allIrEntries = await irEntries();

if (command === 'generate') {
  const mapping = flags.has('--migration-map')
    ? JSON.parse(readFileSync(flags.get('--migration-map'), 'utf8'))
    : {};
  anomalies.push(...preservationErrors(MANIFEST, observed, mapping));
  if (anomalies.length) {
    for (const anomaly of anomalies) console.error(`ANOMALY ${anomaly}`);
    console.error('Manifest generation stopped before replacing the previous inventory.');
    process.exit(1);
  }
  preserveManifestIds(MANIFEST, observed, mapping);
  const str = (value) => JSON.stringify(value);
  const shared = new Map();
  for (const { entry } of observed.values()) {
    if (entry.kind === 'ir') continue;
    const { id, dir, entry: selected, fileName, publicName, exportName, ...input } = entry;
    const key = JSON.stringify(canonical(input));
    if (!shared.has(key)) shared.set(key, { key: `input_${hash(input).slice(0, 16)}`, input });
  }
  const lines = [
    '/**',
    ' * Golden snapshot manifest: every program the compiler test suite hands to the',
    ' * producer, plus every IR program exported by the shared fixture modules.',
    ' *',
    ' * Generated by `tools/inventory.mjs generate` from an instrumented run of',
    ' * `node --test packages/compiler/test/*.node-test.mjs`. `kind`:',
    ' *   source  - authored file on disk, optionally with the source override of a test;',
    ' *             `cwd` is the directory spans are relative to when it is not the repo root',
    ' *   virtual - a project a test writes to a temporary directory, replayed in memory',
    ' *             from the files the compiler read (`<repo>/...` names point at checkout files)',
    ' *   ir      - hand-built ComponentIR from shared fixture modules and retained explicit entries',
    ' */',
    `export const IR_MODULES = [${IR_MODULES.map(str).join(', ')}];`,
    '',
    ...[...shared.values()]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(({ key, input }) => `const ${key} = ${JSON.stringify(input)};`),
    '',
    'export const MANIFEST = [',
  ];
  const list = [...observed.values()]
    .filter(({ entry }) => entry.kind !== 'ir')
    .sort((a, b) => a.entry.id.localeCompare(b.entry.id));
  for (const { entry, tests } of list) {
    lines.push('  {');
    lines.push(`    id: ${str(entry.id)},`);
    lines.push(`    kind: ${str(entry.kind)},`);
    lines.push(`    origin: ${str([...tests].sort().join(', '))},`);
    const { id, dir, entry: selected, fileName, publicName, exportName, ...input } = entry;
    const sharedInput = shared.get(JSON.stringify(canonical(input)));
    lines.push(`    ...${sharedInput.key},`);
    for (const [key, value] of Object.entries({
      ...(selected ? { entry: selected } : {}),
      ...(fileName ? { fileName } : {}),
      ...(dir ? { dir } : {}),
      publicName,
      exportName,
    }))
      lines.push(`    ${key}: ${str(value)},`);
    lines.push('  },');
  }
  for (const entry of allIrEntries) {
    lines.push('  {');
    lines.push(`    id: ${str(entry.id)},`);
    lines.push('    kind: "ir",');
    lines.push(`    module: ${str(entry.module)},`);
    lines.push(`    export: ${str(entry.export)},`);
    lines.push('  },');
  }
  lines.push('];');
  // The commit hook formats staged `.mjs` files, so the manifest is written in
  // its formatted form and `generate` is idempotent under `prettier --write`.
  const manifestUrl = new URL('../manifest.mjs', import.meta.url);
  const config = await prettier.resolveConfig(manifestUrl.pathname);
  const formatted = await prettier.format(`${lines.join('\n')}\n`, {
    ...config,
    filepath: manifestUrl.pathname,
  });
  writeFileSync(manifestUrl, formatted);
  console.log(
    `manifest.mjs: ${list.length} source/virtual programs + ${allIrEntries.length} IR programs, ${anomalies.length} anomalies`
  );
  for (const anomaly of anomalies) console.log(`  ANOMALY ${anomaly}`);
  process.exit(anomalies.length > 0 ? 1 : 0);
}

const manifest = new Map(MANIFEST.map((entry) => [signature(entry), entry]));
if (manifest.size !== MANIFEST.length) anomalies.push('duplicate manifest program signatures');
if (new Set(MANIFEST.map((entry) => entry.id)).size !== MANIFEST.length)
  anomalies.push('duplicate manifest IDs');
const missing = [...observed.entries()].filter(([key]) => !manifest.has(key));
const stale = [...manifest.entries()].filter(
  ([key]) => !observed.has(key) && JSON.parse(key).kind !== 'ir'
);
const irExports = new Set(
  MANIFEST.filter((entry) => entry.kind === 'ir').map((entry) => `${entry.module}#${entry.export}`)
);
const uncoveredExports = allIrEntries
  .map((entry) => `${entry.module}#${entry.export}`)
  .filter((name) => !irExports.has(name));

// Replay: every manifest entry must reproduce, from the manifest alone, the
// ComponentIR the suite got from the same program.
const replayed = [];
const programCache = new Map();
for (const [key, { tests, digests }] of observed) {
  const manifestEntry = manifest.get(key);
  if (!manifestEntry) continue;
  const base = path.join(
    repoRoot,
    manifestEntry.kind === 'virtual' ? manifestEntry.dir : (manifestEntry.cwd ?? '')
  );
  const cwd =
    manifestEntry.kind === 'virtual' && manifestEntry.cwd
      ? manifestEntry.cwd.replace('<repo>', repoRoot.replace(/\/$/, ''))
      : base;
  try {
    const result = await loadProgram(manifestEntry, programCache);
    if (result.status !== 'produced' || !result.component) {
      replayed.push(
        `  ! ${manifestEntry.id}: recorded produced, replayed ${result.status}: ${result.diagnostics?.[0]?.message ?? 'no ComponentIR'}`
      );
      continue;
    }
    // Same masking as tools/hooks.mjs: the program directory is not part of the IR.
    const actual = irDigest(result.component, {
      cwd,
      base,
      virtual: manifestEntry.kind === 'virtual',
      projectFiles: Object.keys(manifestEntry.files ?? {})
        .filter((name) => !name.startsWith('<repo>/'))
        .map((name) => path.resolve(base, name)),
      files: result.sourceClosure?.files?.map((file) => file.path) ?? [],
    });
    if (!digests.has(actual)) {
      replayed.push(
        `  ! ${manifestEntry.id}: replayed IR differs from the suite's (${[...tests].sort().join(', ')})`
      );
    }
  } catch (error) {
    replayed.push(`  ! ${manifestEntry.id}: replay threw ${error.message.split('\n')[0]}`);
  }
}

console.log(`produced programs in the run: ${observed.size}; manifest entries: ${MANIFEST.length}`);
console.log(`not in the manifest: ${missing.length}`);
for (const [, { entry, tests }] of missing) {
  console.log(`  + ${JSON.stringify(entry)}  (${[...tests].sort().join(', ')})`);
}
console.log(`in the manifest but not produced by the run: ${stale.length}`);
for (const [, entry] of stale) console.log(`  - ${entry.id}`);
console.log(`fixture IR exports not in the manifest: ${uncoveredExports.length}`);
for (const name of uncoveredExports) console.log(`  + ${name}`);
console.log(`replayed programs whose IR differs from the suite's: ${replayed.length}`);
for (const line of replayed) console.log(line);
console.log(
  `recorded manifest replays (deduplicated by full input): ${records.filter((r) => r.t === 'produce' && r.status === 'produced' && r.replay).length}`
);
console.log(`anomalies: ${anomalies.length}`);
for (const anomaly of anomalies) console.log(`  ANOMALY ${anomaly}`);
process.exit(
  missing.length + stale.length + uncoveredExports.length + replayed.length + anomalies.length > 0
    ? 1
    : 0
);
