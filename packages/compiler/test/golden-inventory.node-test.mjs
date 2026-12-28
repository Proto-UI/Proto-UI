import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  checkout,
  irDigest,
  normalizeObservation,
  observe,
  signature,
} from './golden/tools/inventory-model.mjs';

const root = `${checkout}/packages/compiler/test/fixtures/authoring-feedback/feedback.proto.ts.txt`;
const helper = `${checkout}/packages/compiler/test/fixtures/authoring-equals/parity.proto.ts.txt`;
const program = (extra = {}) => ({
  id: 'p',
  currentDirectory: checkout,
  rootNames: [root],
  files: { [root]: { text: readFileSync(root, 'utf8') } },
  read: {},
  ...extra,
});
const produce = (extra = {}) => ({
  t: 'produce',
  program: 'p',
  test: 'genuine.node-test.mjs',
  status: 'produced',
  entry: { fileName: root, publicName: 'Part' },
  component: {
    id: 'Part',
    source: { file: path.relative(checkout, root), start: 0, end: 1 },
    value: 1,
  },
  ...extra,
});
const recorded = (input, calls) => [{ t: 'program', ...input }, ...calls];

test('selected entry and the complete sorted root set own identity, independent of caller order', () => {
  const input = program({ rootNames: [helper, root] });
  const call = produce();
  const first = observe(recorded(input, [call]));
  const second = observe(recorded({ ...input, rootNames: [root, helper, root] }, [call]));
  assert.deepEqual(first.anomalies, []);
  const a = [...first.observed.values()][0].entry,
    b = [...second.observed.values()][0].entry;
  assert.equal(a.entry, path.relative(checkout, root));
  assert.deepEqual(
    a.rootNames,
    [helper, root].sort().map((name) => path.relative(checkout, name))
  );
  assert.equal(a.id, b.id);
  const other = [
    ...observe(
      recorded(input, [produce({ entry: { fileName: helper, publicName: 'Part' } })])
    ).observed.values(),
  ][0].entry;
  assert.notEqual(a.id, other.id);
});

test('configuration and every source override distinguish programs; object insertion order does not', () => {
  const a = normalizeObservation(
    program({ compilerOptions: { paths: { b: ['b'], a: ['a'] } } }),
    produce()
  ).entry;
  const b = normalizeObservation(
    program({ compilerOptions: { paths: { a: ['a'], b: ['b'] } } }),
    produce()
  ).entry;
  assert.equal(signature(a), signature(b));
  assert.notEqual(
    signature(a),
    signature({ ...a, compilerOptions: { paths: { a: ['different'], b: ['b'] } } })
  );
  assert.notEqual(
    signature(a),
    signature({
      ...a,
      sourceOverrides: { [`<repo>/${path.relative(checkout, helper)}`]: 'new helper' },
    })
  );
});

test('temporary directory names and physical aliases do not enter canonical input identity', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'golden-inventory-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const physical = path.join(dir, 'source.ts');
  writeFileSync(physical, 'export {};');
  symlinkSync(dir, `${dir}-alias`, 'dir');
  t.after(() => rmSync(`${dir}-alias`, { force: true }));
  const make = (base) =>
    normalizeObservation(
      program({
        currentDirectory: base,
        rootNames: [`${base}/source.ts`],
        files: { [`${base}/source.ts`]: { text: 'export {};' } },
        read: { [physical]: 'export {};' },
      }),
      produce({ entry: { fileName: `${base}/source.ts` } })
    );
  assert.equal(signature(make(dir).entry), signature(make(`${dir}-alias`).entry));
  assert.equal(make(dir).entry.fileName, 'source.ts');
});

test('duplicate observations collapse only by input; contradictory produced IR stays a blocking anomaly', () => {
  const call = produce();
  const result = observe(recorded(program(), [call, { ...call, test: 'other-test.mjs' }]));
  assert.equal(result.observed.size, 1);
  assert.equal([...result.observed.values()][0].records.length, 2);
  assert.deepEqual(result.anomalies, []);
  const different = observe(
    recorded(program(), [call, { ...call, component: { ...call.component, value: 2 } }])
  );
  assert.equal(different.observed.size, 1);
  assert.match(different.anomalies[0], /2 distinct IR digests/);
});

test('replay provenance and test filenames cannot suppress unique compiler programs', () => {
  const result = observe(
    recorded(program(), [
      produce({ replay: true }),
      produce({ test: 'golden-snapshot.node-test.mjs' }),
    ])
  );
  assert.equal(result.replays.length, 1);
  assert.equal([...result.observed.values()][0].records.length, 2);
  assert.equal(result.observed.size, 1);
});

