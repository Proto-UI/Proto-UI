import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { localCounter } from './fixtures/backend-programs.ts';

const fixture = (name) => new URL(`./fixtures/${name}/`, import.meta.url);
const produced = (directory, file, name, selection) => {
  const result = authoredSource(new URL(file, fixture(directory)), name, selection);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
};
const controlledNumber = () =>
  produced(
    'authoring-flutter-boundaries',
    'boundaries.proto.ts.txt',
    'ControlledNumber',
    'ControlledNumber'
  );

// A plain input watched without any controlled local.
function watchedInput() {
  const ir = localCounter();
  const { source } = ir;
  ir.props.push({ id: 'flag', name: 'flag', type: 'number', source });
  ir.props.at(-1).default = { kind: 'number', bits: '0000000000000000' };
  ir.behaviors.push({
    binding: { id: 'watch', name: 'watch', type: 'number', source },
    phase: 'pure',
    params: [],
    dependencies: ['flag'],
    body: [{ kind: 'return', value: { kind: 'prop', id: 'flag' }, source }],
  });
  ir.observers = [{ watched: ['watch'], fn: 'increment', source }];
  return ir;
}

test('input observers and undeclared task externs compile without the old React and Vue emitters', async (t) => {
  const legacy = ['react', 'vue'].map((name) => new URL(`../src/emit/${name}.ts`, import.meta.url));
  const shims = legacy.map(
    ({ href }, index) =>
      'data:text/javascript,' +
      encodeURIComponent(`
        ${index ? '' : `export { supportsEarlierReact } from ${JSON.stringify(href)};`}
        export let calls = 0;
        export function ${index ? 'emitVueModule' : 'emitReactModule'}() {
          calls++;
          throw new Error('unexpected legacy emission');
        }
      `)
  );
  const wired = new Set();
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      const index = legacy.findIndex(({ href }) => href === result.url);
      if (index < 0 || shims.includes(context.parentURL)) return result;
      wired.add(context.parentURL);
      return { url: shims[index], shortCircuit: true };
    },
  });
  t.after(() => hooks.deregister());
  const traps = await Promise.all(legacy.map(({ href }) => import(href)));
  const calls = () => traps.map((trap) => trap.calls);
  const { emitReact } = await import('@proto.ui/compiler/targets/react');
  const { emitVue2 } = await import('@proto.ui/compiler/targets/vue2');
  const { emitVue3 } = await import('@proto.ui/compiler/targets/vue3');
  const emitters = [emitReact, emitVue3, emitVue2];
  for (const name of ['react', 'vue'])
    assert.ok(wired.has(new URL(`../src/targets/${name}.ts`, import.meta.url).href), name);
  const ownership = () =>
    produced('authoring-ownership', 'owner.proto.ts.txt', 'OwnershipButton', 'default');
  const fixed = ownership();
  fixed.props[0].controlMode = 'fixed-instance';
  delete fixed.controlled[0].local;
  for (const component of [ownership(), fixed, controlledNumber(), watchedInput()])
    for (const emit of emitters) assert.ok(emit(component).includes('observeCallback'));
  // An undeclared target is rejected by the shared binding boundary itself.
  const policies = produced(
    'authoring-vue-task-policies',
    'owner.proto.ts.txt',
    'PropTaskPolicies',
    'default'
  );
  const pair = produced('authoring-pair', 'owner.proto.ts.txt', 'PairReader', 'default');
  assert.throws(() => emitReact(policies), { code: 'extern-unbound', message: /target react/ });
  for (const emit of [emitVue3, emitVue2])
    assert.throws(() => emit(pair), { code: 'extern-unbound', message: /target vue[23]/ });
  assert.deepEqual(calls(), [0, 0]);
  // Control: a program outside this cohort still reaches both traps.
  const toggle = produced('authoring-traits', 'controls.proto.ts.txt', 'Toggle', 'Toggle');
  for (const emit of emitters) assert.throws(() => emit(toggle), /unexpected legacy emission/);
  assert.deepEqual(calls(), [1, 2]);
});

