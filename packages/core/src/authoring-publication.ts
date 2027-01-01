import type { StateEvent } from '@proto.ui/types';
import { isCoreHandle } from './handle.ts';
import type { ReadHandle } from './authoring-types.ts';

export type Effect = () => void;
export type Changes = Map<object, unknown>;
export type Outcome =
  | { status: 'disposed' }
  | { status: 'committed'; value: unknown }
  | { status: 'effect-failed'; value: unknown; errors: readonly unknown[] };
export type Dispatch = Outcome | { status: 'queued'; completion: Promise<Outcome> };

// Synchronous actions drain immediately. A native await continuation holds its
// turn only across the promise handoff, never across the host operation.
export function createQueue() {
  type Job = (release: Effect) => void;
  const pending: Job[] = [];
  const reserved: Job[] = [];
  let cursor = 0;
  let active = false;
  let draining = false;
  function release() {
    active = false;
    if (!draining) drain();
  }
  function take(): Job | undefined {
    if (reserved.length > 0) return reserved.shift();
    if (cursor < pending.length) return pending[cursor++];
    return undefined;
  }
  function drain() {
    if (draining || active) return;
    draining = true;
    try {
      while (!active) {
        const job = take();
        if (!job) break;
        active = true;
        job(release);
      }
    } finally {
      if (cursor === pending.length) {
        pending.length = 0;
        cursor = 0;
      }
      draining = false;
    }
  }
  function enqueue(enter: Job) {
    pending.push(enter);
    drain();
  }
  // Publication-time observer reservations run before actions queued by effects.
  function reserve(next: () => Outcome) {
    reserved.push((done) => {
      try {
        observeDelivery(next());
      } finally {
        done();
      }
    });
    drain();
  }
  function dispatch(next: () => Outcome): Dispatch {
    if (!active) {
      active = true;
      try {
        return next();
      } finally {
        release();
      }
    }
    return {
      status: 'queued',
      completion: new Promise<Outcome>((resolve, reject) => {
        enqueue((done) => {
          try {
            resolve(next());
          } catch (error) {
            reject(error);
          } finally {
            done();
          }
        });
      }),
    };
  }
  return { dispatch, enqueue, reserve, isActive: () => active };
}

export function deliver(effects: readonly Effect[], value?: unknown): Outcome {
  let errors: unknown[] | undefined;
  for (const effect of effects) {
    try {
      effect();
    } catch (error) {
      (errors ??= []).push(error);
    }
  }
  return errors ? { status: 'effect-failed', value, errors } : { status: 'committed', value };
}

// 只解开本层生成的包装，订阅者自己抛出的 AggregateError 也要保持身份。
class DeliveryError extends AggregateError {}

export function throwLegacyDeliveryError(errors: readonly unknown[]): never {
  if (errors.length !== 1) throw new DeliveryError(errors, 'Post-commit delivery failed.');
  let cause = errors[0];
  while (cause instanceof DeliveryError && cause.errors.length === 1) cause = cause.errors[0];
  throw cause;
}

export function observeDelivery(result: Dispatch) {
  if (result.status === 'queued') {
    void result.completion.then(observeDelivery).catch((reason) => {
      queueMicrotask(() => {
        throw reason;
      });
    });
  } else if (result.status === 'effect-failed') {
    throw new DeliveryError(result.errors, 'Post-commit delivery failed.');
  }
}

// Commit equivalence differs from authored equals for NaN and signed zero.
export function unchanged(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b) || isCoreHandle(a) || isCoreHandle(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) => Object.hasOwn(b, key) && unchanged(Reflect.get(a, key), Reflect.get(b, key))
    )
  );
}

type Subscriber = (event: StateEvent<unknown>) => void;
export function createProjection(handle: ReadHandle<unknown>) {
  const listeners = new Set<Subscriber>();
  let current: unknown;
  return {
    handle,
    value: {
      get: () => current,
      subscribe(fn: Subscriber) {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
      unsubscribe(off: () => void) {
        off();
      },
    },
    publish(next: unknown, initial: boolean, effects: Effect[]) {
      const prev = current;
      current = next;
      if (initial || !listeners.size || unchanged(next, prev)) return;
      for (const fn of listeners)
        effects.push(() => {
          if (listeners.has(fn)) fn({ type: 'next', next, prev });
        });
    },
    disconnect(effects: Effect[]) {
      for (const fn of listeners) effects.push(() => fn({ type: 'disconnect', reason: 'unmount' }));
      listeners.clear();
    },
  };
}
