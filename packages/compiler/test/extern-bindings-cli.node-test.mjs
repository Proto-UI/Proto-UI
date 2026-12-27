import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReact } from '@proto.ui/compiler/targets/react';
import {
  requireExternBinding,
  selectExternBindings,
} from '@proto.ui/compiler/targets/extern-bindings';
import { ComponentIRDiagnostic, validateComponent } from '@proto.ui/compiler/targets/validate';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const entry = 'app/label.proto.ts';
const bindingsFile = 'host settings/bindings.json';
const loader = 'labels.browser';

const labelSource = `import { declareExtern, definePrototype } from '@proto.ui/core/authoring';
const readLabel = declareExtern<[key: string], string>({
  name: '${loader}', effect: 'after-state-commit', lifetime: 'task', async: true, targets: ['react', 'flutter'],
});
export const Label = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'label', setup(def) {
  const label = def.state.define<string>('label', { initialize: () => '' });
  const load = def.task('load', { policy: 'latest' }, async task => {
    const value = await task.await(readLabel, 'main');
    task.set(label, value);
  });
  const refresh = def.action('refresh', run => { run.start(load); });
  def.lifecycle.onCreated(refresh);
  return view => view.get(label);
} });
`;

function fixture(t, source = labelSource) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-cli-externs-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ['app', 'host settings', 'out'])
    mkdirSync(path.join(cwd, dir), { recursive: true });
  writeFileSync(path.join(cwd, entry), source);
  writeFileSync(path.join(cwd, 'app/tsconfig.json'), JSON.stringify({ files: ['label.proto.ts'] }));
  const compile = (target, output, ...args) => {
    const result = spawnSync(
      process.execPath,
      [cli, 'compile', entry, '--export', 'Label', '--target', target, '--out', output, ...args],
      { cwd, encoding: 'utf8' }
    );
    assert.ifError(result.error);
    assert.equal(result.signal, null, result.stderr);
    return result;
  };
  return { cwd, bindingsPath: path.join(cwd, bindingsFile), compile };
}

