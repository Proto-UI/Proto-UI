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
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import prettier from 'prettier';
import { loadProgram } from '../harness.mjs';
import { IR_MODULES, MANIFEST } from '../manifest.mjs';

const repoRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const [command, file, ...options] = process.argv.slice(2);
if (
  !['record', 'check', 'generate'].includes(command) ||
  !file ||
  (options.length &&
    !(command === 'generate' && options.length === 2 && options[0] === '--preserve-ir-from'))
) {
  console.error(
    'usage: inventory.mjs record|check|generate <file.jsonl> [--preserve-ir-from <previous-manifest.mjs>]'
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

const checkout = repoRoot.slice(0, -1);
const inRepo = (absolute) => absolute.startsWith(repoRoot);
const rel = (absolute) => (inRepo(absolute) ? absolute.slice(repoRoot.length) : null);
/** Manifest text is portable: `<repo>` stands for the checkout. */
const portable = (value) => {
  if (typeof value === 'string') return value.split(checkout).join('<repo>');
  if (Array.isArray(value)) return value.map(portable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, portable(item)]));
  }
  return value;
};
// An explicit paths map overrides the nearest project's mappings. Removing
// even the standard authoring entry can select a different declaration.
const compilerOptionsOf = (options) => (options ? portable(options) : null);
/** `createProtoProgram` resolves the nearest project from the entry. */
const nearestProject = (absolute, files) => {
  let dir = path.dirname(absolute);
  while (dir.length > 1) {
    const candidate = path.join(dir, 'tsconfig.json');
    if (files[candidate]?.override || existsSync(candidate)) return candidate;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
};
const nameOf = (absolute, cwd) => {
  if (inRepo(absolute)) return `<repo>/${rel(absolute)}`;
  const name = path.relative(cwd, absolute);
  // A root outside both the temporary project and the checkout (a CLI run
  // from the repository root) only ever surfaces as its base name.
  return name.startsWith('..') ? path.basename(absolute) : name;
};
const sha8 = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 8);

/** Temporary project prefixes of tests that drive the compiler through the CLI. */
const CLI_TEST_BY_PREFIX = {
  'proto-wc-retired-action-': 'authored-action-retirement-web-components.node-test.mjs',
  'proto-wc-first-fixed-input-': 'authored-fixed-input-web-components.node-test.mjs',
  'proto-vue-retired-view-': 'authored-view-retirement-vue.node-test.mjs',
  'proto-cli-externs-': 'extern-bindings-cli.node-test.mjs',
  'proto-flutter-cli-': 'flutter-target.node-test.mjs',
  'proto-input-profile-': 'input-profile.node-test.mjs',
  'proto-middle-end-': 'middle-end.node-test.mjs',
  'proto-source-project-': 'producer.node-test.mjs',
  'proto-output-alias-': 'source-cli-output.node-test.mjs',
  'proto-source-output-': 'source-cli-output.node-test.mjs',
};

const signature = (entry) =>
  JSON.stringify(
    entry.kind === 'source'
      ? {
          kind: 'source',
          entry: entry.entry,
          cwd: entry.cwd ?? '',
          project: entry.project ?? null,
          compilerOptions: entry.compilerOptions ?? null,
          source: entry.source ?? null,
          sourceOverrides: entry.sourceOverrides ?? null,
          publicName: entry.publicName ?? null,
          exportName: entry.exportName ?? 'default',
        }
      : entry.kind === 'virtual'
        ? {
            kind: 'virtual',
            rootNames: entry.rootNames,
            project: entry.project ?? null,
            compilerOptions: entry.compilerOptions ?? null,
            files: entry.files,
            publicName: entry.publicName ?? null,
            exportName: entry.exportName ?? 'default',
          }
        : { kind: 'ir', module: entry.module, export: entry.export }
  );

