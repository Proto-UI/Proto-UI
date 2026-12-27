import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'root-view-lifecycle.proto.ts', start: 0, end: 1 };
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const binding = (id, type = 'unit') => ({ id, name: id, type, source });
const behavior = (id, type, phase, body) => ({
  binding: binding(id, type),
  phase,
  params: [],
  dependencies: [],
  body,
});

function rootProbe(view) {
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
    id: 'root-view-probe',
    name: 'RootViewProbe',
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [binding('ended', 'text')],
    fields: [],
    capabilities: [],
    observers: [],
    actions: [],
    projections: [],
    tasks: [],
    created: [],
    unmounted: ['cleanup'],
    behaviors: [
      behavior('cleanup', 'unit', 'action', [
        { kind: 'emit', target: 'ended', value: text('cleaned'), source },
        { kind: 'return', source },
      ]),
    ],
    view,
  };
}

function rootTaskProbe() {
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
    id: 'root-view-task-probe',
    name: 'RootViewTaskProbe',
    source,
    types: [],
    keys: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [binding('ended', 'text')],
    capabilities: [],
    fields: [{ kind: 'state', binding: binding('status', 'text'), init: 'init_status' }],
    observers: [],
    projections: [{ name: 'status', fn: 'read_status' }],
    actions: [],
    tasks: [{ fn: 'load', policy: 'latest', lifetime: 'view', source }],
    externs: [
      {
        binding: binding('waitView', 'text'),
        name: 'fixture.wait-view',
        params: [],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['vue2', 'vue3'],
      },
    ],
    created: ['begin'],
    unmounted: ['cleanup'],
    behaviors: [
      behavior('init_status', 'text', 'init', [{ kind: 'return', value: text('idle'), source }]),
      behavior('read_status', 'text', 'pure', [
        { kind: 'return', value: { kind: 'state', id: 'status' }, source },
      ]),
      behavior('begin', 'unit', 'action', [
        { kind: 'call', fn: 'load', effect: 'start', args: [], source },
        { kind: 'return', source },
      ]),
      behavior('cleanup', 'unit', 'action', [
        { kind: 'emit', target: 'ended', value: text('cleaned'), source },
        { kind: 'return', source },
      ]),
      behavior('load', 'unit', 'task', [
        { kind: 'await', extern: 'waitView', args: [], source },
        { kind: 'set', target: 'status', value: text('done'), source },
        { kind: 'return', source },
      ]),
    ],
    view: { kind: 'slot', source },
  };
}

const load = (text, Vue, modules) => loadGenerated(text, { ...modules, vue: Vue });

function mountVue3(Vue, window, Component, rootKind, events) {
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const shown = Vue.ref(true);
  const slotTag = Vue.shallowRef('i');
  const slotText = Vue.shallowRef('A');
  const listeners = { onEnded: (value) => events.push(value) };
  const child = () =>
    rootKind === 'slot'
      ? Vue.h(Component, listeners, {
          default: () => [Vue.h(slotTag.value, { key: slotTag.value }, slotText.value)],
        })
      : Vue.h(Component, listeners);
  const app = Vue.createApp({
    setup: () => () => {
      void slotTag.value;
      return Vue.h('div', [
        Vue.h(Vue.KeepAlive, null, {
          default: () => (shown.value ? child() : null),
        }),
      ]);
    },
  });
  app.mount(host);
  let disposed = false;
  return {
    host,
    show: (value) => {
      shown.value = value;
    },
    setText: (value) => {
      slotText.value = value;
    },
    setTag: (value) => {
      slotTag.value = value;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      app.unmount();
      host.remove();
    },
  };
}

