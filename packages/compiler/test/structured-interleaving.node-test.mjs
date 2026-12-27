import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { lowerReference } from './reference/lower.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'structured-interleaving.proto.ts', start: 0, end: 1 };
const bind = (id, type) => ({ id, name: id, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const state = (id) => ({ kind: 'state', id });
const local = (id) => ({ kind: 'ref', id });
const stmt = (kind, fields = {}) => ({ kind, ...fields, source });
const set = (target, value) => stmt('set', { target, value });
const emit = (value) => stmt('emit', { target: 'changed', value });
const invoke = (fn, ...args) => stmt('call', { fn, args, effect: 'invoke' });
const cat = (left, right) => ({ kind: 'bin', op: 'concat', left, right });
const ret = (value) => stmt('return', value ? { value } : {});
const branch = (test, then, other = []) => stmt('if', { test, then, else: other });
const wait = (id, label) =>
  stmt('await', { extern: 'load', args: [text(label)], binding: bind(id, 'text') });
const behavior = (id, type, phase, body, params = [], dependencies = []) => ({
  binding: bind(id, type),
  type,
  phase,
  body,
  params,
  dependencies,
});
const params = ['outer', 'inner', 'last', 'stop', 'bad'].map((id) => bind(id, 'bool'));
const ir = {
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
  id: 'interleaving-probe',
  name: 'InterleavingProbe',
  source,
  types: [],
  keys: [],
  components: [],
  props: [],
  consumes: [],
  provides: [],
  capabilities: [],
  created: [],
  fields: [
    { kind: 'state', binding: bind('value', 'text'), init: 'initial' },
    { kind: 'state', binding: bind('copied', 'text'), init: 'initialCopy' },
  ],
  signals: [bind('changed', 'text')],
  projections: [
    { name: 'current', fn: 'readValue' },
    { name: 'copy', fn: 'readCopy' },
  ],
  actions: [
    { name: 'begin', fn: 'begin' },
    { name: 'updateValue', fn: 'updateValue' },
  ],
  tasks: [{ fn: 'worker', policy: 'latest', source }],
  externs: [
    {
      binding: bind('load', 'text'),
      name: 'fixture.interleaving-load',
      params: [bind('label', 'text')],
      effect: 'after-state-commit',
      lifetime: 'task',
      async: true,
      targets: ['react', 'vue2', 'vue3', 'web-components'],
    },
  ],
  behaviors: [
    behavior('initial', 'text', 'init', [ret(text('initial'))]),
    behavior('initialCopy', 'text', 'init', [ret(text('copy'))]),
    behavior('readValue', 'text', 'pure', [ret(state('value'))], [], ['value']),
    behavior('readCopy', 'text', 'pure', [ret(state('copied'))], [], ['copied']),
    behavior(
      'leaf',
      'unit',
      'action',
      [
        emit(local('leafArg')),
        branch(local('leafStop'), [ret()]),
        set('value', cat(local('leafArg'), text(':leaf-tail'))),
        emit(state('value')),
      ],
      [bind('leafArg', 'text'), bind('leafStop', 'bool')]
    ),
    behavior(
      'helper',
      'unit',
      'action',
      [
        emit(state('value')),
        invoke('leaf', state('value'), local('helperStop')),
        branch(local('helperStop'), [emit(text('helper-exit')), ret()]),
        set('copied', state('value')),
        emit(state('copied')),
      ],
      [bind('helperStop', 'bool')]
    ),
    behavior(
      'begin',
      'unit',
      'action',
      [
        stmt('call', {
          fn: 'worker',
          args: params.map((p) => local('begin_' + p.id)),
          effect: 'start',
        }),
      ],
      params.map((p) => bind('begin_' + p.id, 'bool'))
    ),
    behavior(
      'updateValue',
      'unit',
      'action',
      [set('value', local('next'))],
      [bind('next', 'text')]
    ),
    behavior(
      'worker',
      'unit',
      'task',
      [
        stmt('let', { binding: bind('before', 'text'), value: state('value') }),
        emit(local('before')),
        set('value', text('prepared')),
        branch(
          local('outer'),
          [
            branch(
              local('inner'),
              [wait('first', 'first'), set('value', local('first')), emit(state('value'))],
              [set('value', text('outer-only')), emit(state('value'))]
            ),
            invoke('helper', local('stop')),
            emit(cat(local('before'), state('value'))),
            wait('second', 'second'),
            set('value', local('second')),
          ],
          [invoke('helper', local('stop')), emit(state('value'))]
        ),
        emit(state('value')),
        branch(
          local('last'),
          [wait('third', 'third'), set('value', local('third')), invoke('helper', local('stop'))],
          [set('copied', state('value'))]
        ),
        emit(cat(local('before'), state('value'))),
        branch(local('bad'), [stmt('fail', { reason: 'late failure' })]),
        set('copied', state('value')),
        set('value', text('final')),
        emit(state('copied')),
      ],
      params
    ),
  ],
  view: {
    kind: 'element',
    tag: 'span',
    children: [{ kind: 'text', value: 'readValue', source }],
    source,
  },
};

// The reference evaluates semantic HIR directly. The compiled component must agree at every
// suspension, including when a separate public action changes committed state before resume.
// All five branch flags are independent, and each run is repeated with that interleaving.
test('conditional task joins preserve independent reference traces under public-action interleaving', async (t) => {
  const window = new Window({ url: 'http://localhost/' });
  const globals = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'CustomEvent',
    'Node',
    'navigator',
  ];
  const previous = new Map(
    globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  for (const name of globals)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  let pending, events, handle;
  const taskOutcomes = [];
  const code = emitWebComponents(ir, {
    bindings: { 'fixture.interleaving-load': { module: './interleaving-loader', export: 'load' } },
  });
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) =>
      name === './interleaving-loader'
        ? { load: (label) => new Promise((resolve) => pending.push({ label, resolve })) }
        : name === '@proto.ui/compiler/support/owned-tasks'
          ? {
              ...require(name),
              observeNativeTask: (inv) => {
                void inv.completion.then((outcome) => taskOutcomes.push(outcome.status));
              },
            }
          : require(name),
    module,
    module.exports
  );
  window.customElements.define('interleaving-probe', module.exports.InterleavingProbe);
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  async function run(reference, args, interleave) {
    pending = [];
    events = [];
    taskOutcomes.length = 0;
    let dispose;
    if (reference) {
      const instance = lowerReference(ir)({
        listeners: { changed: (v) => events.push([v, handle.current, handle.copy]) },
        externs: { load: (label) => new Promise((resolve) => pending.push({ label, resolve })) },
      });
      handle = instance.handle;
      dispose = instance.dispose;
    } else {
      handle = window.document.createElement('interleaving-probe');
      handle.addEventListener('changed', (e) =>
        events.push([e.detail, handle.current, handle.copy])
      );
      window.document.body.append(handle);
      dispose = () => handle.remove();
    }
    const snapshots = [];
    try {
      handle.begin(...args);
      await flush();
      for (let i = 0; ; i++) {
        snapshots.push({
          state: [handle.current, handle.copy],
          events: events.splice(0),
          pending: pending.map((p) => p.label),
        });
        if (!pending.length) break;
        if (i > 7) throw Error('unexpected await count');
        if (interleave) handle.updateValue('interleaved-' + i);
        pending.shift().resolve('answer-' + i);
        await flush();
      }
      if (!reference) assert.deepEqual(taskOutcomes, [args[4] ? 'failed' : 'completed']);
      return snapshots;
    } finally {
      dispose();
      await flush();
    }
  }
  let cases = 0;
  for (let flags = 0; flags < 32; flags++)
    for (const interleave of [false, true]) {
      const args = params.map((_, i) => Boolean(flags & (1 << i)));
      const expected = await run(true, args, interleave),
        actual = await run(false, args, interleave);
      assert.deepEqual(actual, expected, JSON.stringify({ args, interleave }));
      cases++;
    }
  assert.equal(cases, 64);
  t.diagnostic(
    '64 execution traces: nested helper exits, conditional awaits, common tails, deferred slots, late failure, and public actions between suspensions.'
  );
});
