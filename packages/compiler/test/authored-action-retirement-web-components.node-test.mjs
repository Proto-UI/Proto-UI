import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const authoring = fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url));

test('Web Components read action arguments at live dispatch and ignore them after retirement', async (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-retired-action-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const source = readFileSync(
    new URL('./fixtures/authoring-created/created.proto.ts.txt', import.meta.url),
    'utf8'
  );
  writeFileSync(
    path.join(cwd, 'created.proto.ts'),
    source.replace(
      "    def.expose.state('phase', phase);",
      `    const rename = def.action<[input: { label: string }], void>('rename', (run, input) => {
      run.set(phase, input.label);
    });
    def.expose.action('rename', rename);
    def.expose.state('phase', phase);`
    )
  );
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );
  const emitted = spawnSync(
    process.execPath,
    [
      cli,
      'compile',
      'created.proto.ts',
      '--target',
      'web-components',
      '--name',
      'Created',
      '--out',
      'Created.ts',
    ],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(emitted.status, 0, emitted.stderr);
  const { outputText } = ts.transpileModule(readFileSync(path.join(cwd, 'Created.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });

  const window = new Window();
  t.after(() => window.happyDOM.close());
  const module = { exports: {} };
  new Function(
    'require',
    'module',
    'exports',
    'HTMLElement',
    'document',
    'CustomEvent',
    outputText
  )(require, module, module.exports, window.HTMLElement, window.document, window.CustomEvent);
  window.customElements.define('proto-created-action', module.exports.Created);
  const element = window.document.createElement('proto-created-action');
  let label = 'captured';
  let reads = 0;
  const input = {
    get label() {
      reads += 1;
      return label;
    },
  };
  let queued;
  element.addEventListener('ready', (event) => {
    if (event.detail.after !== 'settled') return;
    queued = element.rename(input);
    label = 'too late';
  });
  window.document.body.append(element);
  assert.equal(queued.status, 'queued');
  assert.deepEqual(await queued.completion, { status: 'committed' });
  assert.equal(reads, 1);
  assert.equal(element.phase, 'captured');
  assert.equal(element.textContent, 'captured');

  const failure = new Error('invalid live argument');
  const invalid = {
    get label() {
      throw failure;
    },
  };
  assert.throws(
    () => element.rename(invalid),
    (error) => error === failure
  );
  element.remove();
  await new Promise((resolve) => queueMicrotask(resolve));
  assert.deepEqual(element.rename(input), { status: 'disposed' });
  assert.equal(reads, 1);
  assert.deepEqual(element.rename(invalid), { status: 'disposed' });
});

test('a terminal emit after publishing an observed Context field uses owner-guarded delivery', async (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-observed-retirement-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  writeFileSync(
    path.join(cwd, 'ctx.ts'),
    `import { createContextKey } from '@proto.ui/core/authoring';
    export const ACTIVE = createContextKey<{ readonly active: boolean }>('active');`
  );
  writeFileSync(
    path.join(cwd, 'observed.proto.ts'),
    `import { definePrototype } from '@proto.ui/core/authoring';
    import { ACTIVE } from './ctx';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'observed-emit', setup(def) {
      const active = def.state.define('active', { initialize: () => false });
      const changed = def.expose.event<boolean>('changed');
      const ready = def.expose.event<string>('ready');
      const boot = def.action('boot', run => run.emit(ready, 'settled'));
      const toggle = def.action('toggle', run => {
        run.set(active, true);
        run.emit(changed, true);
      });
      def.context.provide(ACTIVE, read => ({ active: read.get(active) }));
      def.lifecycle.onCreated(boot);
      def.expose.action('toggle', toggle);
      return view => view.el('button', {}, ['Toggle']);
    } });`
  );
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  const emitted = spawnSync(
    process.execPath,
    [
      cli,
      'compile',
      'observed.proto.ts',
      '--target',
      'web-components',
      '--name',
      'Observed',
      '--out',
      'Observed.ts',
    ],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(emitted.status, 0, emitted.stderr);
  const { outputText } = ts.transpileModule(readFileSync(path.join(cwd, 'Observed.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const actions = require('@proto.ui/compiler/support/actions');
  let retireOnDelivery = false;
  const guardedActions = {
    ...actions,
    sendSignals(lease, ...effects) {
      if (retireOnDelivery) lease.release();
      return actions.sendSignals(lease, ...effects);
    },
  };
  const window = new Window();
  t.after(() => window.happyDOM.close());
  const module = { exports: {} };
  new Function(
    'require',
    'module',
    'exports',
    'HTMLElement',
    'document',
    'CustomEvent',
    outputText
  )(
    (id) => (id === '@proto.ui/compiler/support/actions' ? guardedActions : require(id)),
    module,
    module.exports,
    window.HTMLElement,
    window.document,
    window.CustomEvent
  );
  window.customElements.define('proto-observed-retirement', module.exports.Observed);
  const element = window.document.createElement('proto-observed-retirement');
  let delivered = 0;
  element.addEventListener('changed', () => {
    delivered += 1;
  });
  let ready;
  element.addEventListener('ready', (event) => {
    if (event.detail === 'settled') {
      retireOnDelivery = true;
      ready = element.toggle();
    }
  });
  window.document.body.append(element);
  assert.equal(ready.status, 'queued');
  const result = await ready.completion;
  assert.equal(result.status, 'effect-failed');
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].name, 'DisposedInstanceError');
  assert.equal(delivered, 0);
});
