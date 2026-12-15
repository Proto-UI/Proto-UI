import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { numberBits } from '../src/ir.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const require = createRequire(import.meta.url);
const source = { file: 'task-fields.proto.ts', start: 0, end: 1 };
const binding = (id, type = 'number') => ({ id, name: id, type, source });
const number = (value) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(value) } });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const state = (id) => ({ kind: 'state', id });
const returns = (value) => ({ kind: 'return', value, source });
const behavior = (id, type, phase, body) => ({
  binding: binding(id, type),
  phase,
  params: [],
  dependencies: [],
  body,
});

function program(capturedName) {
  const stateNames = { a: '$publication', b: '$deliver', c: '$owner', d: '$in' };
  const fields = Object.keys(stateNames);
  return {
    version: 6,
    id: 'task-fields',
    name: 'TaskFields',
    source,
    types: [],
    components: [],
    props: [{ ...binding('tick'), default: number(4).value }],
    keys: ['a', 'b'].map((id) => ({
      binding: binding(`key_${id}`),
      debugName: id,
      exportName: `Read${id.toUpperCase()}`,
    })),
    consumes: ['a', 'b'].map((id) => ({ key: `key_${id}`, binding: binding(`context_${id}`) })),
    provides: [],
    capabilities: [],
    created: [],
    fields: fields.map((id) => ({
      kind: 'state',
      binding: { ...binding(id), name: stateNames[id] },
      init: `init_${id}`,
    })),
    signals: [binding('observed', 'text'), binding('finished', 'text')],
    projections: fields.map((id) => ({ name: id, fn: `read_${id}` })),
    actions: [{ name: 'begin', fn: 'begin' }],
    observers: ['a', 'b'].map((id) => ({ watched: [`watch_${id}`], fn: `notify_${id}`, source })),
    tasks: [{ fn: 'worker', policy: 'latest', source }],
    externs: [
      {
        binding: { ...binding('pause', 'text'), name: 'TaskFieldsProjection' },
        name: 'fixture.pause',
        params: [],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['react', 'vue2', 'vue3', 'web-components'],
      },
    ],
    behaviors: [
      ...fields.flatMap((id) => [
        behavior(`init_${id}`, 'number', 'init', [returns(number(0))]),
        behavior(`read_${id}`, 'number', 'pure', [returns(state(id))]),
      ]),
      ...['a', 'b'].flatMap((id) => [
        behavior(`watch_${id}`, 'number', 'pure', [
          returns({
            kind: 'bin',
            op: 'add',
            left: state(id),
            right: { kind: 'context', id: `context_${id}` },
          }),
        ]),
        behavior(`notify_${id}`, 'unit', 'action', [
          { kind: 'emit', target: 'observed', value: text(id), source },
        ]),
      ]),
      behavior('begin', 'unit', 'action', [
        { kind: 'call', fn: 'worker', args: [], effect: 'start', source },
      ]),
      behavior('worker', 'unit', 'task', [
        {
          kind: 'let',
          binding: { ...binding('completion', 'text'), name: capturedName },
          value: text('done'),
          source,
        },
        { kind: 'await', extern: 'pause', args: [], source },
        { kind: 'set', target: 'a', value: number(7), source },
        { kind: 'set', target: 'c', value: number(3), source },
        { kind: 'await', extern: 'pause', args: [], source },
        { kind: 'set', target: 'b', value: number(9), source },
        { kind: 'set', target: 'd', value: { kind: 'prop', id: 'tick' }, source },
        { kind: 'emit', target: 'finished', value: { kind: 'ref', id: 'completion' }, source },
        { kind: 'return', source },
      ]),
    ],
    view: { kind: 'element', tag: 'span', children: [], source },
  };
}

