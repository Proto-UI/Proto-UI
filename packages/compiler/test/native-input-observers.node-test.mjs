import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { contextReader, localCounter, nativeTaskCounter } from './fixtures/backend-programs.ts';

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

// A Context value watched by an owner that has no public input at all.
function watchedContext() {
  const ir = contextReader();
  const counter = localCounter();
  const { source } = ir;
  ir.name = counter.name;
  ir.fields = counter.fields;
  ir.projections = counter.projections;
  ir.actions = counter.actions;
  ir.behaviors.push(...counter.behaviors.filter((fn) => fn.binding.id !== 'initialCount'), {
    binding: { id: 'initialCount', name: 'initialCount', type: 'number', source },
    phase: 'init',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'return',
        value: { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } },
        source,
      },
    ],
  });
  ir.observers = [{ watched: ['visibleLevel'], fn: 'increment', source }];
  return ir;
}

// A task commit and a field observer share one owner and publication phase.
function mixedObserverTask() {
  const ir = nativeTaskCounter();
  const source = ir.source;
  const seen = { id: 'seen', name: 'seen', type: 'number', source };
  ir.id = 'mixed-observer-task';
  ir.name = 'MixedObserverTask';
  ir.fields.push({ kind: 'state', binding: seen, init: 'initialSeen' });
  ir.projections.push({ name: 'seen', fn: 'currentSeen' });
  ir.behaviors.push(
    {
      binding: { id: 'initialSeen', name: 'initialSeen', type: 'number', source },
      phase: 'init',
      dependencies: [],
      params: [],
      body: [
        {
          kind: 'return',
          value: { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } },
          source,
        },
      ],
    },
    {
      binding: { id: 'currentSeen', name: 'currentSeen', type: 'number', source },
      phase: 'pure',
      dependencies: ['seen'],
      params: [],
      body: [{ kind: 'return', value: { kind: 'state', id: 'seen' }, source }],
    },
    {
      binding: { id: 'markSeen', name: 'markSeen', type: 'unit', source },
      phase: 'action',
      dependencies: ['seen'],
      params: [],
      body: [
        {
          kind: 'set',
          target: 'seen',
          value: {
            kind: 'bin',
            op: 'add',
            left: { kind: 'state', id: 'seen' },
            right: { kind: 'lit', value: { kind: 'number', bits: '3ff0000000000000' } },
            operandType: 'number',
          },
          source,
        },
        { kind: 'return', source },
      ],
    }
  );
  ir.observers = [{ watched: ['currentStatus'], fn: 'markSeen', source }];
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
  assert.ok(wired.has(new URL('../src/targets/react.ts', import.meta.url).href), 'react');
  assert.equal(wired.has(new URL('../src/targets/vue.ts', import.meta.url).href), false, 'vue');
  const ownership = () =>
    produced('authoring-ownership', 'owner.proto.ts.txt', 'OwnershipButton', 'default');
  const fixed = ownership();
  fixed.props[0].controlMode = 'fixed-instance';
  delete fixed.controlled[0].local;
  for (const component of [
    ownership(),
    fixed,
    controlledNumber(),
    watchedInput(),
    watchedContext(),
  ])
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
  // Control: overlay Layers now lowers natively on both Vue 3 and Vue 2 without legacy fallback.
  const controls = produced('authoring-overlay', 'overlay.proto.ts.txt', 'Layers', 'default');
  for (const emit of [emitVue3, emitVue2]) assert.doesNotMatch(emit(controls), /\bbindInputView\b/);
  assert.deepEqual(calls(), [0, 0]);
});

async function traceInputs({ target, name }) {
  const { createRoot, createElement, flushSync, Vue, createApp, nextTick } = window.consumer;
  const Component = window.consumer[name];
  if (name === 'vue' || name.endsWith('Key')) return null;
  const host = document.body.appendChild(document.createElement('div'));
  // Each generated module exports its own key.
  const LEVEL = window.consumer[`${name}Key`];
  const provided = name.startsWith('context');
  const events = [];
  const listeners = {
    onRequest: (value) => events.push(['request', value]),
    onObserved: (value) => events.push(['observed', value]),
  };
  let handle, set, dispose, publish;
  if (target === 'react') {
    const root = createRoot(host);
    const ref = { current: null };
    const level = provided && LEVEL.createProvider('a');
    const owner = (props) => createElement(Component, { ...props, ...listeners, ref });
    set = (props) =>
      flushSync(() =>
        root.render(
          level ? createElement(LEVEL.Provider, { value: level }, owner(props)) : owner(props)
        )
      );
    publish = (value) => flushSync(() => level.publish(value));
    set({});
    handle = ref.current;
    dispose = () => root.unmount();
  } else if (target === 'vue2') {
    const on = { request: listeners.onRequest, observed: listeners.onObserved };
    const vm = new Vue({
      data: () => ({ inputs: {}, level: 'a' }),
      provide() {
        return provided ? { [LEVEL]: () => this.level } : {};
      },
      render(h) {
        return h(Component, { ref: 'owner', props: this.inputs, on });
      },
    }).$mount(host.appendChild(document.createElement('div')));
    handle = vm.$refs.owner.handle;
    set = (props) => ((vm.inputs = props), Vue.nextTick());
    publish = (value) => ((vm.level = value), Vue.nextTick());
    dispose = () => vm.$destroy();
  } else {
    const { h, shallowRef } = window.consumer.vue;
    const inputs = shallowRef({});
    const level = shallowRef('a');
    const owner = shallowRef(null);
    const app = createApp({
      setup: () => () => h(Component, { ref: owner, ...inputs.value, ...listeners }),
    });
    if (provided) app.provide(LEVEL, () => level.value);
    app.mount(host);
    handle = owner.value;
    set = (props) => ((inputs.value = props), nextTick());
    publish = (value) => ((level.value = value), nextTick());
    dispose = () => app.unmount();
  }
  const settle = async (props) => {
    await set(props);
    await Promise.resolve();
  };
  const trace = [];
  try {
    if (name === 'mixed') {
      const before = [handle.status, handle.seen];
      host.querySelector('button').click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      return [before, [handle.status, handle.seen]];
    }
    if (provided) {
      for (const value of ['a', 'b', 'b', 'c']) {
        await publish(value);
        await Promise.resolve();
        trace.push(handle.count);
      }
      return trace;
    }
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
  const contextSilent = watchedContext();
  delete contextSilent.observers;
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
        mixed: emit(mixedObserverTask()).replaceAll('MixedObserverTask', 'ControlledNumber'),
        context: emit(watchedContext()).replaceAll('LocalCounter', 'ControlledNumber'),
        contextSilent: emit(contextSilent).replaceAll('LocalCounter', 'ControlledNumber'),
        contextKey: "export { LEVEL as ControlledNumber } from 'generated:context';",
        contextSilentKey: "export { LEVEL as ControlledNumber } from 'generated:contextSilent';",
      };
      typecheckNativeModule(
        [modules.controlled, modules.watched, modules.mixed, modules.context],
        target
      );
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
      // Only a different provided value is a change.
      assert.deepEqual(traces.context, [0, 1, 1, 2]);
      assert.deepEqual(traces.contextSilent, [0, 0, 0, 0]);
      // A task segment publishes its field before its observer commits another field.
      assert.deepEqual(traces.mixed, [
        ['idle', 0],
        ['done', 1],
      ]);
    });
});
