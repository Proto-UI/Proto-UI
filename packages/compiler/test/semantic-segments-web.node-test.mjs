import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { passiveSelection } from './fixtures/backend-programs.ts';
import { ReferenceFailure } from './reference/execute.mjs';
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
function program(depth = 20) {
  const routes = Array.from({ length: depth }, (_, i) => {
    const next = i ? `route${i - 1}` : 'earlyHelper';
    return behavior(
      `route${i}`,
      'unit',
      'action',
      [
        stmt('if', {
          test: local(`flag${i}`),
          then: [invoke(next, bool(false))],
          else: [invoke(next, bool(true))],
        }),
      ],
      [binding(`flag${i}`, 'bool')]
    );
  });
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
    actions: [
      'reset',
      'duplicate',
      'abort',
      'observeReturn',
      'early',
      'snapshots',
      'begin',
      'conditional',
      'beginJoin',
      'choose',
    ].map((name) => ({
      name,
      fn: name,
    })),
    tasks: [
      { fn: 'worker', policy: 'latest', source },
      { fn: 'workerJoin', policy: 'latest', source },
    ],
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
      ...routes,
      behavior(
        'choose',
        'unit',
        'action',
        [invoke(`route${depth - 1}`, local('flag')), set('copied', state('value'))],
        [binding('flag', 'bool')]
      ),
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
      behavior(
        'conditional',
        'unit',
        'action',
        [
          emit(state('value')),
          invoke('earlyHelper', local('stop')),
          emit(state('value')),
          stmt('if', {
            test: local('bad'),
            then: [stmt('fail', { reason: 'late-failure' })],
            else: [],
          }),
          set('value', text('final')),
        ],
        [binding('stop', 'bool'), binding('bad', 'bool')]
      ),
      behavior(
        'beginJoin',
        'unit',
        'action',
        [
          stmt('call', {
            fn: 'workerJoin',
            effect: 'start',
            args: [local('suspend'), local('bad')],
          }),
        ],
        [binding('suspend', 'bool'), binding('bad', 'bool')]
      ),
      behavior(
        'workerJoin',
        'unit',
        'task',
        [
          set('value', text('before')),
          emit(state('value')),
          stmt('if', {
            test: local('suspend'),
            then: [
              stmt('await', { extern: 'load', args: [], binding: binding('joinedValue', 'text') }),
              set('value', local('joinedValue')),
            ],
            else: [set('value', text('sync'))],
          }),
          emit(state('value')),
          stmt('if', {
            test: local('bad'),
            then: [stmt('fail', { reason: 'late-failure' })],
            else: [],
          }),
          set('copied', state('value')),
          set('value', text('joined-final')),
        ],
        [binding('suspend', 'bool'), binding('bad', 'bool')]
      ),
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
        stmt('await', { extern: 'load', args: [], binding: binding('second', 'text') }),
        set('value', local('second')),
        set('copied', local('loaded')),
        emit(local('second')),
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

test('converging action calls keep one emitted body per branch depth', (t) => {
  const options = {
    bindings: { 'fixture.segment-load': { module: './task-loader', export: 'load' } },
  };
  for (const [target, emitter] of Object.entries(emitters)) {
    if (!emitter) continue;
    // Warm up each printer. Use size deltas for the growth check, independent of host load.
    emitter(program(4), options);
    const sizes = [4, 12, 20].map((depth) => {
      const ir = program(depth);
      let output;
      const times = Array.from({ length: 3 }, () => {
        const start = performance.now();
        output = emitter(ir, options);
        return performance.now() - start;
      });
      const median = times.sort((a, b) => a - b)[1];
      const bytes = Buffer.byteLength(output);
      t.diagnostic(`${target}: ${depth} levels, ${bytes} bytes, median emit ${median.toFixed(2)} ms`);
      return bytes;
    });
    assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2], `${target}: ${sizes}`);
    assert.ok(sizes[2] - sizes[1] <= 1.25 * (sizes[1] - sizes[0]), `${target}: ${sizes}`);
  }
});

