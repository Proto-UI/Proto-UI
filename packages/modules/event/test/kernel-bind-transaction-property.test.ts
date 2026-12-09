import { describe, expect, it } from 'vitest';

import { EventKernel } from '../src/kernel';
import type { EventDispatch } from '../src/types';

type DispatchCall = { id: string; event: unknown; type: string };

class ScriptedTarget {
  listeners: Array<(event: unknown) => void> = [];
  addCalls = 0;
  removeCalls = 0;
  failAttachAt: number | undefined;
  failRemove = false;
  readonly attachmentError = new Error('attachment failed');

  constructor(failAttachAt?: number, failRemove = false) {
    this.failAttachAt = failAttachAt;
    this.failRemove = failRemove;
  }

  addEventListener(_type: string, callback: (event: unknown) => void): void {
    this.addCalls += 1;
    if (this.failAttachAt === this.addCalls) throw this.attachmentError;
    this.listeners.push(callback);
  }

  removeEventListener(_type: string, callback: (event: unknown) => void): void {
    this.removeCalls += 1;
    if (this.failRemove) throw new Error('removal failed');
    this.listeners = this.listeners.filter((entry) => entry !== callback);
  }

  fire(event: unknown): void {
    for (const callback of [...this.listeners]) callback(event);
  }
}

const eventTypes = ['press.commit', 'key.down', 'pointer.move', 'click'] as const;

function register(kernel: EventKernel, count: number): string[] {
  return eventTypes.slice(0, count).map((type) => kernel.on('root', type as any));
}

function dispatchRecorder(calls: DispatchCall[]): EventDispatch {
  return (id, event, type) => {
    calls.push({ id, event, type: String(type) });
  };
}

describe('EventKernel.bindAll transactional attachment property', () => {
  for (let count = 1; count <= eventTypes.length; count += 1) {
    for (let failedAt = 1; failedAt <= count; failedAt += 1) {
      for (const failRemove of [false, true]) {
        it(`rolls back ${count} registrations when attachment ${failedAt} fails and removal ${
          failRemove ? 'throws' : 'succeeds'
        }`, () => {
          const kernel = new EventKernel();
          const ids = register(kernel, count);
          const target = new ScriptedTarget(failedAt, failRemove);
          const calls: DispatchCall[] = [];
          const dispatch = dispatchRecorder(calls);
          const getTarget = () => target as unknown as EventTarget;

          let caught: unknown;
          try {
            kernel.bindAll(dispatch, getTarget);
          } catch (error) {
            caught = error;
          }

          expect(caught).toBe(target.attachmentError);
          expect(kernel.snapshot().every((entry) => entry.bound === false)).toBe(true);
          expect(target.removeCalls).toBe(failedAt - 1);
          expect(target.listeners).toHaveLength(failRemove ? failedAt - 1 : 0);

          target.fire({ type: 'press.commit' });
          expect(calls).toEqual([]);

          target.failAttachAt = undefined;
          kernel.bindAll(dispatch, getTarget);
          target.fire({ type: 'press.commit' });
          expect(calls.map((call) => call.id)).toEqual(ids);
          expect(target.listeners).toHaveLength((failRemove ? failedAt - 1 : 0) + count);
        });
      }
    }
  }

  it('binds each registration once and unbinds idempotently', () => {
    const kernel = new EventKernel();
    const ids = register(kernel, eventTypes.length);
    const target = new ScriptedTarget();
    const calls: DispatchCall[] = [];
    const dispatch = dispatchRecorder(calls);
    const getTarget = () => target as unknown as EventTarget;

    kernel.bindAll(dispatch, getTarget);
    kernel.bindAll(dispatch, getTarget);
    target.fire({ type: 'press.commit' });
    expect(calls.map((call) => call.id)).toEqual(ids);

    kernel.unbindAll();
    kernel.unbindAll();
    target.fire({ type: 'press.commit' });
    expect(calls).toHaveLength(ids.length);
    expect(target.listeners).toHaveLength(0);
  });
});
