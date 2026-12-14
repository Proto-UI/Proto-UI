import assert from 'node:assert/strict';
import test from 'node:test';
import { readBaseline } from './golden/archive.mjs';
import { lowerReference } from './reference/lower.mjs';
import { EXPECTED, SELECTED_SNAPSHOTS } from './reference/semantic-expectations.mjs';

// Execute recorded semantic IR against independent expectations. This does not
// execute the emitted React artifact: native consumer tests own that evidence.
// Use the canonical storage reader so the oracle is independent of storage format.
const golden = readBaseline();

function entry(snapshot, name) {
  const text = golden.get(`${snapshot}/${name}`);
  assert.notEqual(text, undefined, `${snapshot} has no golden ${name}`);
  return text;
}

function componentIR(snapshot) {
  const text = entry(snapshot, 'ir.json.golden');
  const ir = JSON.parse(text);
  assert.equal(ir.version, 6, `${snapshot}: unexpected ComponentIR version`);
  assert.equal(typeof ir.id, 'string', `${snapshot}: ComponentIR has no id`);
  return ir;
}

function assertReactCapture(snapshot) {
  assert.ok(entry(snapshot, 'react.tsx.golden').length > 0, `${snapshot}: empty React capture`);
}

function named(list, name, what) {
  const item = list.find((candidate) => candidate.name === name);
  assert.ok(item, `missing ${what} ${name}`);
  return item;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function deferredExtern() {
  const calls = [];
  return {
    calls,
    load(id, signal) {
      return new Promise((resolve) => calls.push({ id, signal, resolve }));
    },
  };
}

async function settle(calls, id, value) {
  const index = calls.findIndex((call) => call.id === id);
  assert.notEqual(index, -1, `no pending external call for ${id}`);
  const [call] = calls.splice(index, 1);
  call.resolve(value);
  await tick();
}

test('golden semantics: conditional text and press dispatch on a React local counter', (t) => {
  const snapshot = SELECTED_SNAPSHOTS.reactLocalCounter;
  assertReactCapture(snapshot);
  const root = lowerReference(componentIR(snapshot))();
  t.after(() => root.dispose());

  assert.equal(root.text, EXPECTED.localCounterText[0]);
  for (const [index, status] of EXPECTED.localCounterStatuses.entries()) {
    const receipt = root.dispatch('press.commit');
    assert.equal(receipt.status, status);
    assert.equal(root.text, EXPECTED.localCounterText[index + 1]);
  }
});

test('golden semantics: an action updates the projected state it owns', (t) => {
  const snapshot = SELECTED_SNAPSHOTS.backendLocalCounter;
  assertReactCapture(snapshot);
  const ir = componentIR(snapshot);
  const initial = named(ir.props, 'initial', 'prop').id;
  const root = lowerReference(ir)({ props: { [initial]: EXPECTED.backendCounter[0] } });
  t.after(() => root.dispose());

  assert.equal(root.handle.count, EXPECTED.backendCounter[0]);
  for (const expected of EXPECTED.backendCounter.slice(1)) {
    assert.deepEqual(root.handle.increment(), { status: 'committed' });
    assert.equal(root.handle.count, expected);
  }
});

test('golden semantics: keyed children keep identity and state across reorder and removal', async (t) => {
  const snapshot = SELECTED_SNAPSHOTS.keyedTaskIdentity;
  assertReactCapture(snapshot);
  const ir = componentIR(snapshot);
  const first = named(ir.props, 'first', 'prop').id;
  const second = named(ir.props, 'second', 'prop').id;
  const zone = ir.keys.find((key) => key.debugName === 'keyed-item-zone').binding.id;
  const load = ir.externs.find((item) => item.name === 'fixture.load-keyed-item').binding.id;
  const deferred = deferredExtern();
  const root = lowerReference(ir)({
    props: { [first]: 'A', [second]: 'B' },
    context: { [zone]: 'Z1' },
    externs: { [load]: deferred.load },
  });
  t.after(() => root.dispose());

  assert.equal(root.text, EXPECTED.keyed.mount);
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['A', 'B']
  );
  const a = root.child('A');
  const b = root.child('B');
  assert.ok(a, 'A child is mounted');
  assert.ok(b, 'B child is mounted');

  await settle(deferred.calls, 'A', 'a1');
  await settle(deferred.calls, 'B', 'b1');
  assert.equal(root.text, EXPECTED.keyed.answered);
  assert.equal(a.handle.answer, EXPECTED.keyed.answers.A);
  assert.equal(b.handle.answer, EXPECTED.keyed.answers.B);

  root.updateProps({ [first]: 'B', [second]: 'A' });
  assert.equal(root.child('A'), a);
  assert.equal(root.child('B'), b);
  assert.equal(root.text, EXPECTED.keyed.reordered);

  root.updateProps({ [first]: 'C', [second]: 'B' });
  assert.equal(root.child('A'), undefined);
  assert.equal(root.child('B'), b);
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['C']
  );
  assert.equal(root.text, EXPECTED.keyed.removed);

  await settle(deferred.calls, 'C', 'c1');
  assert.equal(root.text, EXPECTED.keyed.answeredC);
  assert.equal(b.handle.answer, EXPECTED.keyed.answers.B);

  root.bindContext({ [zone]: 'Z2' });
  assert.equal(root.text, EXPECTED.keyed.contextual);
});

