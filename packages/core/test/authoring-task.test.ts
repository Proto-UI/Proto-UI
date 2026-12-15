import { describe, expect, it } from 'vitest';
import {
  createTaskGroup,
  declareExtern,
  delay,
  type TaskContext,
  type TaskExtern,
  type TaskExternDecl,
  type TaskHost,
  type TaskOutcome,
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
        get<T>(_handle: ReadHandle<T>): ReadValue<T> {
          return state.value as ReadValue<T>;
        },
        set<V>(_handle: StateHandle<V>, value: V) {
          next = String(value);
        },
        commit() {
          state.value = next;
          events.push(`commit:${next}`);
        },
        discard() {
          events.push('discard');
        },
      };
    },
    now() {
      return 100;
    },
    bind<A extends readonly unknown[], R>(
      _command: TaskExtern<A, R>,
      _declaration: TaskExternDecl
    ) {
      return (signal: AbortSignal, ...args: A) =>
        new Promise<R>((resolve, reject) => {
          const key = String(args[0]);
          const abort = () => reject(signal.reason);
          signal.addEventListener('abort', abort, { once: true });
          pending.set(key, (value) => {
            signal.removeEventListener('abort', abort);
            resolve(value as R);
          });
        });
    },
    report(error) {
      events.push(`reported:${String(error)}`);
    },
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
  return Promise.resolve()
    .then(() => undefined)
    .then(() => undefined);
}

function viewLoadGroup(host: TaskHost) {
  return createTaskGroup(
    host,
    'view-load',
    { policy: 'serial' },
    taskOperators.body(
      (execution: TaskExecution) =>
        function* (task: TaskContext, key: string): Generator<TaskYield, string, unknown> {
          task.set(state, key);
          const loaded = yield taskOperators.suspend(execution, task.await(load, key));
          task.set(state, loaded as string);
          return loaded as string;
        }
    ),
    'view'
  );
}

