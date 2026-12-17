import assert from 'node:assert/strict';
import test from 'node:test';
import { createReferenceFactory } from './reference/execute.mjs';

const model = (parts) => ({
  props: [],
  optional: new Map(),
  required: [],
  fields: [],
  observers: [],
  children: [],
  created: [],
  unmounted: [],
  actions: [],
  projections: [],
  provides: new Map(),
  ...parts,
});

test('a post-commit child cleanup error does not strand the next serial invocation', () => {
  const failure = new Error('old child cleanup failed');
  const invocations = [];
  const visibleAtCleanup = [];
  const child = model({
    unmounted: [
      {
        *invoke({ props }) {
          if (props.get('epoch') === 'old') {
            visibleAtCleanup.push(
              owner.handle.epoch,
              Boolean(owner.child('new')),
              owner.child('old')
            );
            throw failure;
          }
        },
      },
    ],
  });
  const epoch = function* ({ fields }, { tx }) {
    return tx.writes.get('epoch') ?? fields.get('epoch');
  };
  const mount = createReferenceFactory(
    model({
      fields: [
        {
          id: 'epoch',
          *init() {
            return 'old';
          },
        },
      ],
      children: [{ model: child, key: epoch, inputs: [['epoch', epoch]] }],
      projections: [{ name: 'epoch', fn: epoch }],
      actions: [
        {
          name: 'startBoth',
          fn: {
            *invoke({ start }, { tx }) {
              tx.effects.push(() => {
                start('change', ['new']);
                start('change', ['last']);
              });
            },
          },
        },
      ],
      tasks: new Map([
        [
          'change',
          {
            policy: 'serial',
            *invoke(_, { tx }, [next]) {
              invocations.push(next);
              tx.writes.set('epoch', next);
            },
          },
        ],
      ]),
    })
  );
  const owner = mount();
  const old = owner.child('old');
  assert.ok(old);
  assert.throws(
    () => owner.handle.startBoth(),
    (error) =>
      error instanceof AggregateError && error.errors.length === 1 && error.errors[0] === failure
  );
  assert.equal(owner.child('old'), undefined);
  assert.deepEqual(old.dispatch(), { status: 'disposed' });
  assert.deepEqual(visibleAtCleanup, ['new', true, undefined]);
  // Independent of the queue-drain policy: even a drain that stops at the error
  // must already have reserved the next invocation for when the domain is driven again.
  owner.updateProps({ pulse: true });
  assert.deepEqual(invocations, ['new', 'last']);
  assert.equal(owner.handle.epoch, 'last');
  assert.ok(owner.child('last'));
  owner.dispose();
});
