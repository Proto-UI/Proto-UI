import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { localCounter } from './fixtures/backend-programs.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { lowerReference } from './reference/lower.mjs';

function competingKeys(mode) {
  const ir = localCounter();
  const { source } = ir;
  const count = { kind: 'state', id: 'count' };
  function at(name, bits) {
    ir.behaviors.push({
      binding: { id: name, name, type: 'bool', source },
      phase: 'pure',
      dependencies: ['count'],
      params: [],
      body: [
        {
          kind: 'return',
          source,
          value: {
            kind: 'bin',
            op: 'eq',
            operandType: 'number',
            left: count,
            right: { kind: 'lit', value: { kind: 'number', bits } },
          },
        },
      ],
    });
    return { kind: 'prevent-default', when: name };
  }
  const zero = at('isZero', '0000000000000000');
  const first = { event: 'key.down', fn: 'increment', source };
  ir.connections = [first, { ...first, response: zero }];
  if (mode === 'duplicate') return ir;

  // At entry 0 the second predicate alone is true. The first action makes
  // both answers flip. Entry 2 must allow the input, even after the first write.
  const increment = ir.behaviors.find((b) => b.binding.id === 'increment');
  const twice = structuredClone(increment);
  twice.binding.id = twice.binding.name = 'double';
  twice.body[0].value = { kind: 'bin', op: 'add', left: count, right: count };
  ir.behaviors.push(twice);
  ir.signals.push({ id: 'seen', name: 'seen', type: 'number', source });
  for (const action of [increment, twice])
    action.body.splice(1, 0, { kind: 'emit', target: 'seen', value: count, source });
  first.response = at('isOne', '3ff0000000000000');
  ir.connections[1].fn = 'double';
  if (mode === 'overlap') first.response = zero;
  if (mode === 'first') [first.response, ir.connections[1].response] = [zero, first.response];
  if (mode === 'isOne') ir.connections = [first];
  ir.behaviors.find((b) => b.binding.id === 'isZero').binding.name = 'signal';
  if (mode === 'global') {
    ir.connections.push({ ...first, scope: 'global', response: at('isTwo', '4000000000000000') });
  }
  if (mode === 'failure')
    increment.body.splice(2, 1, { kind: 'fail', reason: 'rolled back', source });
  if (mode === 'legacy') {
    // The watched input is admitted natively; this mode emits through the older shell directly.
    const initial = ir.behaviors.find((b) => b.binding.id === 'initialCount');
    ir.behaviors.push({
      ...initial,
      binding: { ...initial.binding, id: 'readInitial', name: 'readInitial' },
      phase: 'pure',
    });
    ir.observers = [{ watched: ['readInitial'], fn: 'increment', source }];
  }
  return ir;
}

const older = {};

function dispatchKeys({ target, name }) {
  const sdk = window.consumer,
    Component = sdk[name];
  const trace = [];
  const root = document.body.appendChild(document.createElement('main'));
  let handle, dispose;
  const onSeen = (value) => {
    trace.push(['seen', value, handle.count]);
    if (name === 'retire' && value === 1) dispose();
  };
  if (target === 'react') {
    const view = sdk.createRoot(root),
      ref = { current: null };
    sdk.flushSync(() => view.render(sdk.createElement(Component, { ref, onSeen })));
    handle = ref.current;
    dispose = () => sdk.flushSync(() => view.unmount());
  } else if (target === 'vue2') {
    const vm = new sdk.Vue({
      render: (h) => h(Component, { ref: 'view', on: { seen: onSeen } }),
    }).$mount();
    root.append(vm.$el);
    handle = vm.$refs.view.handle;
    dispose = () => vm.$destroy();
  } else if (target === 'vue3') {
    const app = sdk.createApp(Component, { onSeen });
    handle = app.mount(root);
    dispose = () => app.unmount();
  } else {
    customElements.define('key-' + name.toLowerCase(), Component);
    handle = new Component();
    handle.addEventListener('seen', (event) => onSeen(event.detail));
    root.append(handle);
    dispose = () => handle.remove();
  }
  // The materialized Root Surface owns key input, not its empty template span
  // or the Web Components instantiation shell.
  const surface = (target === 'web-components' ? handle : root).querySelector(
    ':scope > [data-pui-root-layout]'
  );
  if (
    !surface ||
    surface.tagName !== 'DIV' ||
    surface.getAttribute('data-pui-root-layout') !== 'block'
  )
    throw new Error('Expected the counter materialized block Root Surface.');
  function key(cancelable = true) {
    const event = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable });
    event.preventDefault = () => {
      trace.push(['prevent', handle.count]);
      if (name === 'broken') throw Error('cancellation failed');
      if (name === 'cancelRetire') dispose();
      KeyboardEvent.prototype.preventDefault.call(event);
    };
    const allowed = surface.dispatchEvent(event);
    return [allowed, event.defaultPrevented, trace.splice(0)];
  }
  function error(event) {
    if (
      (name === 'broken' && event.error?.message === 'cancellation failed') ||
      (name === 'failure' && event.error?.reason === 'rolled back')
    ) {
      trace.push(['failed', handle.count]);
      event.preventDefault();
    }
  }
  window.addEventListener('error', error);
  try {
    const first = key(name !== 'passive');
    if (name === 'retire' || name === 'cancelRetire') return [first, key()];
    const result = [first, handle.count, key(), handle.count];
    dispose();
    return [...result, key()];
  } finally {
    window.removeEventListener('error', error);
    root.remove();
  }
}

