import assert from 'node:assert/strict';
import test from 'node:test';
import { lowerReference, ReferenceUnsupported } from './reference/lower.mjs';
import { flutterTransactionProbe, flutterTaskProbe } from './fixtures/flutter-segment-programs.ts';

const tick = () => new Promise((resolve) => setImmediate(resolve));
function taskInstance(policy) {
  const pending = [],
    events = [];
  const instance = lowerReference(flutterTaskProbe(policy))({
    context: { environment: 1 },
    listeners: { changed: (value) => events.push(value) },
    externs: {
      read: (label, signal) => new Promise((resolve) => pending.push({ label, signal, resolve })),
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
  probe.updateContext({ environment: 8 });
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
  probe.updateContext({ environment: 3 });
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
  assert.equal(h.value, 'b:last-b');
  probe.dispose();
});

test('reference serial delivery failure retains publication but cannot issue another await', async () => {
  const events = [], pending = [];
  const probe = lowerReference(flutterTaskProbe('serial'))({
    context: { environment: 1 },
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
  assert.deepEqual(pending.map(({ label }) => label), ['first:a', 'first:b']);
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
  const viewTask = flutterTaskProbe('latest');
  viewTask.tasks[0].lifetime = 'view';
  assert.throws(() => lowerReference(viewTask), /view-owned/);
});

test('reference lowers authored typed returns and retains the pre-publication result after delivery failure', async () => {
  const { returnedValues } = await import('./fixtures/public-action-values.mjs');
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
