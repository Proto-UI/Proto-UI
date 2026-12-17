import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'vue-slot-root-native.proto.ts', start: 0, end: 1 };
const binding = (id, type = 'unit', name = id) => ({ id, name, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const ref = (kind, id) => ({ kind, id });
const concat = (left, right) => ({ kind: 'bin', op: 'concat', left, right });
const ret = (value) =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const set = (target, value) => ({ kind: 'set', target, value, source });
const emit = (target, value) => ({ kind: 'emit', target, value, source });
const fail = (reason) => ({ kind: 'fail', reason, source });
const behavior = (id, type, phase, dependencies, body, params = []) => ({
  binding: binding(id, type),
  phase,
  params,
  dependencies,
  body,
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function slotControllerProgram() {
  return {
    version: 6,
    id: 'vue-slot-controller',
    name: 'SlotController',
    source,
    types: [{ kind: 'presence', value: 'text', source }],
    keys: [
      { binding: binding('slotKey', 'text'), debugName: 'slot-state', exportName: 'SLOT_KEY' },
    ],
    externs: [],
    components: [],
    props: [
      { id: 'selection', name: 'selection', type: 'data:0', source, controlMode: 'dynamic' },
      {
        id: 'prefix',
        name: 'prefix',
        type: 'text',
        default: { kind: 'text', value: 'slot' },
        source,
      },
    ],
    consumes: [],
    provides: [{ key: 'slotKey', fn: 'providedLabel', source }],
    signals: [binding('selectionChange', 'text')],
    controlled: [{ prop: 'selection', local: 'accepted', signal: 'selectionChange', source }],
    fields: [{ kind: 'state', binding: binding('accepted', 'text'), init: 'init_accepted' }],
    capabilities: [],
    observers: [],
    projections: [{ name: 'current', fn: 'label' }],
    actions: [
      { name: 'choose', fn: 'choose' },
      { name: 'discard', fn: 'discard' },
    ],
    tasks: [],
    created: [],
    behaviors: [
      behavior('init_accepted', 'text', 'init', [], [ret(text('initial'))]),
      behavior('label', 'text', 'pure', ['accepted'], [ret(ref('state', 'accepted'))]),
      behavior(
        'providedLabel',
        'text',
        'pure',
        ['prefix', 'accepted'],
        [ret(concat(concat(ref('prop', 'prefix'), text(':')), ref('state', 'accepted')))]
      ),
      behavior(
        'choose',
        'text',
        'action',
        ['accepted'],
        [
          set('accepted', ref('ref', 'candidate')),
          emit('selectionChange', ref('ref', 'candidate')),
          ret(ref('ref', 'candidate')),
        ],
        [binding('candidate', 'text')]
      ),
      behavior(
        'discard',
        'unit',
        'action',
        [],
        [set('accepted', text('bad')), emit('selectionChange', text('bad')), fail('refused')]
      ),
    ],
    view: { kind: 'slot', source },
  };
}

function slotEpochProgram() {
  return {
    version: 6,
    id: 'vue-slot-epoch',
    name: 'SlotEpochOwner',
    source,
    types: [],
    keys: [],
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
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [binding('ended', 'text')],
    fields: [{ kind: 'state', binding: binding('status', 'text'), init: 'init_status' }],
    capabilities: [],
    observers: [],
    projections: [{ name: 'status', fn: 'read_status' }],
    actions: [{ name: 'startLoad', fn: 'begin' }],
    tasks: [{ fn: 'load', policy: 'latest', lifetime: 'view', source }],
    created: ['begin'],
    unmounted: ['cleanup'],
    behaviors: [
      behavior('init_status', 'text', 'init', [], [ret(text('idle'))]),
      behavior('read_status', 'text', 'pure', ['status'], [ret(ref('state', 'status'))]),
      behavior(
        'begin',
        'unit',
        'action',
        [],
        [{ kind: 'call', fn: 'load', effect: 'start', args: [], source }, ret()]
      ),
      behavior(
        'cleanup',
        'unit',
        'action',
        ['status'],
        [emit('ended', ref('state', 'status')), ret()]
      ),
      behavior(
        'load',
        'unit',
        'task',
        ['status'],
        [
          {
            kind: 'await',
            binding: binding('loaded', 'text'),
            extern: 'waitView',
            args: [],
            source,
          },
          set('status', ref('ref', 'loaded')),
          ret(),
        ]
      ),
    ],
    view: { kind: 'slot', source },
  };
}

function connectedSlotProgram() {
  return {
    version: 6,
    id: 'vue-slot-connected',
    name: 'ConnectedSlot',
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [binding('pressed', 'text')],
    fields: [],
    capabilities: [],
    observers: [],
    projections: [],
    actions: [],
    tasks: [],
    created: [],
    connections: [{ event: 'pointer.down', fn: 'onDown', source }],
    behaviors: [behavior('onDown', 'unit', 'action', [], [emit('pressed', text('down')), ret()])],
    view: { kind: 'slot', source },
  };
}

function load(sourceText, Vue, modules = {}) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (name === 'vue' ? Vue : Object.hasOwn(modules, name) ? modules[name] : require(name)),
    module,
    module.exports
  );
  return module.exports;
}

function mountEpochVue3(Vue, window, Component, events, errors) {
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const shown = Vue.ref(true);
  const slotTag = Vue.shallowRef('i');
  const slotText = Vue.shallowRef('A');
  const ref = Vue.ref();
  const app = Vue.createApp({
    setup: () => () => {
      void slotTag.value;
      return Vue.h('div', [
        Vue.h(Vue.KeepAlive, null, {
          default: () =>
            shown.value
              ? Vue.h(
                  Component,
                  { ref, onEnded: (value) => events.push(value) },
                  {
                    default: () => [Vue.h(slotTag.value, { key: slotTag.value }, slotText.value)],
                  }
                )
              : null,
        }),
      ]);
    },
  });
  app.config.errorHandler = (error) => errors.push(error);
  app.mount(host);
  const handle = ref.value;
  let disposed = false;
  return {
    host,
    handle,
    show: (value) => {
      shown.value = value;
    },
    setSlot: (tag, value) => {
      slotTag.value = tag;
      slotText.value = value;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      app.unmount();
      host.remove();
    },
  };
}

function mountEpochVue2(Vue, window, Component, events) {
  const host = window.document.createElement('main');
  const mountPoint = window.document.createElement('div');
  host.append(mountPoint);
  window.document.body.append(host);
  const vm = new Vue({
    data: () => ({ shown: true, slotTag: 'i', slotText: 'A' }),
    render(h) {
      void this.slotTag;
      const child = this.shown
        ? h(
            Component,
            { key: 'probe', ref: 'probe', on: { ended: (value) => events.push(value) } },
            [h(this.slotTag, { key: this.slotTag }, this.slotText)]
          )
        : null;
      return h('div', [h('keep-alive', [child])]);
    },
  }).$mount(mountPoint);
  const handle = vm.$refs.probe.handle;
  let disposed = false;
  return {
    host,
    handle,
    show: (value) => {
      vm.shown = value;
    },
    setSlot: (tag, value) => {
      vm.slotTag = tag;
      vm.slotText = value;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      vm.$destroy();
      host.remove();
    },
  };
}

test('Vue 3 and Vue 2 lower owned slot-root components natively without legacy fallback', async (t) => {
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
      for (const method of ['line', 'raw', 'capture', 'toString']) {
        t.mock.method(CodeWriter.prototype, method, () => {
          throw new Error(`Legacy Vue text emitter reached for native slot-root (${target})`);
        });
      }

      const controllerIr = slotControllerProgram();
      const epochIr = slotEpochProgram();
      const connectedIr = connectedSlotProgram();

      // Default admission leaves non-Vue targets unchanged; slotRoot opt-in admits
      // rootless slot owners while keeping DOM-connected slot roots fail-closed.
      assert.equal(supportsLocalModule(analyzeComponent(controllerIr, target)), false, target);
      assert.equal(
        supportsLocalModule(analyzeComponent(controllerIr, target), false, true),
        true,
        target
      );
      assert.equal(supportsLocalModule(analyzeComponent(epochIr, target)), false, target);
      assert.equal(
        supportsLocalModule(analyzeComponent(epochIr, target), false, true),
        true,
        target
      );
      assert.equal(
        supportsLocalModule(analyzeComponent(connectedIr, target), false, true),
        false,
        `${target} keeps DOM-connected slot roots out of rootless lowering`
      );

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
        if (target === 'vue2' && previous) Object.assign(Vue.config, previous);
      });

      await t.test(
        'controlled model, Context provider, handle, and appearance validation',
        async (t) => {
          const generated = emitter(controllerIr);
          assert.doesNotMatch(generated, /^  [^ ]/m, `${target} uses native AST indentation`);
          assert.match(generated, /readCallback/, `${target} validates appearance on slot root`);
          typecheckNativeModule(generated, target);

          const trustedGenerated = emitter(controllerIr, { trustedHostTypes: true });
          assert.doesNotMatch(
            trustedGenerated,
            /readCallback/,
            `${target} omits unused readCallback when trustedHostTypes is enabled`
          );
          typecheckNativeModule(trustedGenerated, target);

          const { SlotController, SLOT_KEY } = load(generated, Vue);
          const host = window.document.createElement('main');
          window.document.body.append(host);
          t.after(() => host.remove());

          const signals = [];
          const updates = [];
          let handle;
          let setSelection;
          let setPrefix;
          let dispose;

          if (target === 'vue3') {
            const Consumer = Vue.defineComponent({
              setup() {
                const slotState = Vue.inject(SLOT_KEY);
                return () => Vue.h('span', { 'data-slot': 'consumer' }, slotState());
              },
            });
            const state = Vue.reactive({ selection: 'A', prefix: 'slot' });
            const ref = Vue.ref();
            const app = Vue.createApp({
              render: () =>
                Vue.h(
                  SlotController,
                  {
                    ref,
                    selection: state.selection,
                    prefix: state.prefix,
                    onSelectionChange: (value) => signals.push(value),
                    'onUpdate:selection': (value) => updates.push(value),
                  },
                  {
                    default: () => [Vue.h(Consumer), Vue.h('em', { 'data-slot': 'tail' }, 'tail')],
                  }
                ),
            });
            app.config.errorHandler = (error) => errors.push(error);
            app.mount(host);
            handle = ref.value;
            setSelection = (value) => {
              state.selection = value;
            };
            setPrefix = (value) => {
              state.prefix = value;
            };
            dispose = () => app.unmount();
          } else {
            const Consumer = Vue.extend({
              inject: { slotState: { from: SLOT_KEY } },
              render(h) {
                return h('span', { attrs: { 'data-slot': 'consumer' } }, [this.slotState()]);
              },
            });
            const mountPoint = window.document.createElement('div');
            host.append(mountPoint);
            const vm = new Vue({
              data: () => ({ selection: 'A', prefix: 'slot' }),
              render(h) {
                return h(
                  SlotController,
                  {
                    ref: 'ctrl',
                    props: { prefix: this.prefix },
                    model: {
                      value: this.selection,
                      callback: (value) => updates.push(value),
                      expression: 'selection',
                    },
                    on: { 'selection-change': (value) => signals.push(value) },
                  },
                  [h(Consumer), h('em', { attrs: { 'data-slot': 'tail' } }, 'tail')]
                );
              },
            }).$mount(mountPoint);
            handle = vm.$refs.ctrl.handle;
            setSelection = (value) => {
              vm.selection = value;
            };
            setPrefix = (value) => {
              vm.prefix = value;
            };
            dispose = () => vm.$destroy();
          }
          let unmounted = false;
          const unmount = () => {
            if (unmounted) return;
            unmounted = true;
            dispose();
          };
          t.after(unmount);

          assert.equal(handle.current, 'A', target);
          assert.equal(host.querySelector('[data-slot="consumer"]')?.textContent, 'slot:A', target);
          assert.equal(host.querySelector('[data-slot="tail"]')?.textContent, 'tail', target);

          setSelection('B');
          setPrefix('live');
          await Vue.nextTick();
          assert.equal(handle.current, 'B', target);
          assert.equal(host.querySelector('[data-slot="consumer"]')?.textContent, 'live:B', target);

          setSelection(undefined);
          await Vue.nextTick();
          assert.equal(handle.current, 'B', `${target} retains local state on dynamic withdrawal`);
          assert.equal(host.querySelector('[data-slot="consumer"]')?.textContent, 'live:B', target);

          assert.deepEqual(handle.choose('C'), { status: 'committed', value: 'C' }, target);
          await Vue.nextTick();
          assert.equal(handle.current, 'C', target);
          assert.equal(host.querySelector('[data-slot="consumer"]')?.textContent, 'live:C', target);
          assert.deepEqual(signals, ['C'], target);
          assert.deepEqual(updates, ['C'], target);

          const failed = handle.discard();
          assert.equal(failed.status, 'failed', target);
          assert.equal(failed.reason, 'refused', target);
          await Vue.nextTick();
          assert.equal(handle.current, 'C', target);
          assert.equal(host.querySelector('[data-slot="consumer"]')?.textContent, 'live:C', target);
          assert.deepEqual(signals, ['C'], target);
          assert.deepEqual(updates, ['C'], target);

          unmount();
          await Vue.nextTick();
          assert.equal(handle.choose('D').status, 'disposed', target);
          assert.throws(() => handle.current, { name: 'DisposedInstanceError', code: 'disposed' });
          assert.deepEqual(errors, [], target);

          // Invalid appearance prop still rejects at the host boundary on slot-root projections.
          const badErrors = [];
          const badHost = window.document.createElement('main');
          window.document.body.append(badHost);
          t.after(() => badHost.remove());
          if (target === 'vue3') {
            const badApp = Vue.createApp({
              render: () => Vue.h(SlotController, { selection: 'A', appearance: 123 }),
            });
            badApp.config.errorHandler = (error) => badErrors.push(error);
            try {
              badApp.mount(badHost);
            } catch (error) {
              badErrors.push(error);
            }
            t.after(() => badApp.unmount());
          } else {
            const badPoint = window.document.createElement('div');
            badHost.append(badPoint);
            const prevHandler = Vue.config.errorHandler;
            Vue.config.errorHandler = (error) => badErrors.push(error);
            let badVm;
            try {
              badVm = new Vue({
                render: (h) => h(SlotController, { props: { selection: 'A', appearance: 123 } }),
              }).$mount(badPoint);
            } catch (error) {
              badErrors.push(error);
            } finally {
              Vue.config.errorHandler = prevHandler;
            }
            if (badVm) t.after(() => badVm.$destroy());
          }
          assert.equal(badErrors.length, 1, target);
          assert.equal(badErrors[0].code, 'invalid-host-value', target);
          assert.equal(badErrors[0].origin, 'SlotController.appearance', target);
        }
      );

      await t.test(
        'rootless view epoch binds cleanup and view tasks across KeepAlive',
        async (t) => {
          const waits = [];
          const waitView = (signal) =>
            new Promise((resolve) => {
              waits.push({ signal, resolve });
            });
          const generated = emitter(epochIr, {
            bindings: { 'fixture.wait-view': { module: './wait-view', export: 'waitView' } },
          });
          assert.doesNotMatch(generated, /^  [^ ]/m, `${target} uses native AST indentation`);
          if (target === 'vue3')
            assert.doesNotMatch(
              generated,
              /shallowRef<HTMLElement \| null>\(null\)/,
              'Vue 3 slot root binds a stable rootless epoch token instead of an unbound ref'
            );
          else
            assert.doesNotMatch(
              generated,
              /\$viewEpoch\(\$vm\.\$el\)/,
              'Vue 2 slot root binds a stable rootless epoch token instead of borrowed $el'
            );
          typecheckNativeModule(generated, target, {
            'wait-view': 'export function waitView(signal: AbortSignal): Promise<string>;',
          });

          const Component = load(generated, Vue, { './wait-view': { waitView } }).SlotEpochOwner;
          const events = [];
          const mounted =
            target === 'vue3'
              ? mountEpochVue3(Vue, window, Component, events, errors)
              : mountEpochVue2(Vue, window, Component, events);
          t.after(() => mounted.dispose());

          await Vue.nextTick();
          for (let i = 0; i < 10 && waits.length < 1; i++) await settle();
          assert.equal(waits.length, 1, target);
          assert.equal(waits[0].signal.aborted, false, target);
          assert.deepEqual(events, [], target);

          // Replacing slotted child content and tag never ends the component's view epoch.
          mounted.setSlot('b', 'B');
          await Vue.nextTick();
          assert.equal(mounted.host.querySelector('b')?.textContent, 'B', target);
          assert.equal(waits[0].signal.aborted, false, target);
          assert.deepEqual(events, [], target);

          // KeepAlive deactivation aborts view-owned tasks and runs cleanup once.
          mounted.show(false);
          await Vue.nextTick();
          assert.equal(waits[0].signal.aborted, true, target);
          assert.deepEqual(waits[0].signal.reason, { status: 'owner-ended' }, target);
          assert.deepEqual(events, ['idle'], target);

          // View-owned tasks started while deactivated do not invoke the host extern.
          assert.equal(mounted.handle.startLoad().status, 'committed', target);
          await settle();
          assert.equal(waits.length, 1, target);

          // Reactivation opens a fresh view epoch without replaying prior cleanup.
          mounted.show(true);
          await Vue.nextTick();
          assert.deepEqual(events, ['idle'], target);
          assert.equal(mounted.handle.startLoad().status, 'committed', target);
          for (let i = 0; i < 10 && waits.length < 2; i++) await settle();
          assert.equal(waits.length, 2, target);
          assert.equal(waits[1].signal.aborted, false, target);

          waits[1].resolve('ready');
          for (let i = 0; i < 10 && mounted.handle.status !== 'ready'; i++) await settle();
          await Vue.nextTick();
          assert.equal(mounted.handle.status, 'ready', target);

          // Terminal unmount runs cleanup while owner state is still readable, then disposes.
          mounted.dispose();
          await Vue.nextTick();
          assert.deepEqual(events, ['idle', 'ready'], target);
          assert.equal(mounted.handle.startLoad().status, 'disposed', target);
          assert.deepEqual(errors, [], target);

          // Empty slot still owns a full mounted/unmounted view epoch on both Vue 3 and Vue 2.
          const emptyEvents = [];
          const beforeEmpty = waits.length;
          const emptyHost = window.document.createElement('main');
          window.document.body.append(emptyHost);
          let emptyDisposed = false;
          let unmountEmpty;
          if (target === 'vue3') {
            const emptyApp = Vue.createApp({
              render: () => Vue.h(Component, { onEnded: (value) => emptyEvents.push(value) }),
            });
            emptyApp.config.errorHandler = (error) => errors.push(error);
            emptyApp.mount(emptyHost);
            unmountEmpty = () => emptyApp.unmount();
          } else {
            const emptyPoint = window.document.createElement('div');
            emptyHost.append(emptyPoint);
            const emptyVm = new Vue({
              render: (h) => h(Component, { on: { ended: (value) => emptyEvents.push(value) } }),
            }).$mount(emptyPoint);
            unmountEmpty = () => emptyVm.$destroy();
          }
          const disposeEmpty = () => {
            if (emptyDisposed) return;
            emptyDisposed = true;
            unmountEmpty();
          };
          t.after(() => {
            disposeEmpty();
            emptyHost.remove();
          });
          await Vue.nextTick();
          for (let i = 0; i < 10 && waits.length < beforeEmpty + 1; i++) await settle();
          assert.equal(waits.length, beforeEmpty + 1, target);
          assert.equal(waits[beforeEmpty].signal.aborted, false, target);
          assert.deepEqual(emptyEvents, [], target);
          disposeEmpty();
          await Vue.nextTick();
          assert.equal(waits[beforeEmpty].signal.aborted, true, target);
          assert.deepEqual(emptyEvents, ['idle'], target);
          assert.deepEqual(errors, [], target);
        }
      );
    });
  }
});