test('IR normalization masks source locations, not distinct values or statement order', () => {
  const a = { source: { file: 'source.ts', start: 1, end: 2 }, statements: [1, 2] };
  assert.equal(irDigest(a, { cwd: '/tmp/project-a' }), irDigest(a, { cwd: '/tmp/project-b' }));
  assert.notEqual(
    irDigest(a, { cwd: '/tmp/project-a' }),
    irDigest({ ...a, statements: [2, 1] }, { cwd: '/tmp/project-a' })
  );
});

test('real loader records the re-exported frontend binding and emitter without touching unrelated suffixes', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'golden-hooks-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'record.jsonl');
  const hooks = new URL('./golden/tools/hooks.mjs', import.meta.url).href;
  const frontend = new URL('../src/frontend.ts', import.meta.url).href;
  const declaration = new URL('../src/frontend/program.ts', import.meta.url).href;
  const producer = new URL('../src/producer.ts', import.meta.url).href;
  const react = new URL('../src/targets/react.ts', import.meta.url).href;
  const source =
    "import { definePrototype } from '@proto.ui/core/authoring'; export default definePrototype({name:'probe', rootSurface:{resolution:{kind:'host'},layout:{kind:'neutral'}},setup(){return () => null;}});";
  const code = `import assert from 'node:assert/strict'; import {createProtoProgram} from ${JSON.stringify(frontend)}; import {createProtoProgram as actual} from ${JSON.stringify(declaration)}; import {produceComponentIR} from ${JSON.stringify(producer)}; import {emitReact} from ${JSON.stringify(react)}; assert.equal(createProtoProgram,actual); const p=createProtoProgram({rootNames:[${JSON.stringify(root)}],sourceOverrides:{[${JSON.stringify(root)}]:${JSON.stringify(source)}}}); const r=produceComponentIR(p,{fileName:${JSON.stringify(root)}}); assert.equal(r.status,'produced',JSON.stringify(r.diagnostics)); emitReact(r.component); assert.throws(() => emitReact({...r.component,id:7n}), error => error.name === 'ComponentIRDiagnostic');`;
  const child = spawnSync(
    process.execPath,
    ['--import', hooks, '--input-type=module', '-e', code],
    { encoding: 'utf8', env: { ...process.env, GOLDEN_INVENTORY: out, NODE_OPTIONS: '' } }
  );
  assert.equal(child.status, 0, child.stderr);
  const records = readFileSync(out, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(records.filter((r) => r.t === 'program').length, 1);
  assert.equal(records.filter((r) => r.t === 'produce' && r.status === 'produced').length, 1);
  assert.equal(records.filter((r) => r.t === 'emit' && r.target === 'react').length, 2);
  // A same-suffix module outside this compiler must not be patched.
  const unrelated = path.join(dir, 'src/frontend/program.ts');
  mkdirSync(path.dirname(unrelated), { recursive: true });
  writeFileSync(unrelated, 'export const untouched = 1;');
  const external = spawnSync(process.execPath, ['--import', hooks, unrelated], {
    encoding: 'utf8',
    env: { ...process.env, GOLDEN_INVENTORY: out, NODE_OPTIONS: '' },
  });
  assert.equal(external.status, 0, external.stderr);
});

test('real loader remains fail-closed when an exact target loses its declaration', () => {
  const hooks = new URL('./golden/tools/hooks.mjs', import.meta.url).href;
  const declaration = new URL('../src/frontend/program.ts', import.meta.url).href;
  const code = `import {registerHooks} from 'node:module'; registerHooks({load(url,context,next){if(url===${JSON.stringify(declaration)})return {format:'module-typescript',source:'/* export function createProtoProgram() {} */ export const notTheDeclaration = 1;',shortCircuit:true};return next(url,context);}}); await import(${JSON.stringify(hooks)}); await import(${JSON.stringify(declaration)});`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '', GOLDEN_INVENTORY: '' },
  });
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /golden inventory: cannot find createProtoProgram/);
});

