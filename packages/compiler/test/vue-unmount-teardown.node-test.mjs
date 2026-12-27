import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'vue-unmount-teardown.proto.ts', start: 0, end: 1 };
const binding = (id, type = 'text') => ({ id, name: id, type, source });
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
const flush = () => new Promise((resolve) => setImmediate(resolve));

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
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [],
    capabilities: [],
    created: [],
    unmounted: ['cleanup'],
    fields: [{ kind: 'state', binding: binding('status'), init: 'init_status' }],
    projections: [{ name: 'status', fn: 'read_status' }],
    actions: [
      { name: 'begin', fn: 'begin' },
      { name: 'ping', fn: 'ping' },
    ],
    tasks: [{ fn: 'load', policy: 'latest', source }],
    externs: [
      {
        binding: binding('waitPending'),
        name: 'fixture.pending',
        params: [],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['vue2', 'vue3'],
      },
    ],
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
      children: [{ kind: 'text', value: 'read_status', source }],
      source,
    },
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
  return module.exports.FailingCleanupOwner;
}

function mountVue(window, target, Vue, Component, { keepAlive = false } = {}) {
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const errors = [];
  if (target === 'vue3') {
    const visible = Vue.ref(true);
    const ref = Vue.ref();
    const app = Vue.createApp({
      render: () =>
        keepAlive
          ? Vue.h(Vue.KeepAlive, null, {
              default: () => (visible.value ? Vue.h(Component, { ref }) : null),
            })
          : Vue.h(Component, { ref }),
    });
    app.config.errorHandler = (error) => errors.push(error);
    app.mount(host);
    return {
      handle: ref.value,
      errors,
      async hide() {
        visible.value = false;
        await Vue.nextTick();
      },
      dispose() {
        try {
          app.unmount();
        } finally {
          host.remove();
        }
      },
    };
  }
  const config = {
    errorHandler: Vue.config.errorHandler,
    productionTip: Vue.config.productionTip,
    devtools: Vue.config.devtools,
  };
  Vue.config.errorHandler = (error) => errors.push(error);
  Vue.config.productionTip = Vue.config.devtools = false;
  const vm = new Vue({
    data: () => ({ visible: true }),
    render(h) {
      return keepAlive
        ? h('div', [h('keep-alive', [this.visible ? h(Component, { ref: 'probe' }) : null])])
        : h(Component, { ref: 'probe' });
    },
  }).$mount();
  host.append(vm.$el);
  return {
    handle: vm.$refs.probe.handle,
    errors,
    async hide() {
      vm.visible = false;
      await Vue.nextTick();
    },
    dispose() {
      try {
        vm.$destroy();
      } finally {
        host.remove();
        Object.assign(Vue.config, config);
      }
    },
  };
}

test('native Vue unmount releases owner and tasks when cleanup fails', async (t) => {
  const window = new Window({ url: 'http://localhost/' });
  const names = ['window', 'document', 'HTMLElement', 'Element', 'SVGElement', 'Node'];
  const descriptors = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  }
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  const ir = failingCleanupOwner();
  const bindings = { 'fixture.pending': { module: './externs', export: 'waitPending' } };

  for (const [target, emit] of [
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    await t.test(target, async () => {
      assert.equal(localModuleBlocker(analyzeComponent(ir, target)), undefined);
      const generated = emit(ir, { bindings });
      typecheckNativeModule(generated, target, {
        externs: 'export function waitPending(signal: AbortSignal): Promise<string>;',
      });

      const Vue = require(target === 'vue2' ? 'vue2' : 'vue');
      const run = async (code, options) => {
        const pending = [];
        const Component = load(code, {
          vue: Vue,
          './externs': {
            waitPending: (signal) =>
              new Promise((resolve) => {
                pending.push({ signal, resolve });
              }),
          },
        });
        const mounted = mountVue(window, target, Vue, Component, options);
        await Vue.nextTick();
        return { ...mounted, pending };
      };

      // Terminal unmount: failing cleanup still reports its error, releases $owner, and ends tasks.
      const terminal = await run(generated);
      assert.equal(terminal.handle.status, 'idle');
      assert.equal(terminal.handle.begin().status, 'committed');
      assert.equal(terminal.pending.length, 1);
      assert.equal(terminal.pending[0].signal.aborted, false);
      terminal.dispose();
      assert.equal(terminal.errors.length, 1);
      assert.equal(terminal.errors[0].name, 'ActionFailure');
      assert.equal(terminal.errors[0].reason, 'cleanup-failed');
      assert.throws(() => terminal.handle.status, { code: 'disposed' });
      assert.equal(terminal.handle.ping().status, 'disposed');
      assert.equal(terminal.handle.begin().status, 'disposed');
      assert.equal(terminal.pending[0].signal.aborted, true);
      assert.deepEqual(terminal.pending[0].signal.reason, { status: 'owner-ended' });
      terminal.pending[0].resolve('late');
      await flush();
      assert.throws(() => terminal.handle.status, { code: 'disposed' });
      assert.equal(terminal.errors.length, 1);

      // KeepAlive deactivation runs cleanup while keeping the logical owner and task alive;
      // subsequent terminal unmount retires both without re-running cleanup.
      const kept = await run(generated, { keepAlive: true });
      assert.equal(kept.handle.begin().status, 'committed');
      assert.equal(kept.pending.length, 1);
      await kept.hide();
      assert.equal(kept.errors.length, 1);
      assert.equal(kept.errors[0].reason, 'cleanup-failed');
      assert.equal(kept.handle.status, 'idle');
      assert.equal(kept.pending[0].signal.aborted, false);
      assert.equal(kept.handle.ping().status, 'committed');
      assert.equal(kept.handle.status, 'pinged');
      kept.dispose();
      assert.equal(kept.errors.length, 1);
      assert.throws(() => kept.handle.status, { code: 'disposed' });
      assert.equal(kept.handle.ping().status, 'disposed');
      assert.equal(kept.pending[0].signal.aborted, true);
      assert.deepEqual(kept.pending[0].signal.reason, { status: 'owner-ended' });
      kept.pending[0].resolve('late');
      await flush();
      assert.throws(() => kept.handle.status, { code: 'disposed' });
      assert.equal(kept.errors.length, 1);

      // Negative control: stripping only try/finally leaks owner and task on unmount.
      const unguarded = generated.replace(
        /try \{\n(\s+\$viewEpoch\(null\);)\n\s+\}\n\s+finally \{\n([\s\S]*?)\n\s+\}/,
        '$1\n$2'
      );
      assert.notEqual(unguarded, generated, `${target}: expected try/finally teardown guard`);
      const leaked = await run(unguarded);
      assert.equal(leaked.handle.begin().status, 'committed');
      leaked.dispose();
      assert.equal(leaked.errors.length, 1);
      assert.equal(leaked.errors[0].reason, 'cleanup-failed');
      assert.equal(leaked.handle.status, 'idle');
      assert.equal(leaked.pending[0].signal.aborted, false);
      assert.equal(leaked.handle.ping().status, 'committed');
      assert.equal(leaked.handle.status, 'pinged');
      leaked.pending[0].resolve('late');
      await flush();
      assert.equal(leaked.handle.status, 'completed');
    });
  }
});
