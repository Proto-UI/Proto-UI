import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ActionFailure,
  DisposedInstanceError,
  PublishedInputs,
  actionValue,
  committed,
  dispatchAction,
  dispatchViewCleanup,
  sendSignals,
  sendMethodSignals,
  runSynchronous,
  type ActionDispatch,
  type ActionResult,
} from './actions';

const source = { file: 'action-values.proto.ts', start: 3, end: 9 };

function inputs<T>(value: T): PublishedInputs<T> {
  const owner = new PublishedInputs<T>();
  owner.publish(value);
  return owner;
}

describe('typed action outcomes', () => {
  it('preserves scalar and composite results while unit actions reuse their outcome', () => {
    const owner = inputs(0);
    const number = dispatchAction(owner, () => actionValue(committed, 42));
    expectTypeOf(number).toEqualTypeOf<ActionDispatch<number>>();
    expect(number).toEqual({ status: 'committed', value: 42 });
    const unit = dispatchAction(owner, () => committed);
    expectTypeOf(unit).toEqualTypeOf<ActionDispatch>();
    expect(unit).toBe(committed);
    expect(dispatchAction(owner, () => {})).toBe(committed);
    for (const value of [NaN, -0, 0]) {
      const result = dispatchAction(owner, () => actionValue(committed, value));
      expect(result.status).toBe('committed');
      if (result.status === 'committed') expect(Object.is(result.value, value)).toBe(true);
    }
    const value = Object.freeze({ kind: 'err' as const, reason: 'business outcome' });
    const composite = dispatchViewCleanup(owner, () => actionValue(committed, value));
    if (composite.status !== 'committed') throw new Error('Expected immediate cleanup result.');
    expect(composite.value).toBe(value);
  });

  it('keeps each queued result typed and reads inputs when that invocation starts', async () => {
    const owner = inputs(10);
    const queued: ActionDispatch<number>[] = [];
    const order: string[] = [];
    const outer = dispatchAction(owner, (entry) => {
      order.push('outer');
      queued.push(
        dispatchAction(owner, (current) => {
          order.push('number');
          return actionValue(committed, current * 2);
        })
      );
      owner.publish(12);
      order.push('last effect');
      return actionValue(committed, entry);
    });
    expect(outer).toEqual({ status: 'committed', value: 10 });
    expect(order).toEqual(['outer', 'last effect', 'number']);
    const result = queued[0]!;
    if (result.status !== 'queued') throw new Error('The reentered action ran recursively.');
    expectTypeOf(result.completion).toEqualTypeOf<Promise<ActionResult<number>>>();
    expect(await result.completion).toEqual({ status: 'committed', value: 24 });
  });

  it('retains the committed value when delivery fails and keeps business failure separate', () => {
    const owner = inputs(0);
    const error = new Error('host listener failed');
    let published = 0;
    const result = dispatchAction(owner, () => {
      const value = 7;
      published = value;
      return actionValue(
        sendSignals(owner, () => {
          throw error;
        }),
        value
      );
    });
    expect(published).toBe(7);
    expect(result).toEqual({ status: 'effect-failed', errors: [error], value: 7 });
    if (result.status === 'effect-failed') expectTypeOf(result.value).toEqualTypeOf<number>();
    const failed = dispatchAction<number, number>(owner, () => {
      throw new ActionFailure('declined', source);
    });
    expect(failed).toEqual({ status: 'failed', reason: 'declined', source });
    expect('value' in failed).toBe(false);
  });

  it('stops method delivery on withdrawal without hiding a prior listener error', () => {
    const owner = inputs(1);
    const generation = owner.viewGeneration;
    const current = () => owner.active() && owner.viewGeneration === generation;
    const trace: number[] = [];
    const retire = (value: number) => {
      trace.push(value);
      owner.release();
    };
    expect(
      runSynchronous(
        owner,
        () => actionValue(sendMethodSignals(owner, current, retire, retire), true),
        () => false
      )
    ).toBe(false);
    expect(trace).toEqual([1]);
    owner.publish(2);
    const failure = new Error('listener');
    expect(() =>
      runSynchronous(owner, () =>
        sendMethodSignals(
          owner,
          () => owner.active(),
          () => {
            throw failure;
          },
          retire,
          retire
        )
      )
    ).toThrow(failure);
    expect(trace).toEqual([1, 2]);
  });

  it('checks ownership only for deliveries selected by this segment', () => {
    const owner = inputs(1);
    const seen: number[] = [];
    const last = (input: number) => {
      seen.push(input);
      owner.release();
    };
    expect(sendSignals(owner, undefined, last, undefined)).toBe(committed);
    owner.publish(2);
    const result = sendSignals(owner, last, undefined, last);
    expect(result).toEqual({
      status: 'effect-failed',
      errors: [expect.any(DisposedInstanceError)],
    });
    expect(seen).toEqual([1, 2]);
  });

  it('does not fabricate a value for retired queued calls or swallow implementation defects', async () => {
    const owner = inputs(0);
    const queued: ActionDispatch<number>[] = [];
    const defect = new Error('implementation defect');
    dispatchAction(owner, () => {
      queued.push(
        dispatchAction<number, number>(owner, () => {
          throw defect;
        })
      );
      queued.push(
        dispatchAction(owner, () => {
          owner.release();
          return actionValue(committed, 1);
        })
      );
      queued.push(dispatchAction(owner, () => actionValue(committed, 2)));
    });
    const [broken, retiring, retired] = queued;
    if (
      broken?.status !== 'queued' ||
      retiring?.status !== 'queued' ||
      retired?.status !== 'queued'
    )
      throw new Error('Expected three queued calls.');
    await expect(broken.completion).rejects.toBe(defect);
    expect(await retiring.completion).toEqual({ status: 'committed', value: 1 });
    expect(await retired.completion).toEqual({ status: 'disposed' });
  });
});
