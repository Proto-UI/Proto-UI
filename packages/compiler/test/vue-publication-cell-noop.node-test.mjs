import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { reusePublicationCell } from '../src/support/values.ts';
import { readonlyBadge } from './fixtures/backend-programs.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';

test('private publication cells retain only identical own keys and field identities', () => {
  const reference = { value: 'same' };
  const before = Object.freeze({ a: -0, b: NaN, reference });
  const same = Object.freeze({ b: NaN, a: -0, reference });
  assert.equal(reusePublicationCell(before, same), before);
  for (const next of [
    Object.freeze({ a: +0, b: NaN, reference }),
    Object.freeze({ a: -0, b: 1, reference }),
    Object.freeze({ a: -0, b: NaN, reference: { value: 'same' } }),
    Object.freeze({ a: -0, b: NaN, different: reference }),
    Object.freeze({ a: -0, b: NaN }),
    Object.freeze({ a: -0, b: NaN, reference, another: undefined }),
  ])
    assert.equal(reusePublicationCell(before, next), next);
  const key = Symbol('field');
  const symbolCell = Object.freeze({ [key]: reference });
  assert.equal(reusePublicationCell(symbolCell, Object.freeze({ [key]: reference })), symbolCell);
  const differentSymbol = Object.freeze({ [Symbol('field')]: reference });
  assert.equal(reusePublicationCell(symbolCell, differentSymbol), differentSymbol);
});

function pairedLifecycle() {
  const base = readonlyBadge();
  const { source } = base;
  const binding = (id, type) => ({ id, name: id, type, source });
  const value = (text) => ({ kind: 'lit', value: { kind: 'text', value: text } });
  const state = (id) => ({ kind: 'state', id });
  const ret = (value) => ({ kind: 'return', value, source });
  const set = (target, value) => ({ kind: 'set', target, value, source });
  const behavior = (id, phase, type, dependencies, body) => ({
    binding: binding(id, type),
    phase,
    params: [],
    dependencies,
    body,
  });
  const body = {
    ...base,
    id: 'paired-lifecycle',
    name: 'PairedLifecycle',
    props: [],
    fields: ['left', 'right'].map((id) => ({
      kind: 'state',
      binding: binding(id, 'text'),
      init: `${id}Initial`,
    })),
    signals: [binding('reported', 'text')],
    projections: [{ name: 'pair', fn: 'pairValue' }],
    actions: [{ name: 'advance', fn: 'advance' }],
    updated: ['afterUpdate'],
    behaviors: [
      behavior('leftInitial', 'init', 'text', [], [ret(value('a'))]),
      behavior('rightInitial', 'init', 'text', [], [ret(value('b'))]),
      behavior(
        'pairValue',
        'pure',
        'text',
        ['left', 'right'],
        [ret({ kind: 'bin', op: 'concat', left: state('left'), right: state('right') })]
      ),
      behavior(
        'advance',
        'action',
        'unit',
        [],
        [set('left', value('c')), set('right', value('d'))]
      ),
      behavior(
        'afterUpdate',
        'action',
        'unit',
        ['left', 'right'],
        [
          set('left', state('left')),
          set('right', state('right')),
          { kind: 'emit', target: 'reported', value: value('updated'), source },
        ]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      source,
      children: [{ kind: 'text', value: 'pairValue', source }],
    },
  };
  return body;
}

async function exercise({ target }) {
  const { PairedLifecycle, Vue, createApp, h, nextTick, ref } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const reports = [];
  let handle, tick, dispose;
  if (target === 'vue3') {
    const child = ref();
    const app = createApp({
      render: () => h(PairedLifecycle, { ref: child, onReported: (value) => reports.push(value) }),
    });
    app.mount(host);
    handle = child.value;
    tick = nextTick;
    dispose = () => app.unmount();
  } else {
    const parent = new Vue({
      render: (h) =>
        h(PairedLifecycle, { ref: 'child', on: { reported: (value) => reports.push(value) } }),
    }).$mount();
    host.append(parent.$el);
    handle = parent.$refs.child.handle;
    tick = () => parent.$nextTick();
    dispose = () => parent.$destroy();
  }
  try {
    const initial = [host.textContent, handle.pair];
    handle.advance();
    await tick();
    await tick();
    const changed = [host.textContent, handle.pair];
    return { initial, changed, reports };
  } finally {
    dispose();
    host.remove();
  }
}

test('a same-value lifecycle write cannot schedule an endless Vue publication; a changed cell still publishes and the hook still emits', async (t) => {
  const ir = pairedLifecycle();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of ['vue3', 'vue2'])
    await t.test(target, async () => {
      assert.deepEqual(analyzeComponent(ir, target).bodies.get(ir.id).publicationCells, [
        ['left', 'right'],
      ]);
      const results = await inputTraces(
        browser,
        target,
        [ir.name],
        { paired: emitters[target](ir) },
        exercise,
        { build: 'development' }
      );
      assert.deepEqual(results.paired, {
        initial: ['ab', 'ab'],
        changed: ['cd', 'cd'],
        reports: ['updated'],
      });
    });
});
