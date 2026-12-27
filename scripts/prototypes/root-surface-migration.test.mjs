import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { applyPlan, inspectSource, inventory, migrateSource } from './root-surface-migration.mjs';

const file = 'packages/prototypes/base/src/example.proto.ts';
const neutral = { resolution: { kind: 'host' }, layout: { kind: 'neutral' } };
const declared = (tag, contentModel) => ({
  resolution: { kind: 'declared', tag },
  layout: { kind: 'explicit', targets: {} },
  ...(contentModel ? { contentModel } : {}),
});
const source = (
  view = "r.el('div', {}, [r.slot()])",
  api = 'authoring'
) => `import { definePrototype as define, defineAsHook } from '@proto.ui/core${api === 'authoring' ? '/authoring' : ''}';
const hook = defineAsHook({name:'as-example', setup() {}});
export default define({name:'example', setup() { hook(); return r => ${view}; }});`;
const entry = (extra = {}) => ({
  name: 'example',
  reason: 'Reviewed portable owner',
  rootSurface: neutral,
  template: 'unwrap-authoring-root',
  oldTag: 'div',
  ...extra,
});

test('inventory accounts for APIs, aliased declarations, zero-node hooks and root versus child evidence', () => {
  const report = inspectSource(
    file,
    source("r.el('section', {style:tw('block'),tabIndex:0}, [r.el('span',{},['child'])])")
  );
  assert.deepEqual(report.apis, ['authoring']);
  assert.equal(report.declarations[0].disposition, 'zero-node');
  assert.equal(report.declarations[1].rootCandidates[0].tag, 'section');
  assert.match(report.declarations[1].rootCandidates[0].attributes, /tabIndex/);
  assert.equal(report.evidence.template.length, 2);
  assert.ok(report.evidence.styles.length);
  assert.equal(report.declarations[1].disposition, 'review-required');
});
test('neutral wrapper removal is idempotent and does not turn its hook into a Prototype', () => {
  const result = migrateSource(file, source(), [entry()]);
  assert.match(result, /return r => r.slot\(\)/);
  assert.equal(inspectSource(file, result).declarations[0].rootSurface, null);
  assert.equal(migrateSource(file, result, [entry()]), result);
  assert.throws(
    () => migrateSource(file, result, [entry({ rootSurface: declared('section') })]),
    /differs/
  );
});
test('root style becomes setup-owned before conditional hook rules, never on the child', () => {
  const result = migrateSource(file, source("r.el('div', {style:tw('p-2')}, [r.slot()])"), [
    entry({ rootSurface: declared('div'), moveStyleToRule: true }),
  ]);
  assert.match(result, /setup\(def\)/);
  assert.ok(result.indexOf('def.rule(') < result.indexOf('hook();'));
  assert.match(result, /style: tw\('p-2'\)/);
  assert.match(result, /return r => r.slot\(\)/);
});
test('native editors explicitly declare the control and use empty TemplateChildren', () => {
  for (const tag of ['input', 'textarea', 'img']) {
    const result = migrateSource(file, source('r.nativeControl()'), [
      entry({ rootSurface: declared(tag), template: 'native-empty' }),
    ]);
    assert.match(result, /return \(\) => null/);
    assert.doesNotMatch(result, /nativeControl/);
  }
});
test('content-model plans preserve existing legacy children instead of folding them', () => {
  for (const [tag, model] of [
    ['tr', 'table-row'],
    ['td', 'table-cell'],
    ['li', 'list-item'],
    ['option', 'select-option'],
    ['select', undefined],
  ]) {
    const text = source("r.el('span', {}, ['actual child'])", 'legacy');
    const result = migrateSource(file, text, [
      entry({ rootSurface: declared(tag, model), template: 'preserve-children' }),
    ]);
    assert.match(result, /r.el\('span', \{\}, \['actual child'\]\)/);
    assert.equal(inspectSource(file, result).declarations[1].disposition, 'explicit');
  }
});
test('ambiguous, attributed, render-dependent or legacy wrapper rewrites fail closed', () => {
  for (const text of [
    source("r.el('div', {tabIndex:0}, [r.slot()])"),
    source("r.el('div', {}, [r.slot(), r.slot()])"),
    source("r.el('section', {}, [r.slot()])"),
    source(undefined, 'legacy'),
  ]) {
    assert.throws(() => migrateSource(file, text, [entry()]));
  }
  assert.throws(
    () =>
      migrateSource(file, source("r.el('div', {style:r.get(style)}, [r.slot()])"), [
        entry({ moveStyleToRule: true, rootSurface: declared('div') }),
      ]),
    /render-dependent/
  );
  assert.throws(() => migrateSource(file, source(), [entry(), entry()]), /duplicate/);
});
test('file/API counts distinguish mixed files, multiple Prototypes and hook-only files', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'root-inventory-'));
  try {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(
      path.join(root, file),
      source() +
        "\nimport {definePrototype as old} from '@proto.ui/core'; old({name:'old',setup(){}});"
    );
    writeFileSync(
      path.join(root, path.dirname(file), 'hook.proto.ts'),
      "import {defineAsHook} from '@proto.ui/core'; defineAsHook({name:'hook',setup(){}})"
    );
    const report = inventory(root);
    assert.equal(report.totalFiles, 2);
    assert.deepEqual(report.families.base, {
      files: 2,
      authoring: 0,
      legacy: 1,
      mixed: 1,
      other: 0,
      prototypes: 2,
      explicit: 0,
      remaining: 2,
      hooks: 2,
      remainingFiles: 1,
    });
    assert.deepEqual(inventory(root), report);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test('a rejected batch writes no partial migration and the pilot manifest is idempotent', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'root-plan-'));
  try {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), source());
    assert.throws(() =>
      applyPlan(
        root,
        {
          entries: [
            { file, ...entry() },
            { file, ...entry({ name: 'missing' }) },
          ],
        },
        true
      )
    );
    assert.equal(readFileSync(path.join(root, file), 'utf8'), source());
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  assert.deepEqual(
    applyPlan(
      process.cwd(),
      JSON.parse(readFileSync(new URL('./root-surface-pilot.json', import.meta.url), 'utf8'))
    ),
    []
  );
});

test('interrupted metadata-only migrations and painted neutral plans cannot pass as complete', () => {
  const partial = source('r.nativeControl()').replace(
    "name:'example'",
    `rootSurface:${JSON.stringify(declared('input'))},name:'example'`
  );
  assert.throws(
    () =>
      migrateSource(file, partial, [
        entry({ rootSurface: declared('input'), template: 'native-empty' }),
      ]),
    /still has template output/
  );
  assert.throws(
    () =>
      migrateSource(file, source("r.el('div', {style:tw('p-2')}, [r.slot()])"), [
        entry({ moveStyleToRule: true }),
      ]),
    /painted surface cannot be neutral/
  );
});

test('conditional roots are not partially rewritten', () => {
  const conditional = source().replace(
    'hook();',
    "hook(); if (flag) return r => r.el('div', {}, [r.slot()]);"
  );
  assert.throws(
    () => migrateSource(file, conditional, [entry()]),
    /expected one returned renderer/
  );
});
