import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { lowerReference } from './reference/lower.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'semantic-segments.proto.ts', start: 0, end: 1 };
const binding = (id, type) => ({ id, name: id, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const bool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const state = (id) => ({ kind: 'state', id });
const local = (id) => ({ kind: 'ref', id });
const call = (fn, ...args) => ({ kind: 'call', fn, args });
const stmt = (kind, value = {}) => ({ kind, ...value, source });
const set = (target, value) => stmt('set', { target, value });
const emit = (value) => stmt('emit', { target: 'changed', value });
const invoke = (fn, ...args) => stmt('call', { fn, args, effect: 'invoke' });
const returns = (value) => stmt('return', value ? { value } : {});
const behavior = (id, type, phase, body, params = [], dependencies = []) => ({
  binding: binding(id, type),
  type,
  phase,
  body,
  params,
  dependencies,
});
const padding = () =>
  Array.from({ length: 9 }, (_, i) =>
    stmt('let', {
      binding: binding(`padding_${i}`, 'text'),
      value: text(`unused-${i}`),
    })
  );

/** Expected observations below come from the segment contract, independently of any target. */
function program() {
  return {
    version: 6,
    id: 'segment-probe',
    name: 'SegmentProbe',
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
      { kind: 'state', binding: binding('value', 'text'), init: 'initialValue' },
      { kind: 'state', binding: binding('copied', 'text'), init: 'initialCopied' },
    ],
    signals: [binding('changed', 'text')],
    projections: [
      { name: 'current', fn: 'readValue' },
      { name: 'copied', fn: 'readCopied' },
    ],
    actions: ['reset', 'duplicate', 'abort', 'observeReturn', 'early', 'snapshots', 'begin'].map(
      (name) => ({
        name,
        fn: name,
      })
    ),
    tasks: [{ fn: 'worker', policy: 'latest', source }],
    externs: [
      {
        binding: binding('load', 'text'),
        name: 'fixture.segment-load',
        params: [],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['react', 'vue2', 'vue3', 'web-components'],
      },
    ],
    behaviors: [
      behavior('initialValue', 'text', 'init', [returns(text('initial'))]),
      behavior('initialCopied', 'text', 'init', [returns(text('untouched'))]),
      behavior('readValue', 'text', 'pure', [returns(state('value'))], [], ['value']),
      behavior('readCopied', 'text', 'pure', [returns(state('copied'))], [], ['copied']),
      behavior('reset', 'unit', 'action', [
        set('value', text('initial')),
        set('copied', text('untouched')),
      ]),
      behavior('duplicate', 'unit', 'action', [emit(text('first')), emit(text('second'))]),
      behavior('failingHelper', 'unit', 'action', [
        ...padding(),
        set('value', text('uncommitted')),
        emit(text('discarded')),
        stmt('fail', { reason: 'helper-failed' }),
      ]),
      behavior('abort', 'unit', 'action', [
        invoke('failingHelper'),
        set('copied', text('continued-after-failure')),
        emit(text('continued')),
      ]),
      behavior('readClock', 'number', 'action', [
        returns({ kind: 'capOp', cap: 'clock', op: 'now', args: [], source }),
      ]),
      behavior('observeReturn', 'unit', 'action', [
        set('value', text('uncommitted')),
        invoke('readClock'),
        set('copied', text('continued')),
      ]),
      behavior(
        'earlyHelper',
        'unit',
        'action',
        [
          ...padding(),
          set('value', text('helper')),
          stmt('if', { test: local('stop'), then: [returns()], else: [] }),
          set('value', text('helper-tail')),
        ],
        [binding('stop', 'bool')]
      ),
      behavior('early', 'unit', 'action', [
        invoke('earlyHelper', bool(true)),
        set('copied', call('readValue')),
        emit(call('readValue')),
        set('value', text('final')),
      ]),
      behavior('snapshots', 'unit', 'action', [
        emit(call('readValue')),
        set('value', text('middle')),
        emit(call('readValue')),
        set('value', text('final')),
      ]),
      behavior('begin', 'unit', 'action', [
        stmt('call', { fn: 'worker', args: [], effect: 'start' }),
      ]),
      behavior('worker', 'unit', 'task', [
        emit(text('before-await')),
        set('value', text('stage-one')),
        stmt('await', { extern: 'load', args: [], binding: binding('loaded', 'text') }),
        set('value', text('stage-two')),
        set('copied', call('readValue')),
        emit(local('loaded')),
        returns(),
      ]),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'readValue', source }],
      source,
    },
  };
}

const emitters = {
  reference: null,
  react: emitReact,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
};
const flush = () => new Promise((resolve) => setImmediate(resolve));

function load(sourceText, dependencies = {}, performance = globalThis.performance) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'performance', outputText)(
    (name) => dependencies[name] ?? require(name),
    module,
    module.exports,
    performance
  );
  return module.exports;
}