async function checkPassiveSelection(t, target, emitter, window) {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const { PassiveSelection } = load(emitter(passiveSelection()), Vue ? { vue: Vue } : {});
  const host = window.document.createElement('main');
  window.document.body.append(host);
  t.after(() => host.remove());
  let update;
  if (target === 'react') {
    const React = require('react');
    const root = require('react-dom/client').createRoot(host);
    t.after(() => React.act(() => root.unmount()));
    update = (selection) =>
      React.act(async () => {
        root.render(React.createElement(PassiveSelection, { selection }));
      });
    await update(undefined);
  } else if (target === 'vue3') {
    const selection = Vue.ref();
    const app = Vue.createApp({
      render: () => Vue.h(PassiveSelection, { selection: selection.value }),
    });
    app.mount(host);
    t.after(() => app.unmount());
    update = (value) => {
      selection.value = value;
      return Vue.nextTick();
    };
  } else if (target === 'vue2') {
    const vm = new Vue({
      data: () => ({ selection: undefined }),
      render(h) {
        return h(PassiveSelection, { props: { selection: this.selection } });
      },
    }).$mount();
    host.append(vm.$el);
    t.after(() => vm.$destroy());
    update = (value) => {
      vm.selection = value;
      return Vue.nextTick();
    };
  } else {
    window.customElements.define('passive-selection', PassiveSelection);
    const element = window.document.createElement('passive-selection');
    host.append(element);
    update = (value) => {
      element.selection = value;
      return flush();
    };
  }
  const read = () => host.querySelector('span').textContent;
  const trace = [read()];
  for (const value of ['accepted', undefined, '', undefined, 'again']) {
    await update(value);
    trace.push(read());
  }
  assert.deepEqual(trace, ['initial', 'accepted', 'accepted', '', '', 'again']);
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
    if (emitter)
      await t.test(`${target} accepts and retains input without an authored writer`, (t) =>
        checkPassiveSelection(t, target, emitter, window)
      );
    const checkSegments = async (t, omitClock = false) => {
      const pending = [],
        events = [],
        errors = [],
        taskOutcomes = [];
      let clockReads = 0,
        clockFails = false;
      const ClockFailure = emitter
        ? require('@proto.ui/compiler/support/actions').ActionFailure
        : ReferenceFailure;
      const clock = {
        now() {
          clockReads++;
          if (clockFails) throw new ClockFailure('clock-failed', source);
          return 123;
        },
      };
      const ir = program();
      if (emitter && target !== 'web-components') {
        for (const method of ['line', 'raw', 'capture', 'toString'])
          t.mock.method(CodeWriter.prototype, method, () => {
            throw new Error('Legacy emitter reached for a checked Web transaction');
          });
      }
      const generated = emitter?.(ir, {
        bindings: { 'fixture.segment-load': { module: './task-loader', export: 'load' } },
      });
      const output = omitClock ? generated.replace(/performance\.now\(\)/, '0') : generated;
      if (omitClock) assert.notEqual(output, generated);
      const Framework =
        target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
      const { SegmentProbe } = output
        ? load(
            output,
            {
              ...(Framework ? { vue: Framework } : {}),
              './task-loader': { load: () => new Promise((resolve) => pending.push(resolve)) },
              // Observe the native scheduler's completion without throwing a deliberately failed
              // task into Node's global microtask queue. Scheduling/publication remain unchanged.
              '@proto.ui/compiler/support/react': {
                ...require('@proto.ui/compiler/support/react'),
                observeNativeTask: (invocation) => {
                  void invocation.completion.then((outcome) => taskOutcomes.push(outcome));
                },
              },
              '@proto.ui/compiler/support/owned-tasks': {
                ...require('@proto.ui/compiler/support/owned-tasks'),
                observeNativeTask: (invocation) => {
                  void invocation.completion.then((outcome) => taskOutcomes.push(outcome));
                },
              },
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
        const instance = lowerReference(ir)({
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
      const run = async (name, ...args) => {
        let outcome;
        await update(() => {
          outcome = handle[name](...args);
        });
        return outcome;
      };
      const observation = () => ({ current: handle.current, copied: handle.copied });
      assert.deepEqual(observation(), { current: 'initial', copied: 'untouched' });

      if (omitClock) {
        clockFails = true;
        assert.equal((await run('observeReturn')).status, 'committed');
        assert.equal(clockReads, 0);
        assert.deepEqual(observation(), { current: 'uncommitted', copied: 'continued' });
        assert.deepEqual(errors, []);
        return;
      }
      // Twenty inversions preserve the argument. The early return exits only the leaf.
      for (const [flag, value] of [
        [true, 'helper'],
        [false, 'helper-tail'],
      ]) {
        assert.equal((await run('choose', flag)).status, 'committed');
        assert.deepEqual(observation(), { current: value, copied: value });
      }
      await run('reset');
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
      assert.equal(pending.length, 1);
      assert.deepEqual(taskOutcomes, []);
      await update(() => pending.shift()('second-result'));
      assert.equal(pending.length, 0);
      assert.deepEqual(observation(), { current: 'second-result', copied: 'after-await' });
      assert.deepEqual(events.splice(0), [
        { value: 'second-result', current: 'second-result', copied: 'after-await' },
      ]);
      for (const stop of [true, false]) {
        await run('reset');
        assert.equal((await run('conditional', stop, false)).status, 'committed');
        assert.deepEqual(events.splice(0), [
          { value: 'initial', current: 'final', copied: 'untouched' },
          { value: stop ? 'helper' : 'helper-tail', current: 'final', copied: 'untouched' },
        ]);
        await run('reset');
        assert.equal((await run('conditional', stop, true)).status, 'failed');
        assert.deepEqual(observation(), { current: 'initial', copied: 'untouched' });
        assert.deepEqual(events, []);
      }
      for (const bad of [false, true]) {
        await run('reset');
        await run('beginJoin', false, bad);
        assert.equal(pending.length, 0);
        assert.deepEqual(
          observation(),
          bad
            ? { current: 'initial', copied: 'untouched' }
            : { current: 'joined-final', copied: 'sync' }
        );
        assert.deepEqual(
          events.splice(0),
          bad
            ? []
            : [
                { value: 'before', current: 'joined-final', copied: 'sync' },
                { value: 'sync', current: 'joined-final', copied: 'sync' },
              ]
        );
        await run('reset');
        await run('beginJoin', true, bad);
        assert.equal(pending.length, 1);
        assert.deepEqual(observation(), { current: 'before', copied: 'untouched' });
        assert.deepEqual(events.splice(0), [
          { value: 'before', current: 'before', copied: 'untouched' },
        ]);
        await update(() => pending.shift()('resumed'));
        assert.deepEqual(
          observation(),
          bad
            ? { current: 'before', copied: 'untouched' }
            : { current: 'joined-final', copied: 'resumed' }
        );
        assert.deepEqual(
          events.splice(0),
          bad ? [] : [{ value: 'resumed', current: 'joined-final', copied: 'resumed' }]
        );
      }
      if (target !== 'reference')
        assert.deepEqual(
          taskOutcomes.map((o) => o.status),
          ['completed', 'completed', 'completed', 'failed', 'failed']
        );
      assert.deepEqual(errors, []);
    };
    await t.test(target, (t) => checkSegments(t));
    if (emitter && target !== 'web-components')
      await t.test(`${target} loses rollback when the generated clock read is omitted`, (t) =>
        checkSegments(t, true)
      );
  }
});