test('binding entries require their declared fields to be own properties', (t) => {
  const { cwd } = fixture(t);
  const program = createProtoProgram({ currentDirectory: cwd, rootNames: [entry] });
  const produced = produceComponentIR(program, {
    fileName: entry,
    exportName: 'Label',
    publicName: 'Label',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const [reached] = validateComponent(produced.component);
  const examples = {
    react: { module: './browser-labels', export: 'readLabel' },
    vue2: { module: './vue-labels', export: 'readLabel' },
    vue3: { module: './vue-labels', export: 'readLabel' },
    'web-components': { module: './wc-labels', export: 'readLabel' },
    gpui: { path: 'crate::labels::read_label' },
    flutter: { import: 'package:app/labels.dart', name: 'readLabel' },
  };
  for (const [target, entry] of Object.entries(examples)) {
    const [field, ...rest] = Object.keys(entry);
    const invalid = Object.assign(
      Object.create({ [field]: entry[field] }),
      Object.fromEntries(rest.map((key) => [key, entry[key]])),
      { unrelated: 'value' }
    );
    const bindings = { [loader]: invalid };
    const extern = { ...reached.extern, targets: [target] };
    assert.throws(
      () => selectExternBindings({ [target]: bindings }, target, '--bindings'),
      /must declare/
    );
    assert.throws(
      () => requireExternBinding(extern, target, bindings, reached.source, reached.callPath),
      (error) => error instanceof ComponentIRDiagnostic && error.code === 'extern-unbound'
    );
    const own = { [loader]: entry };
    assert.equal(selectExternBindings({ [target]: own }, target, '--bindings'), own);
    assert.equal(
      requireExternBinding(extern, target, own, reached.source, reached.callPath),
      entry
    );
  }
});

test('selectExternBindings and requireExternBinding support all 6 targets including flutter { import, name }', (t) => {
  const { cwd } = fixture(t);
  const program = createProtoProgram({ currentDirectory: cwd, rootNames: [entry] });
  const produced = produceComponentIR(program, {
    fileName: entry,
    exportName: 'Label',
    publicName: 'Label',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const reached = validateComponent(produced.component);
  assert.equal(reached.length, 1);
  assert.equal(reached[0].extern.name, loader);
  assert.ok(reached[0].callPath.length >= 3, JSON.stringify(reached[0].callPath));

  const doc = {
    react: { [loader]: { module: './browser-labels', export: 'readLabel' } },
    vue3: { [loader]: { module: './vue-labels', export: 'readLabel' } },
    vue2: { [loader]: { module: './vue2-labels', export: 'readLabel' } },
    'web-components': { [loader]: { module: './wc-labels', export: 'readLabel' } },
    gpui: { [loader]: { path: 'crate::labels::read_label' } },
    flutter: { [loader]: { import: 'package:app/labels.dart', name: 'readLabel' } },
  };
  assert.deepEqual(selectExternBindings(doc, 'flutter', '--bindings'), doc.flutter);
  const fl = requireExternBinding(
    reached[0].extern,
    'flutter',
    selectExternBindings(doc, 'flutter', '--bindings'),
    reached[0].source,
    reached[0].callPath
  );
  assert.deepEqual(fl, { import: 'package:app/labels.dart', name: 'readLabel' });

  // Target not declared on extern -> ComponentIRDiagnostic('extern-unbound')
  assert.throws(
    () =>
      requireExternBinding(
        reached[0].extern,
        'gpui',
        selectExternBindings(doc, 'gpui', '--bindings'),
        reached[0].source,
        reached[0].callPath
      ),
    (err) =>
      err instanceof ComponentIRDiagnostic &&
      err.code === 'extern-unbound' &&
      err.category === 'extern-unbound'
  );
  // Missing binding for declared target -> ComponentIRDiagnostic('extern-unbound')
  assert.throws(
    () =>
      requireExternBinding(
        reached[0].extern,
        'flutter',
        undefined,
        reached[0].source,
        reached[0].callPath
      ),
    (err) =>
      err instanceof ComponentIRDiagnostic &&
      err.code === 'extern-unbound' &&
      err.bindings.length >= 3
  );

  const bindings = selectExternBindings(doc, 'react', '--bindings');
  const generated = emitReact(produced.component, { bindings });
  assert.match(generated, /import \{ readLabel as \w+ \} from "\.\/browser-labels";/);
  for (const invalid of [{ export: 'bad-export' }, { module: '  ' }, { module: 'a\0b' }])
    assert.throws(
      () =>
        emitReact(produced.component, {
          bindings: { [loader]: { ...bindings[loader], ...invalid } },
        }),
      (error) =>
        error instanceof ComponentIRDiagnostic &&
        /native export identifier/.test(error.message) &&
        JSON.stringify(error.bindings) === JSON.stringify(reached[0].callPath)
    );
});

test('selectExternBindings rejects invalid flutter and ESM tables', () => {
  const inheritedRequired = Object.create({ import: 'package:a/b.dart', name: 'loader' });
  assert.throws(() =>
    selectExternBindings({ flutter: { inherited: inheritedRequired } }, 'flutter', '--bindings')
  );
  assert.throws(() =>
    selectExternBindings(
      { flutter: { extra: { import: 'package:a/b.dart', name: 'loader', unexpected: 'x' } } },
      'flutter',
      '--bindings'
    )
  );
  assert.throws(() =>
    selectExternBindings({ flutter: { a: { import: 'x' } } }, 'flutter', '--bindings')
  );
  assert.throws(() =>
    selectExternBindings({ flutter: { a: { import: '', name: 'fn' } } }, 'flutter', '--bindings')
  );
  assert.throws(() =>
    selectExternBindings({ flutter: { a: { module: 'x', export: 'y' } } }, 'flutter', '--bindings')
  );
  assert.throws(() => selectExternBindings({ unknown: {} }, 'react', '--bindings'));
  assert.equal(selectExternBindings({}, 'flutter', '--bindings'), undefined);
});

test('malformed binding files and invocations report usage and preserve the output bytes', (t) => {
  const { cwd, bindingsPath, compile } = fixture(t);
  const output = 'out/previous';
  const outputPath = path.join(cwd, output);
  const previous = Buffer.from([0xff, 0x00, 0x0d, 0x0a]);
  writeFileSync(outputPath, previous);
  const cases = [
    ['react', '{', ['--bindings', bindingsFile]],
    ['react', JSON.stringify({ unknown: {} }), ['--bindings', bindingsFile]],
    ['react', JSON.stringify({ react: [] }), ['--bindings', bindingsFile]],
    [
      'react',
      JSON.stringify({ react: { [loader]: { module: './tabs-loader' } } }),
      ['--bindings', bindingsFile],
    ],
    ['gpui', JSON.stringify({ gpui: { [loader]: { path: 7 } } }), ['--bindings', bindingsFile]],
    [
      'flutter',
      JSON.stringify({ flutter: { [loader]: { import: 'package:a/b.dart' } } }),
      ['--bindings', bindingsFile],
    ],
    ['react', '{}', ['--bindings', 'absent.json']],
    ['react', '{}', ['--bindings']],
    ['gpui', '{}', ['--bindings', bindingsFile, '--bindings', bindingsFile]],
  ];
  for (const [target, contents, args] of cases) {
    writeFileSync(bindingsPath, contents);
    const rejected = compile(target, output, ...args);
    assert.equal(
      rejected.status,
      64,
      `${target} ${JSON.stringify(args)} ${contents}\n${rejected.stderr}`
    );
    assert.equal(rejected.stdout, '');
    assert.match(rejected.stderr, /Usage: proto-compiler compile/);
    assert.match(rejected.stderr.split('Usage:')[0], /binding/i);
    assert.deepEqual(readFileSync(outputPath), previous);
  }
});