test('golden semantics: a Context provider reaches the child and updates it live', (t) => {
  const snapshot = SELECTED_SNAPSHOTS.contextRead;
  assertReactCapture(snapshot);
  const ir = componentIR(snapshot);
  const seed = named(ir.props, 'seed', 'prop').id;
  const root = lowerReference(ir)({ props: { [seed]: 'seed' } });
  t.after(() => root.dispose());

  const child = root.child('stable');
  assert.ok(child, 'context reader is mounted');
  assert.equal(root.text, EXPECTED.context.initialText);
  assert.equal(root.handle.value, 'seed');
  assert.equal(child.handle.initial, EXPECTED.context.initial);
  assert.equal(child.handle.current, EXPECTED.context.currentBefore);

  assert.deepEqual(root.handle.select('next'), { status: 'committed' });
  assert.equal(root.child('stable'), child);
  assert.equal(root.text, EXPECTED.context.selectedText);
  assert.equal(root.handle.value, 'next');
  assert.equal(child.handle.initial, EXPECTED.context.initial);
  assert.equal(child.handle.current, EXPECTED.context.currentAfter);
});

test('golden semantics: a serial child task captures Context before awaiting', async (t) => {
  const snapshot = SELECTED_SNAPSHOTS.contextTask;
  assertReactCapture(snapshot);
  const ir = componentIR(snapshot);
  const wait = ir.externs.find((item) => item.name === 'fixture.context-turn').binding.id;
  const deferred = deferredExtern();
  const root = lowerReference(ir)({ externs: { [wait]: deferred.load } });
  t.after(() => root.dispose());

  const child = root.child('stable');
  assert.ok(child, 'task child is mounted');
  assert.equal(root.text, '');

  assert.deepEqual(child.handle.start(), { status: 'committed' });
  assert.deepEqual(child.handle.start(), { status: 'committed' });
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    [EXPECTED.contextTask.queuedCall]
  );

  await settle(deferred.calls, EXPECTED.contextTask.queuedCall, 'turn1');
  assert.equal(child.handle.log, EXPECTED.contextTask.firstLog);
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    [EXPECTED.contextTask.queuedCall]
  );

  assert.deepEqual(root.handle.select('second'), { status: 'committed' });
  await settle(deferred.calls, EXPECTED.contextTask.queuedCall, 'turn2');
  assert.equal(child.handle.log, EXPECTED.contextTask.secondLog);
  assert.equal(root.text, EXPECTED.contextTask.secondLog);
});

test('golden semantics: serial ordering, parallel concurrency and captured Context', async (t) => {
  const snapshot = SELECTED_SNAPSHOTS.taskPolicies;
  assertReactCapture(snapshot);
  const ir = componentIR(snapshot);
  const zone = ir.keys.find((key) => key.debugName === 'policy-zone').binding.id;
  const load = ir.externs.find((item) => item.name === 'fixture.load-keyed-item').binding.id;
  const deferred = deferredExtern();
  const root = lowerReference(ir)({
    context: { [zone]: 'Z' },
    externs: { [load]: deferred.load },
  });
  t.after(() => root.dispose());

  assert.equal(root.handle.orderedLog, '');
  assert.equal(root.handle.parallelLog, '');

  assert.deepEqual(root.handle.queue('a'), { status: 'committed' });
  assert.deepEqual(root.handle.queue('b'), { status: 'committed' });
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['a']
  );
  assert.deepEqual(root.handle.submit('x'), { status: 'committed' });
  assert.deepEqual(root.handle.submit('y'), { status: 'committed' });
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['a', 'x', 'y']
  );

  await settle(deferred.calls, 'a', 'r-a');
  assert.equal(root.handle.orderedLog, 'a@Z>Z=r-a;');
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['x', 'y', 'b']
  );

  await settle(deferred.calls, 'y', 'r-y');
  assert.equal(root.handle.parallelLog, 'y@Z>Z=r-y;');
  await settle(deferred.calls, 'x', 'r-x');
  assert.equal(root.handle.parallelLog, EXPECTED.taskPolicies.parallelLog);

  await settle(deferred.calls, 'b', 'r-b');
  assert.equal(root.handle.orderedLog, EXPECTED.taskPolicies.serialLog);
  assert.equal(root.text, EXPECTED.taskPolicies.textAfterSerial);

  assert.deepEqual(root.handle.queue('d'), { status: 'committed' });
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['d']
  );
  root.updateContext({ [zone]: 'N' });
  await settle(deferred.calls, 'd', 'r-d');
  assert.equal(root.handle.orderedLog, EXPECTED.taskPolicies.serialWithContext);

  assert.deepEqual(root.handle.queue('c'), { status: 'committed' });
  await settle(deferred.calls, 'c', 'r-c');
  assert.equal(root.handle.orderedLog, EXPECTED.taskPolicies.serialFinal);
  assert.equal(root.text, EXPECTED.taskPolicies.textFinal);
});
