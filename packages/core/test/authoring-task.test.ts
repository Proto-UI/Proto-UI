import { describe, expect, it } from 'vitest';
import {
  createTaskGroup,
  declareExtern,
  delay,
  type TaskContext,
  type TaskExtern,
  type TaskExternDecl,
  type TaskHost,
  type TaskSegment,
} from '../src/authoring-task';
import { createHandle } from '../src/handle';
import { taskOperators, type TaskExecution, type TaskYield } from '../src/internal';
import type { ReadHandle, ReadValue, StateHandle } from '../src/authoring-types';

type Harness = {
  host: TaskHost;
  state: { value: string };
  events: string[];
  pending: Map<string, (value: string) => void>;
};

function harness(): Harness {
  const events: string[] = [];
  const pending = new Map<string, (value: string) => void>();
  const state = { value: 'idle' };
  const queue: Array<(release: () => void) => void> = [];
  let busy = false;

  function drain(): void {
    if (busy) return;
    const enter = queue.shift();
    if (!enter) return;
    busy = true;
    let released = false;
    enter(() => {
      if (released) throw new Error('task turn released twice');
      released = true;
      busy = false;
      drain();
    });
  }

  const host: TaskHost = {
    target: 'react',
    enqueue(enter) {
      queue.push(enter);
      drain();
    },
    open(): TaskSegment {
      let next = state.value;
      return {
        get<T>(_handle: ReadHandle<T>): ReadValue<T> { return state.value as ReadValue<T>; },
        set<V>(_handle: StateHandle<V>, value: V) { next = String(value); },
        commit() {
          state.value = next;
          events.push(`commit:${next}`);
        },
        discard() { events.push('discard'); },
      };
    },
    now() { return 100; },
    bind<A extends readonly unknown[], R>(
      _command: TaskExtern<A, R>,
      _declaration: TaskExternDecl,
    ) {
      return (signal: AbortSignal, ...args: A) => new Promise<R>((resolve, reject) => {
        const key = String(args[0]);
        const abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        pending.set(key, (value) => {
          signal.removeEventListener('abort', abort);
          resolve(value as R);
        });
      });
    },
    report(error) { events.push(`reported:${String(error)}`); },
  };
  return { host, state, events, pending };
}

const state = createHandle({}) as StateHandle<string>;
const load = declareExtern<[string], string>({
  name: 'test.load',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react'],
});

function flushMicrotasks(): Promise<void> {
  return Promise.resolve().then(() => undefined).then(() => undefined);
}

describe('owned task scheduler contract', () => {
  it('keeps public Promise observers outside the resumed writable segment', async () => {
    const { host, state: value, events, pending } = harness();
    const group = createTaskGroup(host, 'observer-order', { policy: 'latest' }, taskOperators.body(
      (execution: TaskExecution) => function* (task: TaskContext): Generator<TaskYield, string, unknown> {
        task.set(state, 'before');
        const result = task.await(load, 'alpha');
        result.then(() => {
          events.push('observer');
          try {
            task.set(state, 'observer-write');
          } catch {
            events.push('observer-no-turn');
          }
        });
        const loaded = yield taskOperators.suspend(execution, result);
        task.set(state, loaded as string);
        return loaded as string;
      }));

    group.start((commit) => commit(), []);
    expect(value.value).toBe('before');
    pending.get('alpha')!('after');
    await flushMicrotasks();
    expect(value.value).toBe('after');
    expect(events).toEqual(['commit:before', 'commit:after', 'observer', 'observer-no-turn']);
  });

  it('treats invalid delay as an owned synchronous result', async () => {
    const { host, state: value, events } = harness();
    const view = new AbortController();
    const group = createTaskGroup(host, 'invalid-delay', { policy: 'latest' }, taskOperators.body(
      (execution: TaskExecution) => function* (task: TaskContext): Generator<TaskYield, unknown, unknown> {
        const result = task.await(delay, -1);
        const delayed = yield taskOperators.suspend(execution, result);
        task.set(state, (delayed as { kind: string; error?: string }).error ?? 'unexpected');
        return delayed;
      }));

    group.bindView(view.signal);
    group.start((commit) => commit(), []);
    await flushMicrotasks();
    expect(value.value).toBe('invalid-duration');
    expect(events).toEqual(['commit:idle', 'commit:invalid-duration']);
  });

  it('starts the next serial invocation only after the prior one completes', async () => {
    const { host, state: value, events, pending } = harness();
    const group = createTaskGroup(host, 'serial', { policy: 'serial' }, taskOperators.body(
      (execution: TaskExecution) => function* (task: TaskContext, key: string): Generator<TaskYield, string, unknown> {
        const result = task.await(load, key);
        const loaded = yield taskOperators.suspend(execution, result);
        task.set(state, loaded as string);
        return loaded as string;
      }));

    group.start((commit) => commit(), ['first']);
    group.start((commit) => commit(), ['second']);
    expect(pending.has('first')).toBe(true);
    expect(pending.has('second')).toBe(false);
    pending.get('first')!('one');
    await flushMicrotasks();
    expect(pending.has('second')).toBe(true);
    expect(value.value).toBe('one');
    pending.get('second')!('two');
    await flushMicrotasks();
    expect(value.value).toBe('two');
    expect(events).toEqual(['commit:idle', 'commit:one', 'commit:one', 'commit:two']);
  });
});
