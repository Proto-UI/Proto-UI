import assert from 'node:assert/strict';
import test from 'node:test';
import { lowerReference, ReferenceUnsupported } from './reference/lower.mjs';
import {
  flutterDelayProbe,
  flutterTransactionProbe,
  flutterTaskProbe,
  flutterViewTaskProbe,
} from './fixtures/flutter-segment-programs.ts';
import {
  authoredContextSource,
  authoredContextTaskSource,
  authoredKeyedTaskSource,
  authoredSyncRetirementSource,
} from './fixtures/authoring-source.mjs';
import { nativeInputs } from './fixtures/native-inputs.mjs';
import { returnedValues, scalarPublicValues } from './fixtures/public-action-values.mjs';

const tick = () => new Promise((resolve) => setImmediate(resolve));
function taskInstance(policy) {
  const pending = [],
    events = [];
  const instance = lowerReference(flutterTaskProbe(policy))({
    context: { environmentKey: 1 },
    listeners: { changed: (value) => events.push(value) },
    externs: {
      read: (label, signal) =>
        new Promise((resolve, reject) => pending.push({ label, signal, resolve, reject })),
    },
  });
  return { ...instance, pending, events };
}

test('reference helper returns, failed publication and observer reservation have independent outcomes', async () => {
  let handle, receipt;
  const trace = [];
  const instance = lowerReference(flutterTransactionProbe())({
    listeners: {
      first(value) {
        trace.push(['first', value, handle.sum, handle.marker]);
        receipt = handle.queuedFailure();
      },
      second(value) {
        trace.push(['second', value, handle.sum, handle.marker]);
      },
      watched(value) {
        trace.push(['watched', value, handle.observed, handle.marker]);
      },
    },
  });
  handle = instance.handle;
  assert.equal(handle.run(9, true).status, 'failed');
  assert.deepEqual([handle.left, handle.right, handle.observed], [0, 0, 0]);
  assert.deepEqual(trace, []);
  assert.deepEqual(handle.run(2, false), { status: 'committed', value: 5 });
  assert.deepEqual(trace, [
    ['first', 2, 5, 0],
    ['second', 5, 5, 0],
    ['watched', 5, 1, 0],
  ]);
  assert.equal(receipt.status, 'queued');
  assert.equal((await receipt.completion).status, 'failed');
  assert.equal(handle.marker, 0);
  instance.dispose();
  assert.deepEqual(handle.mark(), { status: 'disposed' });
});

test('reference actions report authored failure and preserve thrown values through the queue', async (t) => {
  const ir = flutterTransactionProbe();
  const mark = ir.behaviors.find((fn) => fn.binding.id === 'mark');
  mark.body.splice(1, 0, {
    kind: 'set',
    target: 'marker',
    value: { kind: 'capOp', cap: 'clock', op: 'now', args: [] },
    source: ir.source,
  });
  let thrown, receipt;
  const root = lowerReference(ir)({
    clock: {
      now() {
        throw thrown;
      },
    },
    listeners: {
      first() {
        receipt = root.handle.mark();
      },
    },
  });
  t.after(root.dispose);
  const { handle } = root;
  const lookalike = { reason: 'rejected-segment', source: ir.source };
  assert.deepEqual(handle.queuedFailure(), { status: 'failed', ...lookalike });
  for (const value of [new Error('clock'), undefined, null, false, 0, NaN, '', lookalike]) {
    thrown = value;
    assert.throws(
      () => handle.mark(),
      (error) => Object.is(error, value)
    );
  }
  assert.deepEqual(handle.run(1, false), { status: 'committed', value: 3 });
  assert.equal(receipt.status, 'queued');
  await assert.rejects(receipt.completion, (error) => error === lookalike);
  assert.equal(handle.marker, 0);
});

test('reference reports listener failures without concealing an invalid listener binding', (t) => {
  const instantiate = lowerReference(flutterTransactionProbe());
  const events = [];
  const owner = instantiate({
    listeners: {
      first() {
        throw null;
      },
      second(value) {
        events.push(value);
        throw false;
      },
    },
  });
  t.after(owner.dispose);
  assert.deepEqual(owner.handle.run(1, false), {
    status: 'effect-failed',
    errors: [null, false],
    value: 3,
  });
  assert.deepEqual(events, [3]);
  assert.equal(owner.handle.sum, 3);

  const invalid = instantiate({ listeners: { first: 0 } });
  t.after(invalid.dispose);
  assert.throws(() => invalid.handle.run(1, false), /Invalid listener for first/);
  assert.equal(invalid.handle.sum, 3);
});