describe('owned task scheduler contract', () => {
  it('keeps public Promise observers outside the resumed writable segment', async () => {
    const { host, state: value, events, pending } = harness();
    const group = createTaskGroup(
      host,
      'observer-order',
      { policy: 'latest' },
      taskOperators.body(
        (execution: TaskExecution) =>
          function* (task: TaskContext): Generator<TaskYield, string, unknown> {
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
          }
      )
    );

    group.start((commit) => commit(), []);
    expect(value.value).toBe('before');
    pending.get('alpha')!('after');
    await flushMicrotasks();
    expect(value.value).toBe('after');
    expect(events).toEqual(['commit:before', 'commit:after', 'observer', 'observer-no-turn']);
  });

  it.each(['bind throw', 'implementation throw', 'Promise rejection'])(
    'catches a %s at await in a fresh turn with the preceding write committed',
    async (failure) => {
      const { host, state: value, events } = harness();
      const outcomes: TaskOutcome<unknown>[] = [];
      const enqueue = host.enqueue;
      host.enqueue = (enter) =>
        enqueue((release) => {
          events.push('turn');
          enter(release);
        });
      host.bind = () => {
        events.push('bind');
        if (failure === 'bind throw') throw false;
        return () => {
          if (failure === 'implementation throw') throw false;
          return Promise.reject(false);
        };
      };
      const group = createTaskGroup(
        host,
        'caught-failure',
        { policy: 'latest' },
        taskOperators.body(
          (execution: TaskExecution) =>
            function* (task: TaskContext): Generator<TaskYield, unknown, unknown> {
              task.set(state, 'before');
              try {
                return yield taskOperators.suspend(execution, task.await(load, 'alpha'));
              } catch (error) {
                task.set(state, `${task.get(state)}:caught`);
                return error;
              }
            }
        )
      );

      group.start(
        (commit) => commit(),
        [],
        (outcome) => outcomes.push(outcome)
      );
      await flushMicrotasks();
      expect(events).toEqual(['turn', 'commit:before', 'bind', 'turn', 'commit:before:caught']);
      expect(value.value).toBe('before:caught');
      expect(outcomes).toEqual([{ status: 'completed', value: false }]);
    }
  );

  it('discards and releases only once when the generator catches a missing view and returns', async () => {
    const { host, state: value, events } = harness();
    const outcomes: TaskOutcome<string>[] = [];
    const enqueue = host.enqueue;
    let releases = 0;
    host.enqueue = (enter) =>
      enqueue((release) =>
        enter(() => {
          releases++;
          release();
        })
      );
    const group = createTaskGroup(
      host,
      'missing-view',
      { policy: 'latest' },
      taskOperators.body(
        (execution: TaskExecution) =>
          function* (task: TaskContext): Generator<TaskYield, string, unknown> {
            task.set(state, 'unpublished');
            try {
              yield taskOperators.suspend(execution, task.await(delay, -1));
            } catch {
              events.push('caught');
              return 'recovered';
            }
            return 'unexpected';
          }
      )
    );

    group.start(
      (commit) => commit(),
      [],
      (outcome) => outcomes.push(outcome)
    );
    await flushMicrotasks();
    expect(events).toEqual(['discard', 'caught']);
    expect(value.value).toBe('idle');
    expect(releases).toBe(1);
    expect(outcomes).toEqual([{ status: 'owner-ended' }]);
  });

  it('skips the implementation when binding ends the owning view', async () => {
    const { host, events } = harness();
    const view = new AbortController();
    const outcomes: TaskOutcome<string>[] = [];
    host.bind = () => {
      events.push('bind');
      view.abort();
      return () => {
        events.push('invoked');
        throw new Error('invoked after view ended');
      };
    };
    const group = viewLoadGroup(host);
    group.bindView(view.signal);
    group.start(
      (commit) => commit(),
      ['first'],
      (outcome) => outcomes.push(outcome)
    );
    await flushMicrotasks();
    expect(events).toEqual(['commit:first', 'bind']);
    expect(outcomes).toEqual([{ status: 'owner-ended' }]);
  });

  it('retires active and queued serial jobs before a ready completion can resume', async () => {
    const { host, events, pending } = harness();
    const view = new AbortController();
    const group = viewLoadGroup(host);
    const settled: string[] = [];
    group.bindView(view.signal);
    for (const key of ['first', 'second']) {
      group.start(
        (commit) => commit(),
        [key],
        (outcome) => settled.push(`${key}:${outcome.status}`)
      );
    }
    pending.get('first')!('stale');
    view.abort();
    await flushMicrotasks();
    expect(settled.sort()).toEqual(['first:owner-ended', 'second:owner-ended']);
    expect(pending.has('second')).toBe(false);
    expect(events).toEqual(['commit:first']);
  });

  it('keeps an independent instance request alive when a parallel sibling acquires a view', async () => {
    const { host, pending, state: value, events } = harness();
    const outcomes: TaskOutcome<string>[] = [];
    const group = createTaskGroup(
      host,
      'mixed',
      { policy: 'parallel' },
      taskOperators.body(
        (execution: TaskExecution) =>
          function* (task: TaskContext, key: string): Generator<TaskYield, string, unknown> {
            const result = key === 'load' ? task.await(load, key) : task.await(delay, -1);
            const data = yield taskOperators.suspend(execution, result);
            if (typeof data === 'string') task.set(state, data);
            return key;
          }
      )
    );
    group.start(
      (effect) => effect(),
      ['load'],
      (outcome) => outcomes.push(outcome)
    );
    const view = new AbortController();
    group.bindView(view.signal);
    group.start(
      (effect) => effect(),
      ['delay'],
      (outcome) => outcomes.push(outcome)
    );
    view.abort();
    pending.get('load')!('published');
    await flushMicrotasks();
    expect(outcomes).toEqual([{ status: 'owner-ended' }, { status: 'completed', value: 'load' }]);
    expect(value.value).toBe('published');
    expect(events).toEqual(['commit:idle', 'commit:idle', 'commit:published']);
  });

  it('treats invalid delay as an owned synchronous result', async () => {
    const { host, state: value, events } = harness();
    const view = new AbortController();
    const group = createTaskGroup(
      host,
      'invalid-delay',
      { policy: 'latest' },
      taskOperators.body(
        (execution: TaskExecution) =>
          function* (task: TaskContext): Generator<TaskYield, unknown, unknown> {
            const result = task.await(delay, -1);
            const delayed = yield taskOperators.suspend(execution, result);
            task.set(state, (delayed as { kind: string; error?: string }).error ?? 'unexpected');
            return delayed;
          }
      )
    );

    group.bindView(view.signal);
    group.start((commit) => commit(), []);
    await flushMicrotasks();
    expect(value.value).toBe('invalid-duration');
    expect(events).toEqual(['commit:idle', 'commit:invalid-duration']);
  });

  it('starts the next serial invocation only after the prior one completes', async () => {
    const { host, state: value, events, pending } = harness();
    const group = createTaskGroup(
      host,
      'serial',
      { policy: 'serial' },
      taskOperators.body(
        (execution: TaskExecution) =>
          function* (task: TaskContext, key: string): Generator<TaskYield, string, unknown> {
            const result = task.await(load, key);
            const loaded = yield taskOperators.suspend(execution, result);
            task.set(state, loaded as string);
            return loaded as string;
          }
      )
    );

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
