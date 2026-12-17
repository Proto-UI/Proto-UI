import assert from 'node:assert/strict';
import test from 'node:test';
import { createReferenceDomain, createReferenceFactory } from './reference/execute.mjs';

function mount(domain, trace, onSchedule) {
  // Feed the actual reference scheduler already-lowered closures. No target serves as the oracle.
  const instantiate = createReferenceFactory({
    props: [{ id: 'value', default: 'initial' }],
    optional: new Map(),
    required: [],
    fields: [],
    observers: [],
    children: [],
    created: [],
    unmounted: [],
    actions: [
      {
        name: 'schedule',
        fn: {
          *invoke({ listeners }, { tx }) {
            tx.effects.push(() => listeners.schedule());
          },
        },
      },
      {
        name: 'mark',
        fn: {
          returnsValue: true,
          *invoke({ props }, _, [label]) {
            trace.push(label);
            return props.get('value');
          },
        },
      },
    ],
    projections: [],
    *present({ props }) {
      const value = props.get('value');
      if (value instanceof Error) throw value;
      return true;
    },
  });
  return instantiate({ domain, listeners: { schedule: onSchedule } });
}

for (const failures of [0, 1, 2]) {
  test(`reference drain settles shared-domain work in order with ${failures} failed jobs`, async () => {
    const domain = createReferenceDomain();
    const trace = [];
    const errors = [new TypeError('first refresh failed'), new Error('second refresh failed')];
    const queued = [];
    const a = mount(domain, trace, () => {
      if (failures) b.updateProps({ value: errors[0] });
      queued.push(b.handle.mark('before valid update'));
      if (failures > 1) b.updateProps({ value: errors[1] });
      b.updateProps({ value: 'updated' });
      queued.push(b.handle.mark('after valid update'));
    });
    const b = mount(domain, trace);
    if (failures === 0) {
      assert.deepEqual(a.handle.schedule(), { status: 'committed' });
    } else {
      assert.throws(
        () => a.handle.schedule(),
        (error) => {
          if (failures === 1) return error === errors[0];
          assert.ok(error instanceof AggregateError);
          assert.equal(error.errors.length, 2);
          assert.equal(error.errors[0], errors[0]);
          assert.equal(error.errors[1], errors[1]);
          return true;
        }
      );
    }
    assert.equal(domain.busy, false);
    assert.equal(domain.queue.length, 0);
    assert.deepEqual(trace, ['before valid update', 'after valid update']);
    assert.deepEqual(
      queued.map(({ status }) => status),
      ['queued', 'queued']
    );
    const pending = Symbol('completion is still pending after drain');
    const settlements = await Promise.all(
      queued.map(({ completion }) => Promise.race([completion, Promise.resolve(pending)]))
    );
    assert.deepEqual(settlements, [
      { status: 'committed', value: 'initial' },
      { status: 'committed', value: 'updated' },
    ]);
    assert.deepEqual(b.handle.mark('next turn'), { status: 'committed', value: 'updated' });
    assert.deepEqual(trace, ['before valid update', 'after valid update', 'next turn']);
    a.dispose();
    b.dispose();
  });
}