test('reference surfaces a demanded missing match arm before the first task await', (t) => {
  const ir = flutterDelayProbe();
  const task = ir.behaviors.find((fn) => fn.phase === 'task');
  const wait = task.body.find((step) => step.kind === 'await');
  const match = task.body.find((step) => step.kind === 'match');
  task.body.splice(task.body.indexOf(wait), 0, {
    ...match,
    value: {
      kind: 'tagged',
      type: ir.externs[0].binding.type,
      tag: 'ok',
      payload: { kind: 'record', fields: [{ name: 'value', value: wait.args[0] }] },
    },
    cases: match.cases.filter((arm) => arm.tag !== 'ok'),
  });
  const root = lowerReference(ir)();
  t.after(root.dispose);
  assert.throws(
    () => root.handle.begin(1),
    (error) => error instanceof ReferenceUnsupported && /unmatched tag ok/.test(error.message)
  );
  assert.equal(root.handle.status, 'idle');
});

test('reference latest tasks preserve captured values, refresh reads and reject cancelled completion', async () => {
  const probe = taskInstance('latest'),
    h = probe.handle;
  assert.equal(h.abortStart('ignored', false).status, 'failed');
  assert.equal(probe.pending.length, 0);
  h.begin('a', false);
  h.begin('b', false);
  assert.equal(probe.pending[0].signal.aborted, true);
  probe.pending[0].resolve('stale');
  await tick();
  assert.equal(h.value, '');
  probe.pending[1].resolve('accepted');
  await tick();
  assert.deepEqual([h.value, h.phase, h.observed], ['accepted', 'waiting-second', 1]);
  probe.updateContext({ environmentKey: 8 });
  probe.pending[2].resolve('done');
  await tick();
  assert.deepEqual([h.value, h.captured, h.fresh, h.observed], ['b:done', 1, 8, 2]);
  h.begin('retired', false);
  const pending = probe.pending.at(-1);
  probe.dispose();
  pending.resolve('late');
  await tick();
  assert.equal(pending.signal.aborted, true);
  assert.equal(h.value, 'b:done');
});

test('reference serial runs start with current inputs and cancellation withdraws queued work', async () => {
  const probe = taskInstance('serial'),
    h = probe.handle;
  h.begin('a', false);
  h.begin('b', false);
  assert.deepEqual(
    probe.pending.map((entry) => entry.label),
    ['first:a']
  );
  probe.pending[0].resolve('first-a');
  await tick();
  probe.updateContext({ environmentKey: 3 });
  probe.pending[1].resolve('last-a');
  await tick();
  assert.deepEqual(
    probe.pending.map((entry) => entry.label),
    ['first:a', 'second:a', 'first:b']
  );
  probe.pending[2].resolve('first-b');
  await tick();
  probe.pending[3].resolve('last-b');
  await tick();
  assert.deepEqual([h.value, h.captured, h.fresh], ['b:last-b', 3, 3]);
  h.begin('c', false);
  h.begin('d', false);
  h.cancel();
  const last = probe.pending.at(-1);
  last.resolve('ignored');
  await tick();
  assert.equal(last.signal.aborted, true);
  assert.equal(probe.pending.at(-1).label, 'first:c');
  h.begin('retired', false);
  const stale = probe.pending.at(-1);
  h.cancel();
  h.begin('e', false);
  h.begin('f', false);
  const fresh = probe.pending.at(-1);
  stale.reject(false);
  await tick();
  assert.equal(probe.pending.at(-1), fresh);
  assert.equal(fresh.label, 'first:e');
  assert.equal(fresh.signal.aborted, false);
  fresh.reject(undefined);
  await tick();
  assert.equal(probe.pending.at(-1).label, 'first:f');
  assert.equal(h.value, 'b:last-b');
  probe.dispose();
});

