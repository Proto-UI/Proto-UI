import assert from 'node:assert/strict';
import test from 'node:test';
import { createReferenceDomain, createReferenceFactory } from './reference/execute.mjs';

const mount = (domain, overrides) =>
  createReferenceFactory({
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
    ...overrides,
  })({ domain });

for (const disposing of [false, true]) {
  const turn = disposing ? 'dispose' : 'submit';
  test(`reference ${turn} preserves the initiating error when queued work fails too`, () => {
    const domain = createReferenceDomain();
    const queued = new Error('sibling refresh');
    const initial = new Error('owner');
    const sibling = mount(domain, {
      *present({ props }) {
        if (props.get('bad')) throw queued;
        return true;
      },
    });
    const fail = {
      *invoke() {
        sibling.updateProps({ bad: true });
        throw initial;
      },
    };
    const owner = mount(
      domain,
      disposing ? { unmounted: [fail] } : { actions: [{ name: 'run', fn: fail }] }
    );
    assert.throws(
      () => (disposing ? owner.dispose() : owner.handle.run()),
      (failure) => {
        assert.ok(failure instanceof AggregateError);
        assert.equal(failure.errors.length, 2);
        const [first, second] = failure.errors;
        if (disposing) {
          assert.ok(first instanceof AggregateError);
          assert.equal(first.errors.length, 1);
          assert.equal(first.errors[0], initial);
        } else {
          assert.equal(first, initial);
        }
        assert.equal(second, queued);
        return true;
      }
    );
    assert.equal(domain.busy, false);
    assert.equal(domain.queue.length, 0);
    sibling.updateProps({ bad: false });
    owner.dispose();
    sibling.dispose();
  });
}