async function traceInputs({ target, name }) {
  const { createRoot, createElement, flushSync, Vue, createApp, nextTick } = window.consumer;
  const Component = window.consumer[name];
  if (name === 'vue') return null;
  const host = document.body.appendChild(document.createElement('div'));
  const events = [];
  const listeners = {
    onRequest: (value) => events.push(['request', value]),
    onObserved: (value) => events.push(['observed', value]),
  };
  let handle, set, dispose;
  if (target === 'react') {
    const root = createRoot(host);
    const ref = { current: null };
    set = (props) =>
      flushSync(() => root.render(createElement(Component, { ...props, ...listeners, ref })));
    set({});
    handle = ref.current;
    dispose = () => root.unmount();
  } else if (target === 'vue2') {
    const on = { request: listeners.onRequest, observed: listeners.onObserved };
    const vm = new Vue({
      data: () => ({ inputs: {} }),
      render(h) {
        return h(Component, { ref: 'owner', props: this.inputs, on });
      },
    }).$mount(host.appendChild(document.createElement('div')));
    handle = vm.$refs.owner.handle;
    set = (props) => ((vm.inputs = props), Vue.nextTick());
    dispose = () => vm.$destroy();
  } else {
    const { h, shallowRef } = window.consumer.vue;
    const inputs = shallowRef({});
    const owner = shallowRef(null);
    const app = createApp({
      setup: () => () => h(Component, { ref: owner, ...inputs.value, ...listeners }),
    });
    app.mount(host);
    handle = owner.value;
    set = (props) => ((inputs.value = props), nextTick());
    dispose = () => app.unmount();
  }
  const settle = async (props) => {
    await set(props);
    await Promise.resolve();
  };
  const trace = [];
  try {
    if (name === 'watched' || name === 'unwatched') {
      for (const props of [{}, {}, { flag: 0 }, { flag: 1 }, { flag: 1 }, { flag: 2 }, {}, {}]) {
        await settle(props);
        trace.push(handle.count);
      }
      return trace;
    }
    const step = async (props, change) => {
      if (props) await settle(props);
      if (change !== undefined) handle.change(change);
      await Promise.resolve();
      trace.push([handle.local, events.splice(0)]);
    };
    await step({});
    await step({ value: 5 });
    await step({ value: 5 });
    await step(undefined, 7);
    await step({});
    await step(undefined, 9);
    await step({ value: 9 });
    await step({ value: 2 });
    return trace;
  } finally {
    dispose();
    host.remove();
  }
}

test('accepted inputs notify observers of watched inputs and controlled locals', async (t) => {
  const silent = controlledNumber();
  delete silent.observers;
  const unwatched = watchedInput();
  delete unwatched.observers;
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  // Loaded after the first test has trapped the old emitters.
  const { emitters, inputTraces, nativeInputTargets } =
    await import('./fixtures/input-consumer.mjs');
  const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const emit = emitters[target];
      const modules = {
        ...(target === 'vue3' && { vue: "export * as ControlledNumber from 'vue';" }),
        controlled: emit(controlledNumber()),
        silent: emit(silent),
        watched: emit(watchedInput()).replaceAll('LocalCounter', 'ControlledNumber'),
        unwatched: emit(unwatched).replaceAll('LocalCounter', 'ControlledNumber'),
      };
      typecheckNativeModule([modules.controlled, modules.watched], target);
      const traces = await inputTraces(browser, target, 'ControlledNumber', modules, traceInputs);
      const request = (value) => ['request', value];
      const observed = (value) => ['observed', value];
      // The supplied owner value replaces the local. Withdrawal retains it.
      assert.deepEqual(traces.controlled, [
        [0, []],
        [5, [observed(5)]],
        [5, []],
        [5, [request(7)]],
        [5, []],
        [9, [request(9), observed(9)]],
        [9, []],
        [2, [observed(2)]],
      ]);
      // The default and the withdrawn value are both zero.
      assert.deepEqual(traces.watched, [0, 0, 0, 1, 1, 2, 3, 3]);
      // Controls: the same traces change once the observers are removed.
      assert.deepEqual(
        traces.silent,
        traces.controlled.map(([local, events]) => [local, events.filter(([n]) => n === 'request')])
      );
      assert.notDeepEqual(traces.silent, traces.controlled);
      assert.deepEqual(traces.unwatched, [0, 0, 0, 0, 0, 0, 0, 0]);
    });
});