const quiet = [true, false, []];
const prevent = ['prevent', 0];
const seen = (value) => ['seen', value, value];
const duplicate = [[false, true, [prevent]], 2, quiet, 4, quiet];
const actions = [seen(1), seen(2)];
const tail = [2, [true, false, [seen(3), seen(6)]], 6, quiet];
const paired = [[false, true, [prevent, ...actions]], ...tail];

test('independent input entry precedes each separate state publication', () => {
  for (const mode of ['duplicate', 'paired', 'first', 'overlap', 'failure']) {
    const trace = [];
    const ref = lowerReference(competingKeys(mode))({
      listeners: { seen: (value) => trace.push(['seen', value, ref.handle.count]) },
    });
    const key = () => {
      let allowed = true;
      const { actions } = ref.dispatch('key.down', {
        preventDefault() {
          allowed = false;
          trace.push(['prevent', ref.handle.count]);
        },
      });
      assert.deepEqual(
        actions.map((a) => a.status),
        [mode === 'failure' ? 'failed' : 'committed', 'committed']
      );
      return [allowed, !allowed, trace.splice(0)];
    };
    try {
      const failed = [false, true, [prevent, seen(0)]];
      assert.deepEqual(
        [key(), ref.handle.count, key(), ref.handle.count],
        mode === 'failure'
          ? [failed, 0, failed, 0]
          : (mode === 'duplicate' ? duplicate : paired).slice(0, 4)
      );
    } finally {
      ref.dispose();
    }
  }
});

// Mutate the generated DOM response only. Both publications must still happen.
function dropPrevention(source) {
  const cancel = /[\w$]+\.preventDefault\(\);/g;
  assert.equal(source.match(cancel)?.length, 1);
  return source.replace(cancel, '');
}

test('same-scope Web responses precede independent actions in both emitting paths', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const muted = [[true, false, actions], ...tail];
  const failed = [false, true, [prevent, ['failed', 0], seen(0)]];
  for (const [target, emit] of Object.entries(emitters))
    await t.test(target, async () => {
      const modules = {};
      const hasLegacy = target === 'web-components';
      for (const mode of [
        'duplicate',
        'paired',
        'first',
        'overlap',
        ...(hasLegacy ? ['legacy'] : []),
        'failure',
        'global',
      ]) {
        const ir = competingKeys(mode);
        if (target !== 'web-components')
          assert.ok(localModuleBlocker(analyzeComponent(ir, target)) === undefined, mode);
        modules[mode] = mode === 'legacy' ? (older[target] ?? emit)(ir) : emit(ir);
      }
      typecheckNativeModule(Object.values(modules), target);
      const legacyModules = hasLegacy
        ? { cancelRetire: modules.legacy, legacyNoCancel: dropPrevention(modules.legacy) }
        : {};
      const traces = await inputTraces(
        browser,
        target,
        'LocalCounter',
        {
          ...modules,
          passive: modules.paired,
          retire: modules.paired,
          broken: modules.paired,
          noCancel: dropPrevention(modules.paired),
          ...legacyModules,
        },
        dispatchKeys
      );
      const expected = {
        duplicate,
        paired,
        first: paired,
        overlap: paired,
        broken: [[true, false, [prevent, ['failed', 0], ...actions]], ...tail],
        failure: [failed, 0, failed, 0, quiet],
        global: [
          [false, true, [prevent, ...actions, ['prevent', 2], seen(3)]],
          3,
          [true, false, [seen(4), seen(8), seen(9)]],
          9,
          quiet,
        ],
        passive: muted,
        retire: [[false, true, [prevent, seen(1)]], quiet],
        noCancel: muted,
        ...(hasLegacy
          ? {
              cancelRetire: [[false, true, [prevent]], quiet],
              legacy: paired,
              legacyNoCancel: muted,
            }
          : {}),
      };
      assert.deepEqual(traces, expected);
    });
});

test('R3 input count=1 isOne positive case uses the native entry on every web target', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const expected = [
    [true, false, [seen(1)]],
    1,
    [false, true, [['prevent', 1], seen(2)]],
    2,
    quiet,
  ];
  for (const [target, emit] of Object.entries(emitters))
    await t.test(target, async () => {
      const ir = competingKeys('isOne');
      assert.ok(
        localModuleBlocker(analyzeComponent(ir, target)) === undefined,
        'isOne must use the native entry'
      );
      const module = emit(ir);
      typecheckNativeModule([module], target);
      const traces = await inputTraces(
        browser,
        target,
        'LocalCounter',
        { isOne: module },
        dispatchKeys
      );
      assert.deepEqual(traces, { isOne: expected });
    });
});