test('reference serial tasks advance once after each external throw and rejection', async (t) => {
  const calls = [],
    events = [];
  const root = lowerReference(flutterTaskProbe('serial'))({
    context: { environmentKey: 1 },
    listeners: { changed: (label) => events.push(label) },
    externs: {
      read(label) {
        calls.push(label);
        if (label === 'second:a') throw 0;
        if (label === 'first:b') return Promise.reject(undefined);
        return Promise.resolve(label);
      },
    },
  });
  t.after(root.dispose);
  const h = root.handle;
  for (const label of ['a', 'b', 'c']) h.begin(label, false);
  assert.deepEqual(calls, ['first:a']);
  await tick();
  assert.deepEqual(calls, ['first:a', 'second:a', 'first:b', 'first:c', 'second:c']);
  assert.deepEqual(events, [...calls, 'done:c']);
  assert.deepEqual([h.value, h.phase, h.observed], ['c:second:c', 'complete', 3]);
});

test('reference serial delivery failure retains publication but cannot issue another await', async () => {
  const events = [],
    pending = [];
  const probe = lowerReference(flutterTaskProbe('serial'))({
    context: { environmentKey: 1 },
    listeners: {
      changed(label) {
        events.push(label);
        if (label === 'second:a') throw new Error('listener failed');
      },
    },
    externs: {
      read: (label) => new Promise((resolve) => pending.push({ label, resolve })),
    },
  });
  const h = probe.handle;
  h.begin('a', false);
  h.begin('b', false);
  pending[0].resolve('kept');
  await tick();
  assert.deepEqual([h.value, h.observed], ['kept', 1]);
  assert.deepEqual(events, ['first:a', 'second:a', 'first:b']);
  assert.deepEqual(
    pending.map(({ label }) => label),
    ['first:a', 'first:b']
  );
  pending[1].resolve('fresh');
  await tick();
  assert.equal(pending[2].label, 'second:b');
  pending[2].resolve('done');
  await tick();
  assert.deepEqual([h.value, h.phase, h.observed], ['b:done', 'complete', 3]);
  probe.dispose();
});

test('reference parallel completions publish in completion order and resumed failure discards one segment', async () => {
  const probe = taskInstance('parallel'),
    h = probe.handle;
  h.begin('a', false);
  h.begin('b', false);
  probe.pending[1].resolve('first-b');
  await tick();
  probe.pending[0].resolve('first-a');
  await tick();
  assert.equal(h.value, 'first-a');
  const secondB = probe.pending.find((entry) => entry.label === 'second:b');
  const secondA = probe.pending.find((entry) => entry.label === 'second:a');
  secondB.resolve('last-b');
  await tick();
  assert.equal(h.value, 'b:last-b');
  secondA.resolve('fail');
  await tick();
  assert.equal(
    h.value,
    'b:last-b',
    'failed segment cannot overwrite the last committed task result'
  );
  assert.equal(h.phase, 'complete');
  probe.dispose();
});