test('the web targets execute shared helper, failure, publication and task traces', async (t) => {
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
    globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  const oldAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  for (const name of globals)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    if (oldAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', oldAct);
    else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  for (const [target, emitter] of Object.entries(emitters)) {
    await t.test(target, async (t) => {
      const pending = [],
        events = [],
        errors = [];
      let clockReads = 0,
        clockFails = false;
      const { ActionFailure } = require('@proto.ui/compiler/support/actions');
      const clock = {
        now() {
          clockReads++;
          if (clockFails) throw new ActionFailure('clock-failed', source);
          return 123;
        },
      };
      const output = emitter?.(program(), {
        bindings: { 'fixture.segment-load': { module: './task-loader', export: 'load' } },
      });
      const Framework =
        target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
      const { SegmentProbe } = output
        ? load(
            output,
            {
              ...(Framework ? { vue: Framework } : {}),
              './task-loader': { load: () => new Promise((resolve) => pending.push(resolve)) },
            },
            clock
          )
        : {};
      const host = window.document.createElement('main');
      window.document.body.append(host);
      let handle, dispose, update;
      const onChanged = (value) =>
        events.push({ value, current: handle.current, copied: handle.copied });
      if (target === 'reference') {
        const instance = lowerReference(program())({
          listeners: { changed: onChanged },
          clock,
          externs: { load: () => new Promise((resolve) => pending.push(resolve)) },
        });
        handle = instance.handle;
        update = async (fn) => {
          await fn();
          await flush();
        };
        dispose = () => instance.dispose();
      } else if (target === 'react') {
        const React = require('react');
        const { createRoot } = require('react-dom/client');
        const root = createRoot(host, { onUncaughtError: (error) => errors.push(error) });
        const ref = React.createRef();
        await React.act(async () =>
          root.render(React.createElement(SegmentProbe, { ref, onChanged }))
        );
        handle = ref.current;
        update = (fn) =>
          React.act(async () => {
            await fn();
            await flush();
          });
        dispose = () => React.act(() => root.unmount());
      } else if (target === 'vue3') {
        const ref = Framework.ref();
        const app = Framework.createApp({
          render: () => Framework.h(SegmentProbe, { ref, onChanged }),
        });
        app.config.errorHandler = (error) => errors.push(error);
        app.mount(host);
        handle = ref.value;
        update = async (fn) => {
          await fn();
          await Framework.nextTick();
          await flush();
        };
        dispose = () => app.unmount();
      } else if (target === 'vue2') {
        const previousHandler = Framework.config.errorHandler;
        Framework.config.errorHandler = (error) => errors.push(error);
        const vm = new Framework({
          render: (h) => h(SegmentProbe, { ref: 'probe', on: { changed: onChanged } }),
        }).$mount(host);
        handle = vm.$refs.probe.handle;
        update = async (fn) => {
          await fn();
          await Framework.nextTick();
          await flush();
        };
        dispose = () => {
          vm.$destroy();
          Framework.config.errorHandler = previousHandler;
        };
      } else {
        const tag = 'semantic-segment-probe';
        window.customElements.define(tag, SegmentProbe);
        handle = window.document.createElement(tag);
        handle.addEventListener('changed', (event) => onChanged(event.detail));
        host.append(handle);
        update = async (fn) => {
          await fn();
          await flush();
        };
        dispose = async () => {
          handle.remove();
          await flush();
        };
      }
      t.after(async () => {
        await dispose();
        host.remove();
      });
      const run = async (name) => {
        let outcome;
        await update(() => {
          outcome = handle[name]();
        });
        return outcome;
      };
      const observation = () => ({ current: handle.current, copied: handle.copied });
      assert.deepEqual(observation(), { current: 'initial', copied: 'untouched' });

      assert.equal((await run('duplicate')).status, 'committed');
      assert.deepEqual(events.splice(0), [
        { value: 'first', current: 'initial', copied: 'untouched' },
        { value: 'second', current: 'initial', copied: 'untouched' },
      ]);

      assert.equal((await run('abort')).status, 'failed');
      assert.deepEqual(observation(), { current: 'initial', copied: 'untouched' });
      assert.deepEqual(events, []);

      // A discarded helper result still evaluates before the caller continues, and failure rolls back.
      assert.equal((await run('observeReturn')).status, 'committed');
      assert.equal(clockReads, 1);
      assert.deepEqual(observation(), { current: 'uncommitted', copied: 'continued' });
      await run('reset');
      clockFails = true;
      const clockFailure = await run('observeReturn');
      assert.equal(clockFailure.status, 'failed');
      assert.equal(clockFailure.reason, 'clock-failed');
      assert.equal(clockReads, 2);
      assert.deepEqual(observation(), { current: 'initial', copied: 'untouched' });
      assert.deepEqual(events, []);

      assert.equal((await run('early')).status, 'committed');
      assert.deepEqual(observation(), { current: 'final', copied: 'helper' });
      assert.deepEqual(events.splice(0), [{ value: 'helper', current: 'final', copied: 'helper' }]);

      await run('reset');
      assert.equal((await run('snapshots')).status, 'committed');
      assert.deepEqual(events.splice(0), [
        { value: 'initial', current: 'final', copied: 'untouched' },
        { value: 'middle', current: 'final', copied: 'untouched' },
      ]);

      await run('reset');
      assert.equal((await run('begin')).status, 'committed');
      assert.equal(pending.length, 1);
      assert.deepEqual(observation(), { current: 'stage-one', copied: 'untouched' });
      assert.deepEqual(events.splice(0), [
        { value: 'before-await', current: 'stage-one', copied: 'untouched' },
      ]);
      await update(() => pending.shift()('after-await'));
      assert.deepEqual(observation(), { current: 'stage-two', copied: 'stage-two' });
      assert.deepEqual(events.splice(0), [
        { value: 'after-await', current: 'stage-two', copied: 'stage-two' },
      ]);
      assert.deepEqual(errors, []);
    });
  }
});
