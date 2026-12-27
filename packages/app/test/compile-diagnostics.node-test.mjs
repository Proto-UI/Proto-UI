import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, loadProject } from '@proto.ui/app';
import { compileUnit, exitStatus } from '../src/compile.ts';
import * as compileModule from '../src/compile.ts';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const marker = "export const marker = '🙂'; ";

function createProject(t, manifest, sources, externalSources = {}) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-app-diagnostics-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'app');
  mkdirSync(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  for (const name of ['app', 'compiler']) {
    symlinkSync(
      path.join(repository, 'packages', name),
      path.join(root, 'node_modules/@proto.ui', name),
      'dir'
    );
  }
  const put = (base, file, text) => {
    const dest = path.join(base, file);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  };
  put(
    root,
    'proto.config.ts',
    `import { defineConfig } from '@proto.ui/app';\n\nexport default defineConfig(${manifest});\n`
  );
  for (const [file, text] of Object.entries(sources)) put(root, file, text);
  for (const [file, text] of Object.entries(externalSources)) put(directory, file, text);
  return { root, external: (file) => path.join(directory, file) };
}

test('one source keeps sibling exports, failed selections and target outputs separate', async (t) => {
  const { root } = createProject(
    t,
    `{ target: 'react', components: [
    { source: 'src/parts.proto.ts', export: 'First' },
    { source: 'src/parts.proto.ts', export: 'Missing' },
    { source: 'src/parts.proto.ts', export: 'Second' },
    { source: 'src/parts.proto.ts', export: 'First', target: 'web-components', name: 'FirstElement' }
  ] }`,
    {
      'src/parts.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
      export const First = definePrototype({ name: 'first-part', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, setup: () => v => v.el('span', {}, ['alpha text']) });
      export const Second = definePrototype({ name: 'second-part', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, setup: () => v => v.el('span', {}, ['beta text']) });`,
    }
  );
  const project = await loadProject(root);
  const checked = await check(project);
  const byName = Object.fromEntries(checked.units.map((unit) => [unit.name, unit]));
  assert.equal(checked.ok, false);
  assert.match(byName.Missing.diagnostics[0].message, /Missing/);
  for (const name of ['First', 'Second', 'FirstElement']) {
    assert.equal(byName[name].status, 'missing', JSON.stringify(byName[name].diagnostics));
  }
  const batch = await compileModule.compileUnits(project, project.units);
  for (const [i, unit] of project.units.entries()) {
    const solo = await compileUnit(project, unit);
    const result = batch.results[i];
    if (unit.exportName === 'Missing') {
      assert.equal(result.ok, false);
      assert.deepEqual(result.diagnostics, solo.diagnostics);
    } else {
      assert.ok(result.ok && solo.ok);
      assert.equal(result.text, solo.text);
      assert.match(result.text, unit.exportName === 'Second' ? /beta text/ : /alpha text/);
    }
  }
});

test('compile locates a target diagnostic in a uniquely named helper outside the project root', async (t) => {
  const { root, external } = createProject(
    t,
    `{ target: 'web-components' }`,
    {
      'src/entry.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
import { activate } from '../../shared/helper';
export default definePrototype({ name: 'panel', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup(def) {
  const act = def.action('constructor', activate);
  def.expose.action('constructor', act);
  return view => view.el('div');
}});
`,
    },
    { 'shared/helper.ts': `${marker}export function activate() {}\n` }
  );
  const checked = await check(await loadProject(root));
  assert.equal(checked.exitCode, 2, JSON.stringify(checked));
  const [diagnostic] = checked.units[0].diagnostics;
  assert.equal(diagnostic.code, 'host-name');
  assert.equal(diagnostic.category, 'backend-missing');
  assert.equal(
    diagnostic.message,
    'web-components cannot expose "constructor". HTMLElement member, lifecycle callback, or reserved property already uses this name.'
  );
  assert.deepEqual(diagnostic.location, {
    file: external('shared/helper.ts'),
    line: 1,
    column: marker.length + 1,
  });
});