function authored(make) {
  const result = make();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('reference resolves nominal Context keys before initialization and shadows outer values', (t) => {
  const ir = authored(authoredContextSource);
  const level = ir.keys.find((key) => key.exportName === 'LEVEL').binding.id;
  const other = ir.keys.find((key) => key.exportName === 'OTHER').binding.id;
  const reader = lowerReference({
    ...ir.components[0],
    types: ir.types,
    keys: ir.keys,
    components: [],
  });
  assert.throws(() => reader({ context: { [other]: 'unrelated' } }), {
    code: 'missing-provider',
    key: level,
    debugName: 'level',
  });
  const root = lowerReference(ir)({ context: { [level]: 'outside' } });
  t.after(root.dispose);
  const child = root.child('stable');
  assert.equal(root.text, 'first / first');
  root.updateContext({ [level]: 'changed outside' });
  assert.equal(child.handle.current, 'first');
  root.handle.select('second');
  assert.equal(root.text, 'first / second');
  assert.equal(root.child('stable'), child);
});

test('reference publishes child inputs and Context together before effects and reserves one observer', async (t) => {
  const ir = flutterTransactionProbe(),
    child = flutterTransactionProbe(),
    { source } = ir;
  const bind = (id, type) => ({ id, name: id, type, source });
  child.id = child.name = 'Receiver';
  ir.components = [child];
  ir.keys = [{ binding: bind('total', 'number'), debugName: 'total' }];
  ir.provides = [{ key: 'total', fn: 'sum', source }];
  child.consumes = [{ key: 'total', binding: bind('received', 'number') }];
  ir.behaviors.push({
    binding: bind('key', 'text'),
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      { kind: 'return', value: { kind: 'lit', value: { kind: 'text', value: 'row' } }, source },
    ],
  });
  ir.view.children = [
    {
      kind: 'child',
      key: 'key',
      component: child.id,
      props: [{ name: 'input', fn: 'read_left', source }],
      source,
    },
  ];
  child.behaviors.push(
    {
      binding: bind('totalRead', 'number'),
      phase: 'pure',
      params: [],
      dependencies: ['received'],
      body: [{ kind: 'return', value: { kind: 'context', id: 'received' }, source }],
    },
    {
      binding: bind('seen', 'number'),
      phase: 'action',
      params: [],
      dependencies: ['inputSeen'],
      body: [{ kind: 'return', value: { kind: 'state', id: 'inputSeen' }, source }],
    }
  );
  child.projections.push(
    { name: 'inputValue', fn: 'read_input' },
    { name: 'total', fn: 'totalRead' }
  );
  child.observers.find((item) => item.fn === 'observeInput').watched.push('totalRead');
  child.actions.push({ name: 'seen', fn: 'seen' });
  const trace = [];
  let receipt;
  const root = lowerReference(ir)({
    listeners: {
      first() {
        trace.push([row.inputValue, row.total, row.inputSeen, row.left]);
        receipt = row.seen();
      },
      second() {
        trace.push([row.inputValue, row.total, row.inputSeen, row.left]);
      },
    },
  });
  t.after(root.dispose);
  const row = root.child('row').handle;
  assert.equal(root.handle.run(9, true).status, 'failed');
  assert.deepEqual([row.inputValue, row.total, row.inputSeen], [0, 0, 0]);
  assert.deepEqual(root.handle.run(2, false), { status: 'committed', value: 5 });
  assert.deepEqual(trace, [
    [2, 5, 0, 0],
    [2, 5, 0, 0],
  ]);
  assert.equal(receipt.status, 'queued');
  assert.deepEqual(await receipt.completion, { status: 'committed', value: 1 });
  root.handle.run(2, false);
  assert.equal(row.inputSeen, 1);
});

test('reference retires a keyed branch and its provider without disturbing a sibling or replacement', (t) => {
  const ir = authored(authoredSyncRetirementSource);
  const tone = ir.keys.find((key) => key.exportName === 'SYNC_TONE').binding.id;
  const first = ir.props.find((prop) => prop.name === 'first').id;
  const root = lowerReference(ir)({ context: { [tone]: 'day' } });
  t.after(root.dispose);
  const a = root.child('A'),
    b = root.child('B'),
    leaf = a.child('detail');
  a.handle.select('one');
  b.handle.select('two');
  assert.equal(root.text, 'A:day/oneB:day/two');
  root.updateProps({ [first]: 'C' });
  assert.equal(root.child('A'), undefined);
  root.updateProps({ [first]: 'A' });
  root.updateContext({ [tone]: 'night' });
  assert.deepEqual(a.handle.select('stale'), { status: 'disposed' });
  assert.deepEqual([leaf.handle.tone, leaf.handle.choice], ['day', 'one']);
  assert.equal(root.child('B'), b);
  assert.equal(root.text, 'A:night/AB:night/two');
  root.child('A').handle.select('fresh');
  assert.equal(root.text, 'A:night/freshB:night/two');
  root.dispose();
  assert.deepEqual(b.handle.select('late'), { status: 'disposed' });
});