test('generation requires a complete explicit mapping instead of silently deleting historical programs', async () => {
  const { preservationErrors } = await import('./golden/tools/inventory-model.mjs');
  const result = observe(recorded(program(), [produce()]));
  const next = [...result.observed.values()][0].entry;
  const old = { ...next, id: 'old-name', source: 'old authoring revision' };
  assert.equal(preservationErrors([old], result.observed).length, 1);
  assert.equal(preservationErrors([old], result.observed, { 'old-name': ['missing'] }).length, 1);
  assert.equal(preservationErrors([old], result.observed, { 'old-name': [] }).length, 1);
  assert.deepEqual(preservationErrors([old], result.observed, { 'old-name': [next.id] }), []);
  assert.deepEqual(preservationErrors([{ ...next, id: 'previous-name' }], result.observed), []);
});

test('virtual replay retains every root but selects the producing file rather than the first root', async () => {
  const { loadProgram } = await import('./golden/harness.mjs');
  const source = (name) =>
    `import {definePrototype} from '@proto.ui/core/authoring'; export default definePrototype({name:${JSON.stringify(name)},rootSurface:{resolution:{kind:'host'},layout:{kind:'neutral'}},setup(){return () => null;}});`;
  const entry = {
    kind: 'virtual',
    dir: 'packages/compiler/test/golden/virtual/inventory-test',
    rootNames: ['a.ts', 'z.ts'],
    fileName: 'z.ts',
    files: { 'a.ts': source('first'), 'z.ts': source('second') },
    publicName: 'Selected',
    exportName: 'default',
  };
  const cache = new Map();
  const result = await loadProgram(entry, cache);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.match(result.component.source.file, /(?:^|\/)z\.ts$/);
  assert.equal(cache.size, 1);
  const other = await loadProgram({ ...entry, fileName: 'a.ts' }, cache);
  assert.match(other.component.source.file, /(?:^|\/)a\.ts$/);
  assert.equal(cache.size, 1, 'selected exports reuse only an identical full program input');
});

