import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { analyzeComponent } from '../src/middle.ts';
import { webComponentsBlocker } from '../src/hosts/web-components.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'wc-unmount-teardown.proto.ts', start: 0, end: 1 };
const bind = (id, type = 'text') => ({ id, name: id, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const state = (id) => ({ kind: 'state', id });
const returns = (value) => ({ kind: 'return', value, source });
const behavior = (id, type, phase, body) => ({
  binding: bind(id, type),
  phase,
  params: [],
  dependencies: [],
  body,
});
const settle = () => new Promise((resolve) => setImmediate(resolve));

function failingCleanupOwner() {
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: 'failing-cleanup-owner',
    name: 'FailingCleanupOwner',
    source,
    types: [],
    keys: [],
    externs: [
      {
        binding: bind('waitPending'),
        name: 'fixture.pending',
        params: [],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['web-components'],
      },
    ],
    components: [],
    consumes: [],
    provides: [],
    signals: [],
    capabilities: [],
    created: [],
    unmounted: ['cleanup'],
    fields: [{ kind: 'state', binding: bind('status'), init: 'init_status' }],
    projections: [{ name: 'status', fn: 'read_status' }],
    actions: [
      { name: 'begin', fn: 'begin' },
      { name: 'ping', fn: 'ping' },
    ],
    props: [],
    tasks: [{ fn: 'load', policy: 'latest', source }],
    behaviors: [
      behavior('init_status', 'text', 'init', [returns(text('idle'))]),
      behavior('read_status', 'text', 'pure', [returns(state('status'))]),
      behavior('begin', 'unit', 'action', [
        { kind: 'call', fn: 'load', effect: 'start', args: [], source },
        { kind: 'return', source },
      ]),
      behavior('ping', 'unit', 'action', [
        { kind: 'set', target: 'status', value: text('pinged'), source },
        { kind: 'return', source },
      ]),
      behavior('cleanup', 'unit', 'action', [{ kind: 'fail', reason: 'cleanup-failed', source }]),
      behavior('load', 'unit', 'task', [
        { kind: 'await', extern: 'waitPending', args: [], source },
        { kind: 'set', target: 'status', value: text('completed'), source },
        { kind: 'return', source },
      ]),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      source,
      children: [{ kind: 'text', value: 'read_status', source }],
    },
  };
}

test('failed Web Components view cleanup still removes the view, owner, and pending task', async (t) => {
  const ir = failingCleanupOwner();
  assert.equal(webComponentsBlocker(analyzeComponent(ir, 'web-components')), undefined);
  const generated = emitWebComponents(ir, {
    bindings: { 'fixture.pending': { module: './externs', export: 'waitPending' } },
  });
  typecheckNativeModule(generated, 'web-components', {
    externs: 'export function waitPending(signal: AbortSignal): Promise<string>;',
  });
  const { outputText } = ts.transpileModule(generated, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  });
  const window = new Window();
  t.after(() => window.happyDOM.close());
  const errors = [];
  const pending = [];
  const queue = (fn) =>
    globalThis.queueMicrotask(() => {
      try {
        fn();
      } catch (error) {
        errors.push(error);
      }
    });
  const dependencies = {
    './externs': {
      waitPending: (signal) =>
        new Promise((resolve) => {
          pending.push({ signal, resolve });
        }),
    },
  };
  const module = { exports: {} };
  new Function(
    'require',
    'module',
    'exports',
    'HTMLElement',
    'document',
    'CustomEvent',
    'AbortController',
    'queueMicrotask',
    outputText
  )(
    (name) => dependencies[name] ?? require(name),
    module,
    module.exports,
    window.HTMLElement,
    window.document,
    window.CustomEvent,
    window.AbortController,
    queue
  );
  window.customElements.define('proto-failing-cleanup', module.exports.FailingCleanupOwner);
  const element = window.document.createElement('proto-failing-cleanup');
  window.document.body.append(element);
  const root = element.firstElementChild;
  assert.ok(root);
  assert.equal(element.status, 'idle');
  assert.equal(element.begin().status, 'committed');
  assert.equal(pending.length, 1);
  assert.equal(pending[0].signal.aborted, false);

  element.remove();
  await settle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].name, 'ActionFailure');
  assert.equal(errors[0].reason, 'cleanup-failed');
  assert.equal(element.childNodes.length, 0);
  assert.throws(() => element.status, { code: 'disposed' });
  assert.equal(element.ping().status, 'disposed');
  assert.equal(element.begin().status, 'disposed');
  assert.equal(pending.length, 1);
  assert.equal(pending[0].signal.aborted, true);
  assert.deepEqual(pending[0].signal.reason, { status: 'owner-ended' });
  pending[0].resolve('late');
  await settle();
  assert.throws(() => element.status, { code: 'disposed' });
  assert.equal(errors.length, 1);

  window.document.body.append(element);
  await settle();
  assert.notEqual(element.firstElementChild, root);
  assert.equal(element.status, 'idle');
  element.remove();
  await settle();
});