function mountVue2(Vue, window, Component, rootKind, events) {
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const vm = new Vue({
    data: () => ({ shown: true, slotTag: 'i', slotText: 'A' }),
    render(h) {
      void this.slotTag;
      const child = this.shown
        ? h(
            Component,
            { key: 'probe', on: { ended: (value) => events.push(value) } },
            rootKind === 'slot'
              ? [h(this.slotTag, { key: this.slotTag }, this.slotText)]
              : undefined
          )
        : null;
      return h('div', [h('keep-alive', [child])]);
    },
  }).$mount(host);
  let disposed = false;
  return {
    host,
    show: (value) => {
      vm.shown = value;
    },
    setText: (value) => {
      vm.slotText = value;
    },
    setTag: (value) => {
      vm.slotTag = value;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      vm.$destroy();
      host.remove();
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('Vue root slot and SVG views bind view epochs independently of slot elements', async (t) => {
  const window = new Window({ url: 'http://localhost/' });
  const names = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'CustomEvent',
    'Node',
    'Text',
    'Comment',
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
      const errors = [];
      const previous =
        target === 'vue2'
          ? {
              errorHandler: Vue.config.errorHandler,
              devtools: Vue.config.devtools,
              productionTip: Vue.config.productionTip,
            }
          : undefined;
      if (target === 'vue2') {
        Vue.config.errorHandler = (error) => errors.push(error);
        Vue.config.devtools = Vue.config.productionTip = false;
      }
      t.after(() => {
        if (target === 'vue2' && previous) {
          Vue.config.errorHandler = previous.errorHandler;
          Vue.config.devtools = previous.devtools;
          Vue.config.productionTip = previous.productionTip;
        }
      });
      const mount = (Component, rootKind, events) =>
        target === 'vue3'
          ? mountVue3(Vue, window, Component, rootKind, events)
          : mountVue2(Vue, window, Component, rootKind, events);

      for (const rootKind of ['slot', 'svg']) {
        await t.test(`${rootKind} cleanup follows the component view epoch`, async (t) => {
          const events = [];
          const view =
            rootKind === 'slot'
              ? { kind: 'slot', source }
              : { kind: 'svg', tag: 'svg', attributes: [], children: [], source };
          const generated = emitter(rootProbe(view));
          typecheckNativeModule(generated, target);
          const Component = load(generated, Vue).RootViewProbe;
          const mounted = mount(Component, rootKind, events);
          t.after(() => mounted.dispose());
          await Vue.nextTick();
          assert.deepEqual(events, []);

          // Re-rendering slot content while the view stays active is not a view end.
          mounted.setText('B');
          await Vue.nextTick();
          assert.deepEqual(events, []);
          if (rootKind === 'slot' && target === 'vue3') {
            mounted.setTag('b');
            await Vue.nextTick();
            assert.deepEqual(events, []);
          }

          // KeepAlive deactivation ends the physical view epoch once.
          mounted.show(false);
          await Vue.nextTick();
          assert.deepEqual(events, ['cleaned']);

          // Reactivation starts a fresh epoch without replaying cleanup.
          mounted.show(true);
          await Vue.nextTick();
          assert.deepEqual(events, ['cleaned']);
          mounted.setText('C');
          await Vue.nextTick();
          assert.deepEqual(events, ['cleaned']);

          // Terminal unmount ends the reactivated epoch without duplicating prior cleanup.
          mounted.dispose();
          await Vue.nextTick();
          assert.deepEqual(events, ['cleaned', 'cleaned']);
        });
      }

      await t.test('an empty slot still owns a view epoch', async (t) => {
        const events = [];
        const generated = emitter(rootProbe({ kind: 'slot', source }));
        typecheckNativeModule(generated, target);
        const Component = load(generated, Vue).RootViewProbe;
        const host = window.document.createElement('main');
        window.document.body.append(host);
        let disposed = false;
        let unmount;
        if (target === 'vue3') {
          const app = Vue.createApp({
            render: () => Vue.h(Component, { onEnded: (value) => events.push(value) }),
          });
          app.mount(host);
          unmount = () => app.unmount();
        } else {
          const vm = new Vue({
            render: (h) => h(Component, { on: { ended: (value) => events.push(value) } }),
          }).$mount(host);
          unmount = () => vm.$destroy();
        }
        const dispose = () => {
          if (disposed) return;
          disposed = true;
          unmount();
        };
        t.after(() => {
          dispose();
          host.remove();
        });
        await Vue.nextTick();
        assert.deepEqual(events, []);
        dispose();
        await Vue.nextTick();
        assert.deepEqual(events, ['cleaned']);
      });

      await t.test('slot view tasks bind and cancel with the view epoch', async (t) => {
        const waits = [];
        const waitView = (signal) =>
          new Promise((resolve) => {
            waits.push({ signal, resolve });
          });
        const events = [];
        const generated = emitter(rootTaskProbe(), {
          bindings: { 'fixture.wait-view': { module: './wait-view', export: 'waitView' } },
        });
        typecheckNativeModule(generated, target, {
          'wait-view': 'export function waitView(signal: AbortSignal): Promise<string>;',
        });
        const Component = load(generated, Vue, { './wait-view': { waitView } }).RootViewTaskProbe;
        const mounted = mount(Component, 'slot', events);
        t.after(() => mounted.dispose());
        await Vue.nextTick();
        for (let i = 0; i < 10 && !waits.length; i++) await settle();
        assert.equal(waits.length, 1);
        const { signal } = waits[0];
        assert.equal(signal.aborted, false);
        assert.deepEqual(events, []);

        mounted.show(false);
        await Vue.nextTick();
        assert.equal(signal.aborted, true);
        assert.deepEqual(signal.reason, { status: 'owner-ended' });
        assert.deepEqual(events, ['cleaned']);

        mounted.show(true);
        await Vue.nextTick();
        assert.deepEqual(events, ['cleaned']);
        mounted.dispose();
        await Vue.nextTick();
        assert.deepEqual(events, ['cleaned', 'cleaned']);
      });

      assert.deepEqual(errors, []);
    });
  }
});