test('reference keyed tasks survive reorder, refresh Context and reject already returned and late results', async (t) => {
  const ir = authored(authoredKeyedTaskSource);
  const first = ir.props.find((prop) => prop.name === 'first').id;
  const second = ir.props.find((prop) => prop.name === 'second').id;
  const zone = ir.keys[0].binding.id,
    load = ir.externs[0].binding.id;
  const pending = [];
  const mount = lowerReference(ir);
  const options = {
    context: { [zone]: 'start' },
    externs: {
      [load]: (id, signal) => new Promise((resolve) => pending.push({ id, signal, resolve })),
    },
  };
  assert.throws(() => mount({ externs: options.externs }), { code: 'missing-provider', key: zone });
  assert.deepEqual(pending, []);
  const root = mount(options);
  t.after(root.dispose);
  const a = root.child('A'),
    b = root.child('B');
  const oldProvider = root.bindContext({ [zone]: 'start' });
  const provider = root.bindContext({ [zone]: 'start' });
  oldProvider({ [zone]: 'stale' });
  assert.throws(() => root.bindContext({}), { code: 'missing-provider', key: zone });
  assert.equal(root.text, 'A:start/start/pendingB:start/start/pending');
  root.updateProps({ [first]: 'B', [second]: 'A' });
  assert.equal(root.child('A'), a);
  assert.equal(root.child('B'), b);
  assert.equal(root.text, 'B:start/start/pendingA:start/start/pending');
  assert.throws(() => root.updateProps({ [first]: 'A' }), /Duplicate logical child key/);
  assert.equal(root.child('B'), b);
  assert.deepEqual(
    pending.map(({ id }) => id),
    ['A', 'B']
  );
  const [oldA, oldB] = pending;
  oldA.resolve('returned');
  root.updateProps({ [second]: 'C' });
  provider({ [zone]: 'moved' });
  oldProvider({ [zone]: 'wrong' });
  root.updateProps({ [second]: 'A' });
  const replacement = root.child('A');
  assert.notEqual(replacement, a);
  assert.deepEqual(
    pending.map(({ id, signal }) => [id, signal.aborted]),
    [
      ['A', true],
      ['B', false],
      ['C', true],
      ['A', false],
    ]
  );
  pending[2].resolve('late');
  oldB.resolve('kept');
  await tick();
  assert.equal(a.handle.answer, 'pending');
  assert.equal(root.text, 'B:start/moved/kept@start>movedA:moved/moved/pending');
  root.dispose();
  assert.equal(pending[3].signal.aborted, true);
  const fresh = mount(options);
  t.after(fresh.dispose);
  pending[3].resolve('late after parent release');
  pending[5].resolve('new B');
  await tick();
  assert.equal(replacement.handle.answer, 'pending');
  assert.equal(fresh.text, 'A:start/start/pendingB:start/start/new B@start>start');
  pending[4].resolve('new A');
  await tick();
  assert.equal(fresh.child('A').handle.answer, 'new A@start>start');
});

test('reference local presses submit child work and serial invocations read their own starting provider', async () => {
  const ir = authored(authoredContextTaskSource),
    pending = [];
  const root = lowerReference(ir)({
    externs: {
      [ir.externs[0].binding.id]: (value) =>
        new Promise((resolve) => pending.push({ value, resolve })),
    },
  });
  const child = root.child('stable');
  const press = child.dispatch;
  root.hide();
  assert.deepEqual(press('press.commit'), { status: 'detached' });
  assert.deepEqual(pending, []);
  root.show();
  assert.equal(root.child('stable'), child);
  assert.equal(child.dispatch, press);
  child.dispatch('press.commit');
  child.dispatch('press.commit');
  root.handle.select('next');
  assert.deepEqual(
    pending.map((entry) => entry.value),
    ['first']
  );
  pending[0].resolve('one');
  await tick();
  assert.equal(root.text, 'first>next=one');
  assert.deepEqual(
    pending.map((entry) => entry.value),
    ['first', 'next']
  );
  root.handle.select('last');
  pending[1].resolve('two');
  await tick();
  assert.equal(child.handle.log, 'next>last=two');
  root.dispose();
  assert.deepEqual(child.dispatch('press.commit'), { status: 'disposed' });
});

