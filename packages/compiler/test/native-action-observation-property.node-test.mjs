import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ActionFailure,
  DisposedInstanceError,
  committed,
  disposed,
  observeNativeActions,
} from '../../modules/base/src/web/actions.ts';

const sourceA = { file: 'a.ts', start: 0, end: 1 };
const effectB = new Error('B');
const outcomes = [
  { name: 'committed', value: committed, error: () => null },
  { name: 'disposed', value: disposed, error: () => new DisposedInstanceError() },
  {
    name: 'failed(A)',
    value: { status: 'failed', reason: 'A', source: sourceA },
    error: () => new ActionFailure('A', sourceA),
  },
  {
    name: 'effect-failed(B)',
    value: { status: 'effect-failed', errors: [effectB] },
    error: () => new AggregateError([effectB], 'Post-commit delivery failed.'),
  },
];

function sequences(values, maxLength) {
  const result = [[]];
  let frontier = [[]];
  for (let length = 1; length <= maxLength; length += 1) {
    frontier = frontier.flatMap((prefix) => values.map((value) => [...prefix, value]));
    result.push(...frontier);
  }
  return result;
}

function expectedErrors(sequence) {
  const errors = [];
  for (const [index, outcome] of sequence.entries()) {
    if (index > 0 && outcome.name === 'disposed') continue;
    const error = outcome.error();
    if (error) errors.push(error);
  }
  return errors;
}

function assertError(actual, expected, label) {
  if (!expected) {
    assert.equal(actual, undefined, label);
    return;
  }
  assert.ok(actual, label);
  if (expected instanceof DisposedInstanceError) {
    assert.ok(actual instanceof DisposedInstanceError, label);
  } else if (expected instanceof ActionFailure) {
    assert.ok(actual instanceof ActionFailure, label);
    assert.equal(actual.reason, expected.reason, label);
    assert.equal(actual.source, expected.source, label);
  } else if (expected instanceof AggregateError) {
    assert.ok(actual instanceof AggregateError, label);
    assert.equal(actual.errors.length, 1, label);
    assert.equal(actual.errors[0], effectB, label);
  } else {
    assert.fail(`unknown expected error: ${String(expected)}`);
  }
}

test('native action observation preserves the first failure and queues later failures in order', () => {
  const originalMicrotask = globalThis.queueMicrotask;
  try {
    for (const sequence of sequences(outcomes, 4)) {
      const queued = [];
      globalThis.queueMicrotask = (callback) => queued.push(callback);
      const expected = expectedErrors(sequence);
      let caught;
      let threw = false;
      try {
        observeNativeActions(...sequence.map((outcome) => outcome.value));
      } catch (error) {
        threw = true;
        caught = error;
      }
      const label = sequence.map((outcome) => outcome.name).join(' -> ') || '<empty>';
      assert.equal(threw, expected.length > 0, `${label}: synchronous throw`);
      assertError(caught, expected[0], `${label}: first error`);
      assert.equal(queued.length, Math.max(0, expected.length - 1), `${label}: queued count`);
      for (let index = 1; index < expected.length; index += 1) {
        let asyncCaught;
        let asyncThrew = false;
        try {
          queued[index - 1]();
        } catch (error) {
          asyncThrew = true;
          asyncCaught = error;
        }
        assert.equal(asyncThrew, true, `${label}: queued ${index} throws`);
        assertError(asyncCaught, expected[index], `${label}: queued ${index}`);
      }
    }
  } finally {
    globalThis.queueMicrotask = originalMicrotask;
  }
});
