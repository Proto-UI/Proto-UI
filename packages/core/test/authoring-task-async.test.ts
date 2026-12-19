import { describe, expect, it } from 'vitest';
import {
  bindTaskExtern,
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
import type { ReadHandle, ReadValue, StateHandle } from '../src/authoring-types';

type Harness = {
  host: TaskHost;
  state: { value: string };
  events: string[];
  pending: Map<
    string,
    { resolve: (value: string) => void; reject: (error: unknown) => void; signal: AbortSignal }
  >;
};

function harness(label = 'owner'): Harness {
  const events: string[] = [];
  const pending = new Map<
    string,
    { resolve: (value: string) => void; reject: (error: unknown) => void; signal: AbortSignal }
  >();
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
      if (released) throw new Error(`${label}: task turn released twice`);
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
          return next as ReadValue<T>;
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
          pending.set(key, {
            signal,
            resolve: (value) => {
              signal.removeEventListener('abort', abort);
              resolve(value as R);
            },
            reject: (error) => {
              signal.removeEventListener('abort', abort);
              reject(error);
            },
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
  name: 'test.async-load',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react'],
});

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

describe('BF-3 minimal repros: native async owned task execution without AST lowering', () => {
  it('installs and executes a native async task across latest, serial, and parallel policies', async () => {
    // latest: supersession aborts prior run and drops late resolution
    {
      const { host, state: value, events, pending } = harness('latest');
      const outcomes: TaskOutcome<string>[] = [];
      const group = createTaskGroup<[string], string>(
        host,
        'latest-work',
        { policy: 'latest' },
        async (task, key) => {
          task.set(state, `start:${key}`);
          const res = await task.await(load, key);
          task.set(state, `done:${key}=${res}`);
          return res;
        }
      );

      group.start(
        (c) => c(),
        ['A'],
        (o) => outcomes.push(o)
      );
      group.start(
        (c) => c(),
        ['B'],
        (o) => outcomes.push(o)
      );
      expect(pending.get('A')!.signal.aborted).toBe(true);
      expect(pending.get('B')!.signal.aborted).toBe(false);

      // Late resolution of superseded A must be dropped
      pending.get('A')!.resolve('late-A');
      await flush();
      expect(value.value).toBe('start:B');

      pending.get('B')!.resolve('ok-B');
      await flush();
      expect(value.value).toBe('done:B=ok-B');
      expect(outcomes).toEqual([{ status: 'superseded' }, { status: 'completed', value: 'ok-B' }]);
      expect(events).toEqual(['commit:start:A', 'commit:start:B', 'commit:done:B=ok-B']);
    }

    // serial: queues FIFO and starts second only after first completes
    {
      const { host, state: value, pending } = harness('serial');
      const outcomes: TaskOutcome<string>[] = [];
      const group = createTaskGroup<[string], string>(
        host,
        'serial-work',
        { policy: 'serial' },
        async (task, key) => {
          const res = await task.await(load, key);
          task.set(state, `${key}:${res}`);
          return res;
        }
      );

      group.start(
        (c) => c(),
        ['first'],
        (o) => outcomes.push(o)
      );
      group.start(
        (c) => c(),
        ['second'],
        (o) => outcomes.push(o)
      );
      expect(pending.has('first')).toBe(true);
      expect(pending.has('second')).toBe(false);

      pending.get('first')!.resolve('1');
      await flush();
      expect(value.value).toBe('first:1');
      expect(pending.has('second')).toBe(true);

      pending.get('second')!.resolve('2');
      await flush();
      expect(value.value).toBe('second:2');
      expect(outcomes).toEqual([
        { status: 'completed', value: '1' },
        { status: 'completed', value: '2' },
      ]);
    }

    // parallel: runs concurrently in completion order and cancel aborts all
    {
      const { host, state: value, pending } = harness('parallel');
      const outcomes: TaskOutcome<string>[] = [];
      const group = createTaskGroup<[string], string>(
        host,
        'parallel-work',
        { policy: 'parallel' },
        async (task, key) => {
          const first = await task.await(load, `${key}:1`);
          task.set(state, `${task.get(state)},${key}=${first}`);
          const second = await task.await(load, `${key}:2`);
          task.set(state, `${task.get(state)},${key}=${second}`);
          return second;
        }
      );

      group.start(
        (c) => c(),
        ['A'],
        (o) => outcomes.push(o)
      );
      group.start(
        (c) => c(),
        ['B'],
        (o) => outcomes.push(o)
      );
      pending.get('B:1')!.resolve('b1');
      await flush();
      pending.get('A:1')!.resolve('a1');
      await flush();
      expect(value.value).toBe('idle,B=b1,A=a1');

      group.cancel((c) => c());
      expect(pending.get('A:2')!.signal.aborted).toBe(true);
      expect(pending.get('B:2')!.signal.aborted).toBe(true);
      pending.get('A:2')!.resolve('late-a2');
      pending.get('B:2')!.resolve('late-b2');
      await flush();
      expect(value.value).toBe('idle,B=b1,A=a1');
      expect(outcomes).toEqual([{ status: 'cancelled' }, { status: 'cancelled' }]);
    }
  });

  it('keeps public Promise observers and escaped microtasks outside the resumed writable segment', async () => {
    const { host, state: value, events, pending } = harness();
    const group = createTaskGroup<[], string>(
      host,
      'observer-isolation',
      { policy: 'latest' },
      async (task: TaskContext) => {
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
        const loaded = await result;
        task.set(state, loaded);
        queueMicrotask(() => {
          events.push('escaped');
          try {
            task.set(state, 'escaped-write');
          } catch {
            events.push('escaped-no-turn');
          }
        });
        return loaded;
      }
    );

    group.start((c) => c(), []);
    expect(value.value).toBe('before');
    pending.get('alpha')!.resolve('after');
    await flush();
    expect(value.value).toBe('after');
    expect(events).toEqual([
      'commit:before',
      'escaped',
      'escaped-no-turn',
      'commit:after',
      'observer',
      'observer-no-turn',
    ]);
  });

  it('discards uncommitted writes when a resumed segment throws, and handles terminal return task.await', async () => {
    // Uncaught error in resumed segment discards uncommitted writes
    {
      const { host, state: value, events, pending } = harness();
      const outcomes: TaskOutcome<string>[] = [];
      const group = createTaskGroup<[], string>(
        host,
        'rollback-on-throw',
        { policy: 'latest' },
        async (task: TaskContext) => {
          task.set(state, 'committed-before');
          await task.await(load, 'k');
          task.set(state, 'uncommitted-after');
          throw 'boom';
        }
      );

      group.start(
        (c) => c(),
        [],
        (o) => outcomes.push(o)
      );
      expect(value.value).toBe('committed-before');
      pending.get('k')!.resolve('ok');
      await flush();
      expect(value.value).toBe('committed-before');
      expect(outcomes).toEqual([{ status: 'failed', error: 'boom' }]);
      expect(events).toEqual(['commit:committed-before', 'discard', 'reported:boom']);
    }

    // Terminal `return task.await(...)` holds serial queue without a second commit
    {
      const { host, events, pending } = harness();
      const outcomes: TaskOutcome<string>[] = [];
      const group = createTaskGroup<[string], string>(
        host,
        'terminal-return',
        { policy: 'serial' },
        async (task, key) => {
          task.set(state, key);
          return task.await(load, key);
        }
      );

      group.start(
        (c) => c(),
        ['first'],
        (o) => outcomes.push(o)
      );
      group.start(
        (c) => c(),
        ['second'],
        (o) => outcomes.push(o)
      );
      expect(pending.has('second')).toBe(false);
      pending.get('first')!.resolve('one');
      await flush();
      expect(outcomes).toEqual([{ status: 'completed', value: 'one' }]);
      expect(pending.has('second')).toBe(true);
      pending.get('second')!.resolve('two');
      await flush();
      expect(outcomes).toEqual([
        { status: 'completed', value: 'one' },
        { status: 'completed', value: 'two' },
      ]);
      expect(events).toEqual(['commit:first', 'commit:second']);
    }
  });

  it.each(['bind throw', 'implementation throw', 'Promise rejection'])(
    'catches a %s at await in a fresh turn with the preceding write committed',
    async (failure) => {
      const { host, state: value, events } = harness();
      const outcomes: TaskOutcome<unknown>[] = [];
      host.bind = () => {
        events.push('bind');
        if (failure === 'bind throw') throw false;
        return () => {
          if (failure === 'implementation throw') throw false;
          return Promise.reject(false);
        };
      };
      const group = createTaskGroup<[], unknown>(
        host,
        'caught-failure',
        { policy: 'latest' },
        async (task: TaskContext) => {
          task.set(state, 'before');
          try {
            return await task.await(load, 'alpha');
          } catch (error) {
            task.set(state, `${task.get(state)}:caught`);
            return error;
          }
        }
      );

      group.start(
        (c) => c(),
        [],
        (o) => outcomes.push(o)
      );
      await flush();
      expect(events).toEqual(['commit:before', 'bind', 'commit:before:caught']);
      expect(value.value).toBe('before:caught');
      expect(outcomes).toEqual([{ status: 'completed', value: false }]);
    }
  );

  it('negative guarantee: prevents cross-owner commits and late publishes after view end or disposal', async () => {
    const ownerA = harness('ownerA');
    const ownerB = harness('ownerB');
    let leakedTaskA: TaskContext | undefined;
    const crossOwnerErrors: string[] = [];

    const groupA = createTaskGroup<[], void>(
      ownerA.host,
      'taskA',
      { policy: 'latest' },
      async (task: TaskContext) => {
        leakedTaskA = task;
        task.set(state, 'A-started');
        const res = await task.await(load, 'A-req');
        task.set(state, `A-late:${res}`);
      }
    );
    const groupB = createTaskGroup<[], void>(
      ownerB.host,
      'taskB',
      { policy: 'latest' },
      async (task: TaskContext) => {
        task.set(state, 'B-started');
        try {
          leakedTaskA!.set(state, 'cross-owner-hack');
        } catch (error) {
          crossOwnerErrors.push((error as Error).message);
        }
        const res = await task.await(load, 'B-req');
        task.set(state, `B-done:${res}`);
      }
    );

    groupA.start((c) => c(), []);
    expect(ownerA.state.value).toBe('A-started');
    groupA.dispose();

    // Owner B runs while holding Owner A's leaked task handle
    groupB.start((c) => c(), []);
    expect(crossOwnerErrors).toEqual([expect.stringContaining('has no active task segment')]);

    // Owner A's pending request resolves late — must NOT commit to A or B
    ownerA.pending.get('A-req')!.resolve('stale-A');
    await flush();
    expect(ownerA.state.value).toBe('A-started');
    expect(ownerB.state.value).toBe('B-started');

    ownerB.pending.get('B-req')!.resolve('fresh-B');
    await flush();
    expect(ownerB.state.value).toBe('B-done:fresh-B');
    expect(ownerA.state.value).toBe('A-started');
  });

  it('enforces view lifetime vs instance lifetime and built-in delay without bound host', async () => {
    const { host, state: value, pending } = harness();
    // Simulate unbound host (target undefined, bind returns undefined) for built-in delay
    const unboundHost: TaskHost = {
      ...host,
      target: undefined,
      bind: () => undefined,
    };
    const delayOutcomes: TaskOutcome<unknown>[] = [];
    const delayGroup = createTaskGroup(
      unboundHost,
      'unbound-delay',
      { policy: 'latest' },
      async (task: TaskContext) => {
        const res = await task.await(delay, -1);
        task.set(state, res.kind === 'err' ? res.error : 'ok');
        return res;
      }
    );
    const view1 = new AbortController();
    delayGroup.bindView(view1.signal);
    delayGroup.start(
      (c) => c(),
      [],
      (o) => delayOutcomes.push(o)
    );
    await flush();
    expect(value.value).toBe('invalid-duration');
    expect(delayOutcomes).toEqual([
      { status: 'completed', value: { kind: 'err', error: 'invalid-duration' } },
    ]);

    // View-lifetime serial task retires active and queued jobs on view end; instance task survives
    const viewOutcomes: string[] = [];
    const instOutcomes: string[] = [];
    const viewGroup = createTaskGroup<[string], void>(
      host,
      'view-serial',
      { policy: 'serial' },
      async (task, key) => {
        const res = await task.await(load, `v:${key}`);
        task.set(state, `view:${res}`);
      },
      'view'
    );
    const instGroup = createTaskGroup<[string], void>(
      host,
      'inst-latest',
      { policy: 'latest' },
      async (task, key) => {
        const res = await task.await(load, `i:${key}`);
        task.set(state, `inst:${res}`);
      },
      'instance'
    );
    const view2 = new AbortController();
    viewGroup.bindView(view2.signal);
    instGroup.bindView(view2.signal);
    viewGroup.start(
      (c) => c(),
      ['1'],
      (o) => viewOutcomes.push(`1:${o.status}`)
    );
    viewGroup.start(
      (c) => c(),
      ['2'],
      (o) => viewOutcomes.push(`2:${o.status}`)
    );
    instGroup.start(
      (c) => c(),
      ['1'],
      (o) => instOutcomes.push(`1:${o.status}`)
    );

    // View unmounts: viewGroup retires both 1 and 2; instGroup stays alive
    view2.abort();
    pending.get('v:1')!.resolve('late-view');
    await flush();
    expect(viewOutcomes.sort()).toEqual(['1:owner-ended', '2:owner-ended']);
    expect(pending.has('v:2')).toBe(false);
    expect(value.value).toBe('invalid-duration');

    // Instance task still completes after view unmount
    pending.get('i:1')!.resolve('survived');
    await flush();
    expect(instOutcomes).toEqual(['1:completed']);
    expect(value.value).toBe('inst:survived');
  });

  it('ignores late host resolution after explicit cancellation on bindTaskExtern', async () => {
    const { host, state: value, events } = harness();
    const deferred = Promise.withResolvers<string>();
    const outcomes: TaskOutcome<string>[] = [];
    host.bind = bindTaskExtern(load, (signal, key) => {
      events.push(`invoke:${key}`);
      signal.addEventListener('abort', () => events.push('abort'), { once: true });
      return deferred.promise;
    });
    const group = createTaskGroup<[string], string>(
      host,
      'cancel-late',
      { policy: 'latest' },
      async (task, key) => {
        task.set(state, `running:${key}`);
        const res = await task.await(load, key);
        task.set(state, `late:${res}`);
        return res;
      }
    );
    group.start(
      (c) => c(),
      ['job'],
      (o) => outcomes.push(o)
    );
    expect(events).toEqual(['commit:running:job', 'invoke:job']);
    group.cancel((c) => c());
    await flush();
    expect(outcomes).toEqual([{ status: 'cancelled' }]);
    deferred.resolve('after-cancel');
    await flush();
    expect(value.value).toBe('running:job');
    expect(events).toEqual(['commit:running:job', 'invoke:job', 'abort']);
  });
});