function load(code, dependencies) {
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => dependencies[name] ?? require(name),
    module,
    module.exports
  );
  return module.exports;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('task publication reads and notifies only observers of fields committed in that segment', async (t) => {
  const window = new Window({ url: 'http://localhost/' });
  const names = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'Event',
    'EventTarget',
    'CustomEvent',
    'Node',
    'navigator',
    'IS_REACT_ACT_ENVIRONMENT',
  ];
  const previous = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : name === 'IS_REACT_ACT_ENVIRONMENT' ? true : window[name],
    });
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  for (const [target, emit] of [
    ['react', emitReact],
    ['vue2', emitVue2],
    ['vue3', emitVue3],
    ['web-components', emitWebComponents],
  ]) {
    await t.test(target, async (t) => {
      const reads = [],
        events = [],
        pending = [],
        errors = [];
      const reader = (id) => () => {
        reads.push(id);
        return 0;
      };
      const Vue =
        target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
      // An ignored resume must not hide an authored value that survives both awaits.
      const captured = target === 'react' ? '_' : target === 'web-components' ? '$_' : '_r';
      const code = emit(program(captured), {
        bindings: { 'fixture.pause': { module: './pause', export: 'pause' } },
      });
      if (target === 'web-components') {
        typecheckNativeModule(
          [
            code,
            `import type { TaskFieldsProjection } from './native-web-components-0.generated.ts';
          declare const result: TaskFieldsProjection;
          const value: number = result.a;`,
          ],
          target,
          {
            pause: 'export function pause(signal: AbortSignal): Promise<string>;',
          }
        );
      }
      const { TaskFields, ReadA, ReadB } = load(code, {
        ...(Vue ? { vue: Vue } : {}),
        './pause': { pause: () => new Promise((resolve) => pending.push(resolve)) },
      });
      const host = window.document.createElement('main');
      window.document.body.append(host);
      let handle, update, dispose;
      const observed = (id) => events.push({ id, a: handle.a, b: handle.b });
      const completions = [];
      const finished = (value) =>
        completions.push({ value, fields: [handle.a, handle.b, handle.c, handle.d] });
      if (target === 'react') {
        const React = require('react');
        const { createRoot } = require('react-dom/client');
        const root = createRoot(host, { onUncaughtError: (error) => errors.push(error) });
        const a = ReadA.createProvider(0),
          b = ReadB.createProvider(0),
          ref = React.createRef();
        a.getSnapshot = reader('a');
        b.getSnapshot = reader('b');
        await React.act(async () =>
          root.render(
            React.createElement(
              ReadA.Provider,
              { value: a },
              React.createElement(
                ReadB.Provider,
                { value: b },
                React.createElement(TaskFields, { ref, onObserved: observed, onFinished: finished })
              )
            )
          )
        );
        handle = ref.current;
        update = (fn) =>
          React.act(async () => {
            fn();
            await flush();
          });
        dispose = () => React.act(() => root.unmount());
      } else if (target === 'vue3') {
        const ref = Vue.ref();
        const app = Vue.createApp({
          render: () => Vue.h(TaskFields, { ref, onObserved: observed, onFinished: finished }),
        });
        app.provide(ReadA, reader('a'));
        app.provide(ReadB, reader('b'));
        app.config.errorHandler = (error) => errors.push(error);
        app.mount(host);
        handle = ref.value;
        update = async (fn) => {
          fn();
          await Vue.nextTick();
          await flush();
        };
        dispose = () => app.unmount();
      } else if (target === 'vue2') {
        const config = {
          errorHandler: Vue.config.errorHandler,
          productionTip: Vue.config.productionTip,
          devtools: Vue.config.devtools,
        };
        Vue.config.errorHandler = (error) => errors.push(error);
        Vue.config.productionTip = Vue.config.devtools = false;
        const vm = new Vue({
          provide: { [ReadA]: reader('a'), [ReadB]: reader('b') },
          render: (h) => h(TaskFields, { ref: 'probe', on: { observed, finished } }),
        }).$mount(host);
        handle = vm.$refs.probe.handle;
        update = async (fn) => {
          fn();
          await Vue.nextTick();
          await flush();
        };
        dispose = () => {
          vm.$destroy();
          Object.assign(Vue.config, config);
        };
      } else {
        const { ElementProvider } = require('@proto.ui/compiler/support/elements');
        new ElementProvider(host, ReadA, reader('a'));
        new ElementProvider(host, ReadB, reader('b'));
        window.customElements.define('task-fields-probe', TaskFields);
        handle = window.document.createElement('task-fields-probe');
        handle.addEventListener('observed', (event) => observed(event.detail));
        handle.addEventListener('finished', (event) => finished(event.detail));
        host.append(handle);
        update = async (fn) => {
          fn();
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
      await flush();
      reads.length = 0;
      events.length = 0;

      await update(() => assert.equal(handle.begin().status, 'committed'));
      assert.equal(pending.length, 1);
      assert.deepEqual(
        reads.splice(0),
        [],
        'an empty segment must not sample future field observers'
      );
      assert.deepEqual(events.splice(0), []);
      assert.deepEqual(completions, []);

      await update(() => pending.shift()('first'));
      assert.equal(pending.length, 1);
      assert.deepEqual(reads.splice(0), ['a', 'a']);
      assert.deepEqual(events.splice(0), [{ id: 'a', a: 7, b: 0 }]);
      assert.deepEqual([handle.a, handle.b, handle.c, handle.d], [7, 0, 3, 0]);
      assert.deepEqual(completions, []);

      await update(() => pending.shift()('second'));
      assert.equal(pending.length, 0);
      assert.deepEqual(reads.splice(0), ['b', 'b']);
      assert.deepEqual(events.splice(0), [{ id: 'b', a: 7, b: 9 }]);
      assert.deepEqual([handle.a, handle.b, handle.c, handle.d], [7, 9, 3, 4]);
      assert.deepEqual(completions, [{ value: 'done', fields: [7, 9, 3, 4] }]);
      assert.deepEqual(errors, []);
    });
  }
});
