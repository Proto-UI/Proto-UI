import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { numberBits } from '../src/ir.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';

const require = createRequire(import.meta.url);
const source = { file: 'staged-observers.proto.ts', start: 0, end: 1 };
const binding = (id, type = 'number') => ({ id, name: id, type, source });
const number = (value) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(value) } });
const state = (id) => ({ kind: 'state', id });
const add = (left, right) => ({ kind: 'bin', op: 'add', left, right });
const set = (target, value) => ({ kind: 'set', target, value, source });
const returns = (value) => ({ kind: 'return', value, source });
const behavior = (id, type, phase, body) => ({
  binding: binding(id, type),
  phase,
  params: [],
  dependencies: [],
  body,
});

function program() {
  const fields = ['count', 'other', 'seen', 'observedCount', 'observedOther'];
  const nextCount = () => add({ kind: 'call', fn: 'read_count', args: [] }, number(1));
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
    id: 'staged-observers',
    name: 'StagedObservers',
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    fields: fields.map((id) => ({ kind: 'state', binding: binding(id), init: `init_${id}` })),
    behaviors: [
      ...fields.flatMap((id) => [
        behavior(`init_${id}`, 'number', 'init', [returns(number(0))]),
        behavior(`read_${id}`, 'number', 'pure', [returns(state(id))]),
      ]),
      behavior('observe', 'unit', 'action', [
        set('seen', add(state('seen'), number(1))),
        set('observedCount', state('count')),
        set('observedOther', state('other')),
      ]),
      behavior('bump', 'unit', 'action', [set('count', nextCount()), set('other', number(7))]),
      behavior('abort', 'unit', 'action', [
        set('count', nextCount()),
        set('other', number(99)),
        { kind: 'fail', reason: 'rollback', source },
      ]),
    ],
    actions: [
      { name: 'bump', fn: 'bump' },
      { name: 'abort', fn: 'abort' },
    ],
    projections: fields.map((id) => ({ name: id, fn: `read_${id}` })),
    observers: [{ watched: ['read_count'], fn: 'observe', source }],
    view: { kind: 'element', tag: 'span', children: [], source },
  };
}

function load(sourceText, Vue) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (name === 'vue' ? Vue : require(name)),
    module,
    module.exports
  );
  return module.exports.StagedObservers;
}

test('Vue observers compare live publication when actions also call the watched pure helper', async (t) => {
  const window = new Window({ url: 'http://localhost/' });
  const names = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'CustomEvent',
    'Node',
    'navigator',
  ];
  const descriptors = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  for (const [target, emitter] of [
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    await t.test(target, async (t) => {
      const Vue = require(target === 'vue2' ? 'vue2' : 'vue');
      const Component = load(emitter(program()), Vue);
      const host = window.document.createElement('main');
      window.document.body.append(host);
      t.after(() => host.remove());
      let handle;
      if (target === 'vue3') {
        const ref = Vue.ref();
        const app = Vue.createApp({ render: () => Vue.h(Component, { ref }) });
        app.mount(host);
        handle = ref.value;
        t.after(() => app.unmount());
      } else {
        const previous = { devtools: Vue.config.devtools, productionTip: Vue.config.productionTip };
        Vue.config.devtools = Vue.config.productionTip = false;
        const vm = new Vue({ render: (h) => h(Component, { ref: 'probe' }) }).$mount(host);
        handle = vm.$refs.probe.handle;
        t.after(() => {
          vm.$destroy();
          Object.assign(Vue.config, previous);
        });
      }
      const snapshot = () => [
        handle.count,
        handle.other,
        handle.seen,
        handle.observedCount,
        handle.observedOther,
      ];
      assert.deepEqual(snapshot(), [0, 0, 0, 0, 0]);
      assert.equal(handle.bump().status, 'committed');
      await Vue.nextTick();
      assert.deepEqual(snapshot(), [1, 7, 1, 1, 7], 'one observer sees the entire committed state');
      assert.equal(handle.abort().status, 'failed');
      await Vue.nextTick();
      assert.deepEqual(
        snapshot(),
        [1, 7, 1, 1, 7],
        'a failed segment neither publishes nor notifies'
      );
      assert.equal(handle.bump().status, 'committed');
      await Vue.nextTick();
      assert.deepEqual(
        snapshot(),
        [2, 7, 2, 2, 7],
        'later actions compare against their own live baseline'
      );
    });
  }
});