/** One canonical manifest entry per program the recording produced. */
const observe = (records) => {
  const programs = new Map(records.filter((r) => r.t === 'program').map((r) => [r.id, r]));
  // The golden test itself replays manifest programs; those replays are not new
  // programs to inventory.
  const produced = records.filter(
    (r) =>
      r.t === 'produce' && r.status === 'produced' && r.test !== 'golden-snapshot.node-test.mjs'
  );
  const anomalies = [];
  const observed = new Map();
  for (const record of produced) {
    const program = programs.get(record.program);
    if (!program) {
      anomalies.push(`${record.test}: produced IR has no recorded program input`);
      continue;
    }
    const cwd = program.currentDirectory;
    const abs = path.resolve(cwd, program.rootNames[0]);
    const root = program.files[abs] ?? {};
    const publicName = record.entry.publicName ?? null;
    const exportName = record.entry.exportName ?? 'default';
    const compilerOptions = compilerOptionsOf(program.compilerOptions);
    const projectAbs = program.project
      ? path.resolve(cwd, program.project)
      : nearestProject(abs, program.files);
    if (record.entry.fileName && path.resolve(cwd, record.entry.fileName) !== abs) {
      anomalies.push(`entry fileName != rootNames[0]: ${record.test} ${record.entry.fileName}`);
    }
    const short = (test) => test.replace(/\.node-test\.mjs$/, '');
    let test = record.test;
    if (test === 'cli-entry.mjs' && cwd.startsWith(checkout)) test = 'source-cli.node-test.mjs';
    let entry;
    if (cwd.startsWith(checkout) && inRepo(abs)) {
      const entryRel = rel(abs);
      const projectRel = projectAbs ? rel(projectAbs) : null;
      const cwdRel = cwd === checkout ? '' : rel(cwd);
      if (projectAbs && !projectRel) anomalies.push(`project outside repo: ${projectAbs}`);
      const dirName = path.basename(path.dirname(entryRel));
      const base = path.basename(entryRel).replace(/\.proto\.ts\.txt$/, '');
      const sourceOverrides = Object.fromEntries(
        Object.entries(program.files)
          .filter(([name, file]) => name !== abs && file.override)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([name, file]) => [portable(name), portable(file.text)])
      );
      const hasOverrides = Object.keys(sourceOverrides).length > 0;
      entry = {
        id:
          root.override || hasOverrides
            ? `override/${short(test)}/${publicName ?? 'default'}-${sha8({ cwd: cwdRel, source: root.text, ...(hasOverrides ? { sourceOverrides } : {}) })}`
            : `source/${dirName}/${base}.${publicName ?? 'default'}${cwdRel ? `~${cwdRel}` : ''}`,
        kind: 'source',
        entry: entryRel,
        ...(cwdRel ? { cwd: cwdRel } : {}),
        ...(projectRel ? { project: projectRel } : {}),
        ...(compilerOptions ? { compilerOptions } : {}),
        ...(root.override ? { source: portable(root.text) } : {}),
        ...(hasOverrides ? { sourceOverrides } : {}),
        publicName,
        exportName,
      };
    } else {
      if (test === 'cli-entry.mjs') {
        const base = path.basename(cwd);
        const hit = Object.entries(CLI_TEST_BY_PREFIX).find(([prefix]) => base.startsWith(prefix));
        if (hit) test = hit[1];
        else if (base.startsWith('proto-wc-') || base.startsWith('proto-source-cli-')) {
          test = 'source-cli.node-test.mjs';
        } else {
          anomalies.push(`unmapped CLI temporary directory ${base}`);
          test = `cli-${base.replace(/-\w+$/, '')}`;
        }
      }
      const files = {};
      for (const [absolute, text] of Object.entries(record.read ?? {})) {
        const name = nameOf(absolute, cwd);
        if (!name.startsWith('<repo>/')) files[name] = portable(text);
      }
      for (const [absolute, file] of Object.entries(program.files)) {
        if (file.override) files[nameOf(absolute, cwd)] = portable(file.text);
      }
      for (const name of program.rootNames) {
        const absolute = path.resolve(cwd, name);
        const key = nameOf(absolute, cwd);
        const file = program.files[absolute] ?? {};
        if (key.startsWith('<repo>/') && !file.override) continue;
        if (!(key in files)) {
          if (typeof file.text !== 'string')
            anomalies.push(`root text missing: ${test} ${absolute}`);
          else files[key] = portable(file.text);
        }
      }
      let project = null;
      if (projectAbs) {
        project = projectAbs.startsWith(repoRoot)
          ? `<repo>/${rel(projectAbs)}`
          : path.relative(cwd, projectAbs);
        if (project.startsWith('..'))
          anomalies.push(`project outside cwd and repo: ${test} ${projectAbs}`);
        if (!(project in files) && !project.startsWith('<repo>/')) {
          anomalies.push(`project not read by the compiler: ${test} ${project}`);
        }
      }
      const rootNames = program.rootNames.map((name) => nameOf(path.resolve(cwd, name), cwd));
      const digest = sha8({ rootNames, project, compilerOptions, files, publicName, exportName });
      entry = {
        id: `virtual/${short(test)}/${publicName ?? 'default'}-${digest}`,
        kind: 'virtual',
        dir: `packages/compiler/test/golden/virtual/${short(test)}/${digest}`,
        rootNames,
        ...(project ? { project } : {}),
        ...(compilerOptions ? { compilerOptions } : {}),
        files,
        publicName,
        exportName,
      };
    }
    const key = signature(entry);
    if (!observed.has(key)) {
      observed.set(key, { entry, tests: new Set(), digests: new Set() });
    }
    observed.get(key).tests.add(test);
    observed.get(key).digests.add(record.digest);
  }
  return { observed, anomalies: [...new Set(anomalies)] };
};