test('reference nested input cancels synchronously against entry state and queues immutable facts', async (t) => {
  const ir = nativeInputs(),
    trace = [];
  const facts = { pointerType: 'mouse', pointerButtons: 'none' };
  let nested;
  const instance = lowerReference(ir)({
    context: { [ir.consumes[0].key]: 'sample' },
    listeners: {
      entry(value) {
        trace.push([value, instance.handle.eligible]);
        if (value !== 'commit') return;
        nested = instance.dispatch('pointer.move', {
          facts,
          preventDefault: () => trace.push(['cancel', instance.handle.eligible]),
        });
        facts.pointerType = 'pen';
        trace.push(['returned', instance.handle.eligible]);
      },
      point(value) {
        trace.push([value.pointerType, value.pointerButtons]);
      },
    },
  });
  t.after(instance.dispose);
  assert.deepEqual(instance.dispatch('press.commit').actions, [{ status: 'committed' }]);
  assert.deepEqual(
    nested.actions.map((item) => item.status),
    ['queued', 'queued', 'queued']
  );
  assert.deepEqual(await Promise.all(nested.actions.map((item) => item.completion)), [
    { status: 'committed' },
    { status: 'committed' },
    { status: 'committed' },
  ]);
  assert.deepEqual(trace, [
    ['commit', true],
    ['cancel', true],
    ['returned', true],
    ['pointer.move', false],
    ['mouse', 'none'],
    ['pointer.move', false],
    ['mouse', 'none'],
  ]);
  trace.length = 0;
  instance.dispatch('pointer.move', { facts, preventDefault: () => trace.push(['unexpected']) });
  assert.deepEqual(trace, [
    ['pointer.move', false],
    ['pen', 'none'],
    ['pointer.move', false],
    ['pen', 'none'],
  ]);
  const move = ir.connections.find((connection) => connection.response);
  move.response.when = ir.actions.find((item) => item.name === 'disable').fn;
  assert.throws(() => lowerReference(ir), /input response/);
  move.scope = 'global';
  assert.throws(() => lowerReference(ir), /global input/);
});

test('reference view removal clears input once and a retired listener cannot claim a replacement', (t) => {
  const ir = flutterTransactionProbe(),
    { source } = ir;
  const zero = { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } };
  ir.connections = [{ event: 'pointer.down', fn: 'mark', source }];
  ir.unmounted = ['clear'];
  ir.behaviors.push({
    binding: { id: 'clear', name: 'clear', type: 'unit', source },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [
      { kind: 'set', target: 'marker', value: zero, source },
      { kind: 'emit', target: 'first', value: { kind: 'state', id: 'marker' }, source },
    ],
  });
  const released = [];
  const root = lowerReference(ir)({ listeners: { first: (value) => released.push(value) } });
  t.after(root.dispose);
  const early = root.dispatch;
  early('pointer.down');
  root.hide();
  assert.equal(root.handle.marker, 7);
  assert.deepEqual(early('pointer.down'), { status: 'detached' });
  root.show();
  assert.equal(root.dispatch, early);
  root.detach();
  root.detach();
  assert.equal(root.handle.marker, 0);
  assert.deepEqual(released, [0]);
  root.attach();
  assert.deepEqual(early('pointer.down'), { status: 'detached' });
  assert.equal(root.handle.marker, 0);
  root.dispatch('pointer.down');
  assert.equal(root.handle.marker, 7);
  root.dispose();
  root.dispose();
  assert.deepEqual(released, [0, 0]);
  assert.deepEqual(early('pointer.down'), { status: 'disposed' });
});

test('reference withdrawal drops queued native input but retains an instance action', async (t) => {
  const ir = flutterTransactionProbe();
  ir.connections = [{ event: 'press.commit', fn: 'mark', source: ir.source }];
  let delivery, independent;
  const root = lowerReference(ir)({
    listeners: {
      first() {
        const old = root.dispatch;
        root.detach();
        root.attach();
        delivery = old('press.commit').actions[0];
        independent = root.handle.queuedFailure();
      },
    },
  });
  t.after(root.dispose);
  assert.deepEqual(root.handle.run(1, false), { status: 'committed', value: 3 });
  assert.equal(delivery.status, 'queued');
  assert.deepEqual(await delivery.completion, { status: 'detached' });
  assert.equal((await independent.completion).status, 'failed');
  assert.equal(root.handle.marker, 0);
  root.dispatch('press.commit');
  assert.equal(root.handle.marker, 7);
});

test('reference retains instance tasks across presence withdrawal and closes each view task group', async (t) => {
  const pending = [];
  const root = lowerReference(flutterViewTaskProbe())({
    context: { environmentKey: 3 },
    externs: {
      read: (label, signal) => new Promise((resolve) => pending.push({ label, signal, resolve })),
    },
  });
  t.after(root.dispose);
  const h = root.handle;
  assert.equal(h.createdCount, 1);
  h.begin('early', false);
  h.begin('queued', false);
  h.beginInstance('retained');
  pending[0].resolve('already returned');
  root.updateProps({ present: false });
  root.detach();
  root.attach();
  assert.equal(h.endedCount, 1);
  h.begin('while absent', false);
  assert.deepEqual(
    pending.map(({ label, signal }) => [label, signal.aborted]),
    [
      ['first:early', true],
      ['instance:retained', false],
    ]
  );
  root.updateProps({ present: true });
  h.begin('fresh', false);
  pending[1].resolve('retained');
  await tick();
  assert.deepEqual(
    [h.value, h.instanceValue, h.createdCount, h.endedCount],
    ['', 'retained', 1, 1]
  );
  assert.deepEqual(
    pending.map(({ label }) => label),
    ['first:early', 'instance:retained', 'first:fresh']
  );
  pending[2].resolve('new view');
  await tick();
  assert.equal(h.value, 'new view');
  root.dispose();
  assert.equal(h.endedCount, 2);
  assert.equal(pending[3].signal.aborted, true);
  pending[3].resolve('late');
  await tick();
  assert.equal(h.value, 'new view');
});

