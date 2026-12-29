import { describe, expect, it, vi } from 'vitest';
import {
  bindTaskExtern,
  createTaskGroup,
  declareExtern,
  delay,
  scheduleTaskDelay,
  type TaskContext,
  type TaskExtern,
  type TaskExternDecl,
  type TaskHost,
  type TaskOutcome,
  type TaskSegment,
} from '../src/authoring-task';
import { createHandle } from '../src/handle';
import {
  enterActiveRuntimeDelayContext,
  exitActiveRuntimeDelayContext,
  taskOperators,
  type TaskExecution,
  type TaskYield,
} from '../src/internal';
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

function returningLoadGroup(host: TaskHost) {
  return createTaskGroup<[string], string>(
    host,
    'return-load',
    { policy: 'serial' },
    taskOperators.body(
      () =>
        function* (task: TaskContext, key: string): Generator<TaskYield, Promise<string>, unknown> {
          task.set(state, key);
          return task.await(load, key);
        }
    )
  );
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
  it('holds the serial queue until a returned task command resolves without another commit', async () => {
    const { host, events, pending } = harness();
    const group = returningLoadGroup(host);
    const outcomes: TaskOutcome<string>[] = [];
    for (const key of ['first', 'second']) {
      group.start(
        (commit) => commit(),
        [key],
        (outcome) => outcomes.push(outcome)
      );
    }
    await flushMicrotasks();
    expect(outcomes).toEqual([]);
    expect(events).toEqual(['commit:first']);
    expect(pending.has('second')).toBe(false);

    pending.get('first')!('one');
    await flushMicrotasks();
    expect(outcomes).toEqual([{ status: 'completed', value: 'one' }]);
    pending.get('second')!('two');
    await flushMicrotasks();
    expect(outcomes).toEqual([
      { status: 'completed', value: 'one' },
      { status: 'completed', value: 'two' },
    ]);
    expect(events).toEqual(['commit:first', 'commit:second']);
  });

  it('fails and reports a rejected return exactly once after commit', async () => {
    const { host, events } = harness();
    const outcomes: TaskOutcome<string>[] = [];
    host.bind = () => () => Promise.reject('unavailable');
    returningLoadGroup(host).start(
      (commit) => commit(),
      ['first'],
      (outcome) => outcomes.push(outcome)
    );
    await flushMicrotasks();
    expect(outcomes).toEqual([{ status: 'failed', error: 'unavailable' }]);
    expect(events).toEqual(['commit:first', 'reported:unavailable']);
  });

  it('invokes a returned command after commit and ignores delivery after cancellation', async () => {
    const { host, events } = harness();
    const { promise, resolve } = Promise.withResolvers<string>();
    const outcomes: TaskOutcome<string>[] = [];
    host.bind = bindTaskExtern(load, (signal, key) => {
      events.push(`invoke:${key}`);
      signal.addEventListener('abort', () => events.push('abort'), { once: true });
      return promise;
    });
    const group = returningLoadGroup(host);
    group.start(
      (commit) => commit(),
      ['first'],
      (outcome) => outcomes.push(outcome)
    );
    expect(events).toEqual(['commit:first', 'invoke:first']);
    group.cancel((commit) => commit());
    await flushMicrotasks();
    expect(outcomes).toEqual([{ status: 'cancelled' }]);
    resolve('stale');
    await flushMicrotasks();
    expect(outcomes).toEqual([{ status: 'cancelled' }]);
    expect(events).toEqual(['commit:first', 'invoke:first', 'abort']);
  });

  it('adopts a native return and rejects a skipped owned command without issuing it', async () => {
    const { host, events, pending } = harness();
    const outcomes: TaskOutcome<string>[] = [];
    const group = createTaskGroup<[boolean], string>(
      host,
      'adopt',
      { policy: 'serial' },
      taskOperators.body(
        () =>
          function* (task: TaskContext, skip: boolean) {
            if (skip) void task.await(load, 'skipped');
            return Promise.resolve('resolved');
          }
      )
    );
    for (const skip of [true, false])
      group.start(
        (commit) => commit(),
        [skip],
        (outcome) => outcomes.push(outcome)
      );
    await flushMicrotasks();
    expect(pending.size).toBe(0);
    expect(outcomes).toEqual([
      {
        status: 'failed',
        error: expect.objectContaining({
          message: expect.stringContaining('pending task command'),
        }),
      },
      { status: 'completed', value: 'resolved' },
    ]);
    expect(events).toEqual(['discard', 'commit:idle', expect.stringContaining('reported:')]);
  });

  it('adopts a virtual then method exactly once without probing membership', async () => {
    const { host, events } = harness();
    const outcomes: TaskOutcome<unknown>[] = [];
    const returned = new Proxy(
      {},
      {
        get(_target, key) {
          if (key !== 'then') return;
          events.push('get then');
          return (accept: (value: string) => void) => accept('resolved');
        },
      }
    );
    const group = createTaskGroup<[], unknown>(
      host,
      'virtual-then',
      { policy: 'serial' },
      taskOperators.body(
        () =>
          function* () {
            return returned;
          }
      )
    );
    group.start(
      (commit) => commit(),
      [],
      (outcome) => outcomes.push(outcome)
    );
    await flushMicrotasks();
    expect(outcomes).toEqual([{ status: 'completed', value: 'resolved' }]);
    expect(events).toEqual(['get then', 'commit:idle']);
  });

  it('observes a rejected return after a missing view retires the generator', async () => {
    const { host, events } = harness();
    const outcomes: TaskOutcome<unknown>[] = [];
    const group = createTaskGroup<[], unknown>(
      host,
      'retired-return',
      { policy: 'latest' },
      taskOperators.body(
        () =>
          function* (task: TaskContext) {
            try {
              return task.await(delay, 1);
            } catch {
              return {
                then(_accept: unknown, reject: (error: unknown) => void) {
                  events.push('observed');
                  reject('cleanup');
                },
              };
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
    expect(events).toEqual(['discard', 'observed']);
    expect(outcomes).toEqual([{ status: 'owner-ended' }]);
  });

  it('does not commit or release twice when getting then cancels the job', async () => {
    const { host, events } = harness();
    const outcomes: TaskOutcome<unknown>[] = [];
    const group = createTaskGroup<[], unknown>(
      host,
      'retiring-getter',
      { policy: 'latest' },
      taskOperators.body(
        () =>
          function* () {
            return {
              get then() {
                group.cancel((commit) => commit());
                return undefined;
              },
            };
          }
      )
    );
    group.start(
      (commit) => commit(),
      [],
      (outcome) => outcomes.push(outcome)
    );
    await flushMicrotasks();
    expect(events).toEqual(['discard']);
    expect(outcomes).toEqual([{ status: 'cancelled' }]);
  });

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

  it.each([
    ['parallel', 'abort'],
    ['parallel', 'dispose'],
    ['parallel', 'cancel'],
    ['serial', 'abort'],
    ['serial', 'dispose'],
    ['serial', 'cancel'],
  ] as const)(
    'settles every deferred %s invocation once when the first admission triggers %s',
    async (policy, stop) => {
      const { host, events } = harness();
      const view = new AbortController();
      const outcomes: string[] = [];
      const group = createTaskGroup<[string], string>(
        host,
        `deferred-${policy}-${stop}`,
        { policy },
        taskOperators.body(
          (execution: TaskExecution) =>
            function* (task: TaskContext, key: string): Generator<TaskYield, string, unknown> {
              task.set(state, key);
              const loaded = yield taskOperators.suspend(execution, task.await(load, key));
              task.set(state, loaded as string);
              return key;
            }
        ),
        'view'
      );
      host.bind = bindTaskExtern(load, (_signal, key) => {
        events.push(`invoke:${key}`);
        if (key === 'first') {
          if (stop === 'abort') view.abort();
          else if (stop === 'dispose') group.dispose();
          else group.cancel((commit) => commit());
        }
        return new Promise<string>(() => {});
      });
      for (const key of ['first', 'second', 'third']) {
        group.start(
          (commit) => commit(),
          [key],
          (outcome) => outcomes.push(`${key}:${outcome.status}`)
        );
      }
      group.bindView(view.signal);
      await flushMicrotasks();
      const terminal = stop === 'cancel' ? 'cancelled' : 'owner-ended';
      expect(outcomes.sort()).toEqual([
        `first:${terminal}`,
        `second:${terminal}`,
        `third:${terminal}`,
      ]);
      expect(events.filter((event) => event.startsWith('invoke:'))).toEqual(['invoke:first']);
    }
  );

  it('reserves deferred serial turns before a host command can start another invocation', async () => {
    const { host } = harness();
    const group = viewLoadGroup(host);
    const calls: string[] = [];
    const start = (key: string) => group.start((commit) => commit(), [key]);
    host.bind = bindTaskExtern(load, (_signal, key) => {
      calls.push(key);
      if (key === '1') start('4');
      return key;
    });
    for (const key of ['1', '2', '3']) start(key);
    group.bindView(new AbortController().signal);
    expect(calls).toEqual(['1']);
    await flushMicrotasks();
    await flushMicrotasks();
    expect(calls).toEqual(['1', '2', '3', '4']);
  });

  it('cancels the entire parallel replay but preserves starts for the next view', async () => {
    const { host } = harness();
    const view = new AbortController();
    const calls: string[] = [];
    const outcomes: string[] = [];
    const group = createTaskGroup<[string], string>(
      host,
      'parallel-replay',
      { policy: 'parallel' },
      async (task, key) => await task.await(load, key),
      'view'
    );
    const start = (key: string) =>
      group.start(
        (commit) => commit(),
        [key],
        (outcome) => outcomes.push(key + ':' + outcome.status)
      );
    host.bind = bindTaskExtern(load, (_signal, key) => {
      calls.push(key);
      if (key === '1') {
        group.cancel((commit) => commit());
        view.abort();
        start('4');
      }
      return key;
    });
    for (const key of ['1', '2', '3']) start(key);
    group.bindView(view.signal);
    await flushMicrotasks();
    expect(calls).toEqual(['1']);
    expect(outcomes).toEqual(['1:cancelled', '2:cancelled', '3:cancelled']);
    group.bindView(new AbortController().signal);
    await flushMicrotasks();
    await flushMicrotasks();
    expect(calls).toEqual(['1', '4']);
    expect(outcomes).toEqual(['1:cancelled', '2:cancelled', '3:cancelled', '4:completed']);
  });

  it('reports deferred and mounted latest replacement as superseded', async () => {
    const makeGroup = (host: TaskHost, name: string) =>
      createTaskGroup<[string], string>(
        host,
        name,
        { policy: 'latest' },
        taskOperators.body(
          (execution: TaskExecution) =>
            function* (task: TaskContext, key: string): Generator<TaskYield, string, unknown> {
              task.set(state, key);
              const loaded = yield taskOperators.suspend(execution, task.await(load, key));
              task.set(state, loaded as string);
              return key;
            }
        ),
        'view'
      );

    const deferred = harness();
    const deferredView = new AbortController();
    const deferredOutcomes = new Map<string, string>();
    const deferredGroup = makeGroup(deferred.host, 'deferred-latest-replacement');
    deferredGroup.start(
      (commit) => commit(),
      ['first'],
      (outcome) => deferredOutcomes.set('first', outcome.status)
    );
    deferredGroup.start(
      (commit) => commit(),
      ['second'],
      (outcome) => deferredOutcomes.set('second', outcome.status)
    );
    await flushMicrotasks();
    expect([...deferredOutcomes]).toEqual([['first', 'superseded']]);
    expect(deferred.pending.size).toBe(0);

    deferredGroup.bindView(deferredView.signal);
    await flushMicrotasks();
    expect(deferred.pending.has('second')).toBe(true);
    expect(deferred.pending.has('first')).toBe(false);
    deferred.pending.get('second')!('two');
    await flushMicrotasks();
    expect([...deferredOutcomes]).toEqual([
      ['first', 'superseded'],
      ['second', 'completed'],
    ]);

    const mounted = harness();
    const mountedView = new AbortController();
    const mountedOutcomes = new Map<string, string>();
    const mountedGroup = makeGroup(mounted.host, 'mounted-latest-replacement');
    mountedGroup.bindView(mountedView.signal);
    mountedGroup.start(
      (commit) => commit(),
      ['mounted-first'],
      (outcome) => mountedOutcomes.set('mounted-first', outcome.status)
    );
    mountedGroup.start(
      (commit) => commit(),
      ['mounted-second'],
      (outcome) => mountedOutcomes.set('mounted-second', outcome.status)
    );
    await flushMicrotasks();
    expect([...mountedOutcomes]).toEqual([['mounted-first', 'superseded']]);
    expect(mounted.pending.has('mounted-second')).toBe(true);
    mountedView.abort();
    await flushMicrotasks();
    expect([...mountedOutcomes]).toEqual([
      ['mounted-first', 'superseded'],
      ['mounted-second', 'owner-ended'],
    ]);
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

  it('schedules delay through the host clock and cancels it on view abort', async () => {
    const { host, state: value, events } = harness();
    let now = 1000;
    const scheduled: Array<{ ms: number; cb: () => void; cancel: ReturnType<typeof vi.fn> }> = [];
    host.now = () => now;
    host.scheduleDelay = (ms, cb) => {
      const cancel = vi.fn();
      scheduled.push({ ms, cb, cancel });
      return { cancel };
    };
    const delayBody = taskOperators.body(
      (execution: TaskExecution) =>
        function* (task: TaskContext): Generator<TaskYield, unknown, unknown> {
          const result = task.await(delay, 50);
          const delayed = yield taskOperators.suspend(execution, result);
          task.set(state, String((delayed as { value?: number }).value));
          return delayed;
        }
    );
    const group = createTaskGroup<[], unknown>(
      host,
      'delay-scheduled',
      { policy: 'latest' },
      delayBody
    );
    const view = new AbortController();
    const outcomes: TaskOutcome<unknown>[] = [];
    group.bindView(view.signal);
    group.start(
      (commit) => commit(),
      [],
      (outcome) => outcomes.push(outcome)
    );
    await flushMicrotasks();
    expect(scheduled.map((item) => item.ms)).toEqual([50]);
    now = 1020;
    scheduled[0]!.cb();
    expect(scheduled.map((item) => item.ms)).toEqual([50, 30]);
    now = 1050;
    scheduled[1]!.cb();
    await flushMicrotasks();
    expect(outcomes).toEqual([{ status: 'completed', value: { kind: 'ok', value: 1050 } }]);
    expect(value.value).toBe('1050');
    expect(events).toEqual(['commit:idle', 'commit:1050']);

    const abortGroup = createTaskGroup<[], unknown>(
      host,
      'delay-abort',
      { policy: 'latest' },
      delayBody
    );
    const abortView = new AbortController();
    const aborted: TaskOutcome<unknown>[] = [];
    abortGroup.bindView(abortView.signal);
    abortGroup.start(
      (commit) => commit(),
      [],
      (outcome) => aborted.push(outcome)
    );
    await flushMicrotasks();
    const pending = scheduled.at(-1)!;
    abortView.abort();
    await flushMicrotasks();
    expect(pending.cancel).toHaveBeenCalled();
    expect(aborted).toEqual([{ status: 'owner-ended' }]);
  });

  it('prefers the owning instance callback scope over an ambient runtime delay context', () => {
    const ambient = vi.fn();
    const owned = vi.fn();
    const ambientCancel = vi.fn();
    const ownedCancel = vi.fn();
    const ambientContext = {
      prototypeName: 'ambient-owner',
      scheduleDelay: (ms: number, callback: () => void) => {
        ambient(ms, callback);
        return { cancel: ambientCancel };
      },
    };
    const ownedContext = {
      prototypeName: 'task-owner',
      scheduleDelay: (ms: number, callback: () => void) => {
        owned(ms, callback);
        return { cancel: ownedCancel };
      },
    };
    enterActiveRuntimeDelayContext(ambientContext);
    try {
      const task = scheduleTaskDelay(
        30,
        () => undefined,
        (fn) => {
          enterActiveRuntimeDelayContext(ownedContext);
          try {
            fn();
          } finally {
            exitActiveRuntimeDelayContext();
          }
        }
      );
      expect(owned).toHaveBeenCalledTimes(1);
      expect(owned.mock.calls[0]![0]).toBe(30);
      expect(ambient).not.toHaveBeenCalled();
      task.cancel();
      expect(ownedCancel).toHaveBeenCalledTimes(1);
      expect(ambientCancel).not.toHaveBeenCalled();

      const fallback = scheduleTaskDelay(
        40,
        () => undefined,
        () => undefined
      );
      expect(ambient).toHaveBeenCalledTimes(1);
      expect(ambient.mock.calls[0]![0]).toBe(40);
      fallback.cancel();
      expect(ambientCancel).toHaveBeenCalledTimes(1);
    } finally {
      exitActiveRuntimeDelayContext();
    }
  });

  it('falls back to a real timer without a host scheduler', async () => {
    const { host } = harness();
    delete host.scheduleDelay;
    const outcomes: TaskOutcome<unknown>[] = [];
    const group = createTaskGroup<[], unknown>(
      host,
      'delay-timer',
      { policy: 'latest' },
      taskOperators.body(
        (execution: TaskExecution) =>
          function* (task: TaskContext): Generator<TaskYield, unknown, unknown> {
            return yield taskOperators.suspend(execution, task.await(delay, 0));
          }
      )
    );
    const view = new AbortController();
    group.bindView(view.signal);
    group.start(
      (commit) => commit(),
      [],
      (outcome) => outcomes.push(outcome)
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    await flushMicrotasks();
    expect(outcomes).toEqual([{ status: 'completed', value: { kind: 'ok', value: 100 } }]);
  });
});