const records = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const { observed, anomalies } = observe(records);
for (const { entry, digests } of observed.values()) {
  if (digests.size > 1) anomalies.push(`id ${entry.id} has ${digests.size} distinct IR digests`);
}
const byId = new Map();
for (const { entry } of observed.values()) {
  byId.set(entry.id, (byId.get(entry.id) ?? 0) + 1);
}
for (const [id, count] of byId) if (count > 1) anomalies.push(`duplicate id ${id} x${count}`);

const irEntries = async () => {
  // Some fixture modules also export helpers requiring parameters. Their
  // explicitly selected IR programs must survive regeneration even though
  // the entire module is not listed in IR_MODULES.
  const restored = options.length
    ? (await import(pathToFileURL(path.resolve(options[1])).href)).MANIFEST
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
  if (anomalies.length) {
    for (const anomaly of anomalies) console.error(`ANOMALY ${anomaly}`);
    console.error('Manifest generation stopped before replacing the previous inventory.');
    process.exit(1);
  }
  const str = (value) => JSON.stringify(value);
  const lines = [
    '/**',
    ' * Golden snapshot manifest: every program the compiler test suite hands to the',
    ' * producer, plus every IR program exported by the shared fixture modules.',
    ' *',
    ' * @generated by `tools/inventory.mjs generate` from an instrumented run of',
    ' * `node --test packages/compiler/test/*.node-test.mjs`. `kind`:',
    ' *   source  - authored file on disk, optionally with the source override of a test;',
    ' *             `cwd` is the directory spans are relative to when it is not the repo root',
    ' *   virtual - a project a test writes to a temporary directory, replayed in memory',
    ' *             from the files the compiler read (`<repo>/...` names point at checkout files)',
    ' *   ir      - hand-built ComponentIR from shared fixture modules and retained explicit entries',
    ' */',
    `export const IR_MODULES = [${IR_MODULES.map(str).join(', ')}];`,
    '',
    'export const MANIFEST = [',
  ];
  const list = [...observed.values()].sort((a, b) => a.entry.id.localeCompare(b.entry.id));
  for (const { entry, tests } of list) {
    lines.push('  {');
    lines.push(`    id: ${str(entry.id)},`);
    lines.push(`    kind: ${str(entry.kind)},`);
    lines.push(`    origin: ${str([...tests].sort().join(', '))},`);
    for (const [key, value] of Object.entries(entry)) {
      if (key === 'id' || key === 'kind') continue;
      if (key === 'files') {
        lines.push('    files: {');
        for (const [name, text] of Object.entries(value))
          lines.push(`      ${str(name)}: ${str(text)},`);
        lines.push('    },');
      } else if (typeof value === 'object' && value !== null) {
        lines.push(`    ${key}: ${JSON.stringify(value)},`);
      } else {
        lines.push(`    ${key}: ${str(value)},`);
      }
    }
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
for (const [key, { tests, digests }] of observed) {
  const manifestEntry = manifest.get(key);
  if (!manifestEntry) continue;
  const cwd = path.join(
    repoRoot,
    manifestEntry.kind === 'virtual' ? manifestEntry.dir : (manifestEntry.cwd ?? '')
  );
  try {
    const result = await loadProgram(manifestEntry);
    if (result.status !== 'produced' || !result.component) {
      replayed.push(
        `  ! ${manifestEntry.id}: recorded produced, replayed ${result.status}: ${result.diagnostics?.[0]?.message ?? 'no ComponentIR'}`
      );
      continue;
    }
    // Same masking as tools/hooks.mjs: the program directory is not part of the IR.
    const actual = createHash('sha256')
      .update(JSON.stringify(result.component).split(cwd).join('<cwd>'))
      .digest('hex');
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
console.log(`anomalies: ${anomalies.length}`);
for (const anomaly of anomalies) console.log(`  ANOMALY ${anomaly}`);
process.exit(
  missing.length + stale.length + uncoveredExports.length + replayed.length + anomalies.length > 0
    ? 1
    : 0
);