test('real producer variants retain naming, accessible orientation, and anatomy-only authoring inputs', async (t) => {
  const { createProtoProgram } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const badge = path.join(checkout, 'internal/compiler/examples/readonly-badge.proto.ts.txt');
  const renamed = produceComponentIR(createProtoProgram({ rootNames: [badge] }), {
    fileName: badge,
    publicName: 'RenamedStatusChip',
  });
  assert.equal(renamed.status, 'produced', JSON.stringify(renamed.diagnostics));
  assert.equal(renamed.component.name, 'RenamedStatusChip');
  const selector = path.join(
    checkout,
    'packages/compiler/test/fixtures/authoring-anatomy/selector.proto.ts.txt'
  );
  const views = `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: {resolution:{kind:'declared',tag:'div'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name:'views', setup(def) {
  const orientation=def.state.define<'horizontal'|'vertical'>('orientation',{initialize:()=> 'vertical'});
  const accessible=asAccessible(); accessible.role('tablist'); accessible.state('orientation',orientation);
  return view => [view.slot()];
}});`;
  const oriented = produceComponentIR(
    createProtoProgram({ rootNames: [selector], sourceOverrides: { [selector]: views } }),
    { fileName: selector, publicName: 'Views' }
  );
  assert.equal(oriented.status, 'produced', JSON.stringify(oriented.diagnostics));
  assert.equal(oriented.component.name, 'Views');
  assert.ok(oriented.component.fields.some((field) => field.binding.name === 'orientation'));
  const dir = mkdtempSync(path.join(tmpdir(), 'golden-anatomy-input-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sample = path.join(dir, 'sample.proto.ts');
  writeFileSync(
    sample,
    `import {createAnatomyFamily,definePrototype} from '@proto.ui/core/authoring';
const FAMILY=createAnatomyFamily('wave9-probe-family',{roles:{root:{}}});
export default definePrototype({rootSurface:{resolution:{kind:'declared',tag:'div'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},name:'anatomy-box',setup(def){def.anatomy.claim(FAMILY,{role:'root'});return view => ['ok'];}});`
  );
  const anatomy = produceComponentIR(
    createProtoProgram({ rootNames: [sample], currentDirectory: dir }),
    { fileName: sample, exportName: 'default' }
  );
  assert.equal(anatomy.status, 'produced', JSON.stringify(anatomy.diagnostics));
  assert.ok(anatomy.component.capabilities.some((cap) => cap.kind === 'anatomy'));
});

test('escaping relative imports retain the same canonical binding and UTF-16 source offsets on replay', async (t) => {
  const { createProtoProgram, AUTHORING_DECLARATIONS } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const { loadProgram } = await import('./golden/harness.mjs');
  const dir = mkdtempSync(path.join(tmpdir(), 'golden-relative-import-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'entry.ts');
  const specifier = path.relative(dir, AUTHORING_DECLARATIONS);
  const source = `import {definePrototype} from ${JSON.stringify(specifier)}; export default definePrototype({name:'escape',rootSurface:{resolution:{kind:'host'},layout:{kind:'neutral'}},setup(){return () => null;}});`;
  writeFileSync(file, source);
  const original = produceComponentIR(
    createProtoProgram({ rootNames: [file], currentDirectory: dir }),
    { fileName: file }
  );
  assert.equal(original.status, 'produced', JSON.stringify(original.diagnostics));
  const input = {
    id: 'escape',
    currentDirectory: dir,
    rootNames: [file],
    files: { [file]: { text: source } },
    read: {},
    closure: { resolutions: [{ from: file, specifier, resolvedPath: AUTHORING_DECLARATIONS }] },
  };
  const { entry, context } = normalizeObservation(input, { entry: { fileName: file } });
  assert.equal(
    entry.files['entry.ts'].length,
    source.length,
    'import-only edits must not shift source spans'
  );
  const replayEntry = { ...entry, dir: 'packages/compiler/test/golden/virtual/escape-test' };
  const replay = await loadProgram(replayEntry);
  assert.equal(replay.status, 'produced', JSON.stringify(replay.diagnostics));
  const base = path.join(checkout, replayEntry.dir);
  assert.equal(
    irDigest(original.component, context),
    irDigest(replay.component, {
      cwd: base,
      base,
      virtual: true,
      files: replay.sourceClosure.files.map((file) => file.path),
    })
  );
  assert.equal(replay.component.source.start, original.component.source.start);
  assert.equal(replay.component.source.end, original.component.source.end);
});

test('stable labels survive approved input migration without merging distinct programs', async () => {
  const { preserveManifestIds } = await import('./golden/tools/inventory-model.mjs');
  const result = observe(recorded(program(), [produce()]));
  const item = [...result.observed.values()][0];
  const canonicalId = item.entry.id;
  const previous = { ...item.entry, id: 'stable-example', source: 'previous revision' };
  preserveManifestIds([previous], result.observed, { 'stable-example': [canonicalId] });
  assert.equal(item.entry.id, 'stable-example');
  assert.equal(result.observed.size, 1);
  preserveManifestIds([{ ...item.entry }], result.observed);
  assert.equal(item.entry.id, 'stable-example');
});

test('known portable replay definitions do not become new checkout-local programs after relocation', () => {
  const temporary = '/tmp/inventory-fixed-point';
  const source = 'export {};';
  const original = program({
    id: 'outside',
    currentDirectory: temporary,
    rootNames: [`${temporary}/entry.ts`],
    files: { [`${temporary}/entry.ts`]: { text: source } },
  });
  const call = produce({
    program: 'outside',
    entry: { fileName: `${temporary}/entry.ts`, publicName: 'Part' },
    component: { value: 1, source: { file: 'entry.ts', start: 0, end: 1 } },
  });
  const portable = normalizeObservation(original, call).entry;
  const { fileName, publicName, exportName, ...input } = portable;
  const replayDir = path.join(checkout, 'packages/compiler/test/golden/virtual/fixed-point');
  const replay = program({
    id: 'inside',
    currentDirectory: replayDir,
    rootNames: [`${replayDir}/entry.ts`],
    files: { [`${replayDir}/entry.ts`]: { text: source, override: true } },
  });
  const result = observe([
    ...recorded(original, [call]),
    { t: 'replay-input', id: 'definition', input },
    { t: 'program', ...replay },
    {
      ...call,
      program: 'inside',
      replayInput: 'definition',
      replaySelection: {
        fileName,
        publicName,
        exportName,
        dir: 'packages/compiler/test/golden/virtual/fixed-point',
      },
    },
  ]);
  assert.deepEqual(result.anomalies, []);
  assert.equal(result.observed.size, 1);
  assert.equal([...result.observed.values()][0].records.length, 2);
});

test('a virtual project retains a sibling helper outside its immediate directory in IR identity', () => {
  const a = { source: { file: 'helper.ts', start: 0, end: 1 } };
  const outside = '/tmp/portable-project/app',
    inside = path.join(checkout, 'packages/compiler/test/golden/virtual/sibling');
  const digest = (base) =>
    irDigest(a, {
      cwd: base,
      base,
      virtual: true,
      files: [path.resolve(base, '../shared/helper.ts')],
      projectFiles: [path.resolve(base, '../shared/helper.ts')],
    });
  assert.equal(digest(outside), digest(inside));
});