test('reference declines unsupported semantics and realized input instead of borrowing production lowering', () => {
  const composite = flutterTransactionProbe();
  composite.components = [{ ...composite, components: undefined }];
  assert.throws(() => lowerReference(composite), ReferenceUnsupported);
  const realized = flutterTransactionProbe();
  realized.behaviors = realized.behaviors.map((fn) =>
    fn.binding.id === 'run'
      ? { ...fn, body: [{ kind: 'commit', fields: [], effects: [], source: realized.source }] }
      : fn
  );
  assert.throws(() => lowerReference(realized), /expected semantic HIR/);
  const timed = flutterViewTaskProbe();
  timed.behaviors.find((fn) => fn.binding.id === 'zeroDuration').body[0].value.value.bits =
    '3ff0000000000000';
  assert.throws(() => lowerReference(timed), /timed host presence/);
});

test('reference lowers authored typed returns and retains the pre-publication result after delivery failure', async () => {
  const ir = returnedValues(),
    delivered = [],
    error = new Error('listener failed');
  let handle, receipt;
  const instance = lowerReference(ir)({
    listeners: {
      changed(value) {
        delivered.push([value, handle.current]);
        receipt = handle.snapshot(true);
        throw error;
      },
    },
  });
  handle = instance.handle;
  assert.deepEqual(handle.increment(2), { status: 'committed', value: 2 });
  assert.deepEqual(handle.snapshot(false), {
    status: 'committed',
    value: { total: 2, label: 'brief' },
  });
  const result = handle.announce(3);
  assert.equal(result.status, 'effect-failed');
  assert.equal(result.value, 5);
  assert.deepEqual(result.errors, [error]);
  assert.deepEqual(delivered, [[2, 5]]);
  assert.equal(receipt.status, 'queued');
  assert.deepEqual(await receipt.completion, {
    status: 'committed',
    value: { total: 5, label: 'detailed' },
  });
  assert.equal(Object.isFrozen((await receipt.completion).value), true);
  assert.equal(handle.abort().status, 'failed');
  assert.equal(handle.current, 5);
  instance.dispose();
});

test('reference rolls back a failed queued numeric action without losing the preceding commit', async (t) => {
  const ir = returnedValues(),
    events = [];
  let increment, abort;
  const instance = lowerReference(ir)({
    listeners: {
      changed(old) {
        events.push([old, instance.handle.current]);
        if (events.length !== 1) return;
        increment = instance.handle.increment(10);
        abort = instance.handle.abort();
      },
    },
  });
  t.after(instance.dispose);
  const { handle } = instance;
  assert.deepEqual(handle.increment(1), { status: 'committed', value: 1 });
  assert.deepEqual(handle.announce(2), { status: 'committed', value: 3 });
  assert.equal(increment.status, 'queued');
  assert.equal(abort.status, 'queued');
  assert.deepEqual(await increment.completion, { status: 'committed', value: 13 });
  const failed = await abort.completion;
  assert.deepEqual(failed, { status: 'failed', reason: 'aborted', source: ir.source });
  assert.equal(Object.hasOwn(failed, 'value'), false);
  assert.equal(handle.current, 13);
  assert.deepEqual(events, [[1, 3]]);
});

test('reference executes the scalar public module independently of native emitters', () => {
  const instance = lowerReference(scalarPublicValues())();
  const handle = instance.handle;
  assert.equal(handle.current, 0);
  assert.deepEqual(handle.increment(2), { status: 'committed', value: 2 });
  assert.equal(handle.current, 2);
  instance.dispose();
  assert.deepEqual(handle.increment(1), { status: 'disposed' });
});