test('compile does not attribute an ambiguous external target span to an in-root helper', async (t) => {
  const { root } = createProject(
    t,
    `{ target: 'web-components' }`,
    {
      'src/entry.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
import { activate as localActivate } from '../helper';
import { activate as outsideActivate } from '../../shared/helper';
export default definePrototype({ name: 'panel', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup(def) {
  const local = def.action('local', localActivate);
  def.expose.action('local', local);
  const act = def.action('constructor', outsideActivate);
  def.expose.action('constructor', act);
  return view => view.el('div');
}});
`,
      'helper.ts': 'export function activate() {}\n',
    },
    { 'shared/helper.ts': `${marker}export function activate() {}\n` }
  );
  const checked = await check(await loadProject(root));
  assert.equal(checked.exitCode, 2, JSON.stringify(checked));
  const [diagnostic] = checked.units[0].diagnostics;
  assert.equal(diagnostic.code, 'host-name');
  assert.equal(diagnostic.location, undefined);
  assert.match(
    diagnostic.message,
    /^helper\.ts:\d+-\d+: web-components cannot expose "constructor"\./
  );
});

test('F-03/F-04: categoryToFailureKind maps every category to one consistent failure kind and exit', () => {
  assert.equal(typeof compileModule.categoryToFailureKind, 'function');
  const expected = [
    ['source-invalid', 'compile', 1],
    ['invalid-ir', 'compile', 1],
    ['internal', 'compile', 1],
    ['configuration', 'configuration', 64],
    ['compiler-missing', 'unavailable', 2],
    ['backend-missing', 'unavailable', 2],
    ['extern-unbound', 'unavailable', 2],
    ['host-unavailable', 'unavailable', 2],
  ];
  for (const [category, failure, exit] of expected) {
    const kind = compileModule.categoryToFailureKind(category);
    assert.equal(kind, failure, category);
    assert.equal(exitStatus([kind]), exit, category);
  }
});

test('F-04: compileUnit host-name backend-missing carries severity, capabilityKey, criterion and trackingRef', async (t) => {
  const { root } = createProject(t, `{ target: 'web-components' }`, {
    'src/entry.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ name: 'panel', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup(def) {
  const act = def.action('constructor', () => undefined);
  def.expose.action('constructor', act);
  return view => view.el('div');
}});
`,
  });
  const project = await loadProject(root);
  const compiled = await compileUnit(project, project.units[0]);
  assert.equal(compiled.ok, false, JSON.stringify(compiled));
  assert.equal(compiled.failure, 'unavailable');
  assert.equal(exitStatus([compiled.failure]), 2);
  const [diag] = compiled.diagnostics;
  assert.equal(diag.code, 'host-name');
  assert.equal(diag.category, 'backend-missing');
  assert.equal(diag.severity, 'info');
  assert.equal(diag.capabilityKey, 'target/web-components/host-name');
  assert.ok('trackingRef' in diag, JSON.stringify(diag));
  assert.ok(diag.trackingRef === null || typeof diag.trackingRef === 'string');
  assert.ok(Array.isArray(diag.criterion) && diag.criterion.length > 0, JSON.stringify(diag));
  assert.equal(diag.ruleId, 'proto/target-lowering');
});

test('F-04: fromFrontend preserves severity, ruleId, criterion, trackingRef, capabilityKey and location.length', async (t) => {
  const invalidProject = createProject(t, `{ target: 'react' }`, {
    'src/entry.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ name: 'bad-bool', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, setup(def) {
  const count = def.state.define<number>('count', { initialize: () => 0 });
  const label = def.derive('label', read => read.get(count) ? 'on' : 'off');
  return view => view.el('span', {}, [view.get(label)]);
}});
`,
  });
  const loadedInvalid = await loadProject(invalidProject.root);
  const invalid = await compileUnit(loadedInvalid, loadedInvalid.units[0]);
  assert.equal(invalid.ok, false, JSON.stringify(invalid));
  assert.equal(invalid.failure, 'compile');
  assert.equal(exitStatus([invalid.failure]), 1);
  const boolDiag = invalid.diagnostics.find((item) => item.code === 'PUI_BOOL_CONDITION');
  assert.ok(boolDiag, JSON.stringify(invalid.diagnostics));
  assert.equal(boolDiag.category, 'source-invalid');
  assert.equal(boolDiag.severity, 'error');
  assert.equal(boolDiag.ruleId, 'proto/explicit-bool-condition');
  assert.deepEqual(boolDiag.criterion, ['C-COMPILER-FOUNDATION-0001-VALUES']);
  assert.equal(boolDiag.trackingRef, undefined);
  assert.equal(boolDiag.capabilityKey, undefined);
  assert.ok(boolDiag.location && boolDiag.location.length > 0, JSON.stringify(boolDiag));

  const missingProject = createProject(t, `{ target: 'react' }`, {
    'src/entry.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
type Domain = 1 | 2;
export default definePrototype({ name: 'missing-cap', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, setup(def) {
  const value = def.state.define<Domain>('value', { initialize: () => 1 });
  def.expose.state('value', value);
  return view => view.el('span', {}, ['visible']);
}});
`,
  });
  const loadedMissing = await loadProject(missingProject.root);
  const missing = await compileUnit(loadedMissing, loadedMissing.units[0]);
  assert.equal(missing.ok, false, JSON.stringify(missing));
  assert.equal(missing.failure, 'unavailable');
  assert.equal(exitStatus([missing.failure]), 2);
  assert.ok(missing.diagnostics.length > 0);
  for (const diag of missing.diagnostics) {
    assert.equal(diag.category, 'compiler-missing');
    assert.equal(diag.severity, 'info');
    assert.equal(typeof diag.ruleId, 'string');
    assert.ok(Array.isArray(diag.criterion) && diag.criterion.length > 0);
    assert.equal(typeof diag.capabilityKey, 'string');
    assert.ok('trackingRef' in diag, JSON.stringify(diag));
    assert.ok(diag.location && diag.location.length > 0, JSON.stringify(diag));
  }
});
