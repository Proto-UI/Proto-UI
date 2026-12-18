import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ReferenceFailure,
  createReferenceDomain,
  createReferenceFactory,
} from './reference/execute.mjs';

const model = (parts) => ({
  props: [],
  optional: new Map(),
  dynamic: new Map(),
  required: [],
  fields: [],
  observers: [],
  children: [],
  provides: new Map(),
  created: [],
  unmounted: [],
  actions: [],
  projections: [],
  ...parts,
});

for (const mountError of [new Error('created failed'), 0, null, undefined]) {
  test(`reference mount preserves initiating error (${String(mountError)}) when rollback cleanup throws`, () => {
    const domain = createReferenceDomain();
    const unmountError = new Error('unmounted failed');
    const mount = createReferenceFactory(
      model({
        created: [
          {
            *invoke() {
              throw mountError;
            },
          },
        ],
        unmounted: [
          {
            *invoke() {
              throw unmountError;
            },
          },
        ],
      })
    );
    assert.throws(
      () => mount({ domain }),
      (failure) => {
        assert.ok(failure instanceof AggregateError);
        assert.equal(failure.message, 'Reference mount and rollback failed');
        assert.equal(failure.errors.length, 2);
        assert.ok(Object.is(failure.errors[0], mountError));
        const rollback = failure.errors[1];
        assert.ok(rollback instanceof AggregateError);
        assert.deepEqual(rollback.errors, [unmountError]);
        return true;
      }
    );
    assert.equal(domain.busy, false);
    assert.equal(domain.queue.length, 0);
  });

  test(`reference mount preserves falsy/object error (${String(mountError)}) when rollback succeeds`, () => {
    const domain = createReferenceDomain();
    let unmounted = 0;
    const mount = createReferenceFactory(
      model({
        created: [
          {
            *invoke() {
              throw mountError;
            },
          },
        ],
        unmounted: [
          {
            *invoke() {
              unmounted++;
            },
          },
        ],
      })
    );
    assert.throws(
      () => mount({ domain }),
      (failure) => Object.is(failure, mountError)
    );
    assert.equal(unmounted, 1);
    assert.equal(domain.busy, false);
    assert.equal(domain.queue.length, 0);
  });
}

test('reference mount preserves both child creation and child cleanup ReferenceFailure outcomes', () => {
  const domain = createReferenceDomain();
  const source = { file: 'mount.proto.ts', start: 1, end: 2 };
  const child = model({
    created: [
      {
        *invoke() {
          throw new ReferenceFailure('child-create-fail', source);
        },
      },
    ],
    unmounted: [
      {
        *invoke() {
          throw new ReferenceFailure('child-unmount-fail', source);
        },
      },
    ],
  });
  const mount = createReferenceFactory(
    model({
      children: [
        {
          model: child,
          key: function* () {
            return 'only';
          },
          inputs: new Map(),
        },
      ],
    })
  );
  assert.throws(
    () => mount({ domain }),
    (failure) => {
      assert.ok(failure instanceof AggregateError);
      assert.equal(failure.message, 'Reference mount and rollback failed');
      const [createdErr, rollbackErr] = failure.errors;
      assert.equal(createdErr.message, 'Reference creation action failed');
      assert.equal(createdErr.result.reason, 'child-create-fail');
      assert.ok(rollbackErr instanceof AggregateError);
      assert.equal(rollbackErr.errors.length, 1);
      assert.equal(rollbackErr.errors[0].message, 'Reference unmount action failed');
      assert.equal(rollbackErr.errors[0].result.reason, 'child-unmount-fail');
      return true;
    }
  );
  assert.equal(domain.busy, false);
  assert.equal(domain.queue.length, 0);
});

test('reference mount guards refresh under domain.busy and preserves both refresh and drain errors', () => {
  const domain = createReferenceDomain();
  const queued = new Error('sibling refresh during mount');
  const initial = new Error('owner present failed');
  const sibling = createReferenceFactory(
    model({
      props: [{ id: 'bad', name: 'bad', default: false }],
      *present({ props }) {
        if (props.get('bad')) throw queued;
        return true;
      },
    })
  )({ domain });
  const mount = createReferenceFactory(
    model({
      *present() {
        sibling.updateProps({ bad: true });
        throw initial;
      },
    })
  );
  assert.throws(
    () => mount({ domain }),
    (failure) => {
      assert.ok(failure instanceof AggregateError);
      assert.equal(failure.message, 'Reference turn and drain failed');
      assert.deepEqual(failure.errors, [initial, queued]);
      return true;
    }
  );
  assert.equal(domain.busy, false);
  assert.equal(domain.queue.length, 0);
  sibling.updateProps({ bad: false });
  sibling.dispose();
});

test('reference mount drains a sibling refresh after the outer mount refresh completes', () => {
  const domain = createReferenceDomain();
  const events = [];
  let outerRefreshActive = false;
  const sibling = createReferenceFactory(
    model({
      props: [{ id: 'bad', name: 'bad', default: false }],
      *present({ props }) {
        if (props.get('bad')) {
          assert.equal(outerRefreshActive, false);
          events.push('sibling-refresh');
          assert.deepEqual(events, [
            'outer-present-start',
            'outer-present-end',
            'sibling-refresh',
          ]);
        }
        return true;
      },
    })
  )({ domain });
  const mount = createReferenceFactory(
    model({
      *present() {
        events.push('outer-present-start');
        outerRefreshActive = true;
        sibling.updateProps({ bad: true });
        outerRefreshActive = false;
        events.push('outer-present-end');
        return true;
      },
      created: [
        {
          *invoke() {
            events.push('outer-created');
          },
        },
      ],
    })
  );

  mount({ domain });

  assert.deepEqual(events, [
    'outer-present-start',
    'outer-present-end',
    'sibling-refresh',
    'outer-created',
  ]);
  sibling.dispose();
});
