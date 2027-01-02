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
  failAfterAttach = false;
  fireDuringRemoval?: unknown;
  readonly attachmentError = new Error('attachment failed');
  readonly removalError = new Error('removal failed');

  constructor(failAttachAt?: number, failRemove = false) {
    this.failAttachAt = failAttachAt;
    this.failRemove = failRemove;
  }

  addEventListener(_type: string, callback: (event: unknown) => void): void {
    this.addCalls += 1;
    const fails = this.failAttachAt === this.addCalls;
    if (fails && !this.failAfterAttach) throw this.attachmentError;
    this.listeners.push(callback);
    if (fails) throw this.attachmentError;
  }

  removeEventListener(_type: string, callback: (event: unknown) => void): void {
    this.removeCalls += 1;
    if (this.fireDuringRemoval !== undefined) this.fire(this.fireDuringRemoval);
    if (this.failRemove) throw this.removalError;
    this.listeners = this.listeners.filter((entry) => entry !== callback);
  }

  fire(event: unknown): void {
    for (const callback of [...this.listeners]) callback(event);
  }
}

const eventTypes = ['press.commit', 'key.down', 'pointer.move', 'host:click'] as const;

function register(kernel: EventKernel, count: number): string[] {
  return eventTypes.slice(0, count).map((type) => kernel.on('root', type));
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
          // A throwing addEventListener may already have attached; removing the
          // attempted callback is safe even in this before-attach failure case.
          expect(target.removeCalls).toBe(failedAt);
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

  it('rolls back an add that throws after attaching, before reentrant host delivery', () => {
    for (const failRemove of [false, true]) {
      const kernel = new EventKernel();
      const existing = kernel.on('root', 'press.commit');
      const target = new ScriptedTarget();
      const calls: DispatchCall[] = [];
      const dispatch = dispatchRecorder(calls);
      const getTarget = () => target as unknown as EventTarget;
      kernel.bindAll(dispatch, getTarget);
      const ids = [kernel.on('root', 'key.down'), kernel.on('root', 'pointer.move')];
      target.failAttachAt = 3;
      target.failAfterAttach = true;
      target.failRemove = failRemove;
      const duringCleanup = { type: 'press.commit' };
      target.fireDuringRemoval = duringCleanup;

      let observed: unknown;
      try {
        kernel.bindAll(dispatch, getTarget);
      } catch (error) {
        observed = error;
      }
      expect(observed).toBe(target.attachmentError);
      expect(kernel.snapshot().map(({ id, bound }) => [id, bound])).toEqual([
        [existing, true],
        [ids[0], false],
        [ids[1], false],
      ]);
      expect(target.removeCalls).toBe(2);
      expect(target.listeners).toHaveLength(failRemove ? 3 : 1);
      expect(calls.map((call) => call.id)).toEqual([existing, existing]);
      expect(calls.every((call) => call.event === duringCleanup)).toBe(true);

      calls.length = 0;
      target.fireDuringRemoval = undefined;
      const sample = { sample: 'same event' };
      target.fire(sample);
      expect(calls.map((call) => call.id)).toEqual([existing]);
      target.failAttachAt = undefined;
      calls.length = 0;
      kernel.bindAll(dispatch, getTarget);
      target.fire(sample);
      expect(calls.map((call) => call.id)).toEqual([existing, ...ids]);
      expect(calls.every((call) => call.event === sample)).toBe(true);
    }
  });

  it('retires the selected registration even when host removal throws', () => {
    for (const latest of [false, true]) {
      const kernel = new EventKernel();
      const options = { capture: true, passive: false };
      const first = kernel.on('global', 'host:click', options);
      const second = kernel.on('global', 'host:click', options);
      const [retired, kept] = latest ? [second, first] : [first, second];
      const target = new ScriptedTarget();
      const calls: DispatchCall[] = [];
      const dispatch = dispatchRecorder(calls);
      const getTarget = () => target as unknown as EventTarget;
      kernel.bindAll(dispatch, getTarget);
      target.failRemove = true;
      const sample = { type: 'host:click' };
      target.fireDuringRemoval = sample;

      let observed: unknown;
      try {
        if (latest) kernel.offLatest('global', 'host:click', { passive: false, capture: true });
        else kernel.offById(first);
      } catch (error) {
        observed = error;
      }
      expect(observed).toBe(target.removalError);
      expect(kernel.snapshot().map(({ id, bound }) => [id, bound])).toEqual([[kept, true]]);
      expect(kernel.offById(retired)).toBe(false);
      expect(calls.map((call) => call.id)).toEqual([kept]);

      target.fireDuringRemoval = undefined;
      calls.length = 0;
      kernel.bindAll(dispatch, getTarget);
      expect(target.addCalls).toBe(2);
      target.fire(sample);
      expect(calls.map((call) => call.id)).toEqual([kept]);
      expect(calls[0]?.event).toBe(sample);

      target.failRemove = false;
      kernel.cleanupAll();
      expect(kernel.hasAnyAtAll()).toBe(false);
      calls.length = 0;
      target.fire(sample);
      expect(calls).toEqual([]);
    }
  });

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
