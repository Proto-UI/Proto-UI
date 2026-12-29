import { PROTO_TARGETS, type ProtoTarget } from './targets.ts';
import { createHandle } from './handle.ts';
import { bindings } from './authoring-bindings.ts';
import { isTaskFactory, type TaskExecution, type TaskYield } from './internal/task-operators.ts';
import { getActiveRuntimeDelayContext } from './internal/runtime-delay-context.ts';

import type { Handle, Operation, ReadContext, ReadValue, StateHandle } from './authoring-types.ts';

declare const taskCommand: unique symbol;
export type Result<V, E> = Readonly<
  { kind: 'ok'; value: ReadValue<V> } | { kind: 'err'; error: ReadValue<E> }
>;
export type TaskHandle<A extends readonly unknown[], R> = Operation<'task', A, R>;
export type ExternHandle<A extends readonly unknown[], R> = Operation<'extern', A, R>;
export type TaskExtern<A extends readonly unknown[], R> = ExternHandle<A, R> & {
  readonly [taskCommand]: true;
};
export interface TaskContext extends ReadContext {
  now(): number;
  readonly set: <V>(state: StateHandle<V>, value: V) => void;
  await<A extends readonly unknown[], R>(command: TaskExtern<A, R>, ...args: A): Promise<R>;
}

type ExternDecl = Readonly<{
  name: string;
  effect: string;
  lifetime: string;
  async: boolean;
  targets: readonly ProtoTarget[];
}>;
export type TaskExternDecl = ExternDecl & {
  readonly effect: 'after-state-commit';
  readonly lifetime: 'task';
  readonly async: true;
};
type Builtin<A extends readonly unknown[], R> = {
  readonly lifetime: 'view' | 'instance';
  readonly invoke: (host: TaskHost, signal: AbortSignal, ...args: A) => R | PromiseLike<R>;
};
export type ExternBinding<A extends readonly unknown[], R> = {
  readonly declaration: ExternDecl;
  readonly builtin?: Builtin<A, R>;
};
const externs = bindings('extern', new WeakMap<Handle<'extern'>, object>());

function isTaskDeclaration(decl: ExternDecl): decl is TaskExternDecl {
  return decl.effect === 'after-state-commit' && decl.lifetime === 'task' && decl.async === true;
}

export function declareExtern<A extends readonly unknown[], R>(
  decl: TaskExternDecl
): TaskExtern<A, R>;
export function declareExtern<A extends readonly unknown[], R>(
  decl: ExternDecl
): ExternHandle<A, R>;
export function declareExtern<A extends readonly unknown[], R>(
  decl: ExternDecl
): ExternHandle<A, R> {
  return registerExtern<A, R>(decl);
}

function registerExtern<A extends readonly unknown[], R>(
  decl: TaskExternDecl,
  builtin: Builtin<A, R>
): TaskExtern<A, R>;
function registerExtern<A extends readonly unknown[], R>(decl: ExternDecl): ExternHandle<A, R>;
function registerExtern<A extends readonly unknown[], R>(
  decl: ExternDecl,
  builtin?: Builtin<A, R>
): ExternHandle<A, R> {
  if (!decl.targets.length || !decl.targets.every((target) => PROTO_TARGETS.includes(target)))
    throw new TypeError(`[Core] Invalid extern targets for ${decl.name}`);
  const handle = createHandle({}) as ExternHandle<A, R>;
  const declaration = Object.freeze({ ...decl, targets: Object.freeze([...decl.targets]) });
  externs.set(handle, builtin !== undefined ? { declaration, builtin } : { declaration });
  return handle;
}

type DelayResult = Result<number, 'invalid-duration'>;
export const delay = /* @__PURE__ */ registerExtern<[milliseconds: number], DelayResult>(
  {
    name: 'delay',
    effect: 'after-state-commit',
    lifetime: 'task',
    async: true,
    targets: PROTO_TARGETS,
  },
  { lifetime: 'view', invoke: waitFor }
);

export interface TaskSegment extends ReadContext {
  readonly set: TaskContext['set'];
  /** Consume this segment, publishing its writes and delivering its effects. */
  commit(): void;
  discard(): void;
}

export interface TaskHost {
  readonly target?: ProtoTarget;
  /** Reserve a FIFO turn in the action domain. Hold it until release, including native promise jobs. */
  enqueue(enter: (release: () => void) => void): void;
  open(): TaskSegment;
  now(): number;
  /** Host-owned delay scheduling. The returned task cancels a pending delay. */
  scheduleDelay?(milliseconds: number, callback: () => void): { cancel(): void };
  bind<A extends readonly unknown[], R>(
    command: TaskExtern<A, R>,
    declaration: TaskExternDecl
  ): TaskImplementation<A, R> | undefined;
  report(error: unknown): void;
}

type TaskImplementation<A extends readonly unknown[], R> = (
  signal: AbortSignal,
  ...args: A
) => R | PromiseLike<R>;

/** Bind an exported handle by identity, or a module-private extern by its declared public name. */
export function bindTaskExtern<A extends readonly unknown[], R>(
  command: TaskExtern<A, R>,
  implementation: TaskImplementation<NoInfer<A>, NoInfer<R>>
): TaskHost['bind'];
export function bindTaskExtern<A extends readonly unknown[], R>(
  name: string,
  implementation: TaskImplementation<A, R>
): TaskHost['bind'];
export function bindTaskExtern<A extends readonly unknown[], R>(
  key: TaskExtern<A, R> | string,
  implementation: TaskImplementation<A, R>
): TaskHost['bind'] {
  // The host owns the conversion for named commands. A concrete implementation
  // is selected only at this heterogeneous registry boundary.
  return function resolve<B extends readonly unknown[], T>(
    command: TaskExtern<B, T>,
    declaration: TaskExternDecl
  ) {
    if (key !== (typeof key === 'string' ? declaration.name : command)) return undefined;
    const selected: object = implementation;
    return selected as TaskImplementation<B, T>;
  };
}

function waitFor(
  host: TaskHost,
  signal: AbortSignal,
  ms: number
): DelayResult | Promise<DelayResult> {
  if (!Number.isFinite(ms) || ms < 0) return { kind: 'err', error: 'invalid-duration' };
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const start = host.now();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let scheduled: { cancel(): void } | undefined;
    let armGeneration = 0;
    let settled = false;
    const clear = () => {
      armGeneration++;
      if (timeout !== undefined) {
        clearTimeout(timeout);
        timeout = undefined;
      }
      scheduled?.cancel();
      scheduled = undefined;
    };
    function abort() {
      if (settled) return;
      settled = true;
      clear();
      reject(signal.reason);
    }
    function arm(remaining: number) {
      if (settled) return;
      const generation = ++armGeneration;
      const milliseconds = Math.min(0x7fffffff, Math.ceil(remaining));
      if (host.scheduleDelay) {
        const task = host.scheduleDelay(milliseconds, () => {
          if (settled || generation !== armGeneration) return;
          scheduled = undefined;
          wake();
        });
        if (settled || generation !== armGeneration) task.cancel();
        else scheduled = task;
        return;
      }
      timeout = setTimeout(() => {
        if (settled || generation !== armGeneration) return;
        timeout = undefined;
        wake();
      }, milliseconds);
    }
    function wake() {
      try {
        const now = host.now();
        const remaining = ms - (now - start);
        if (remaining > 0) return arm(remaining);
        settled = true;
        clear();
        signal.removeEventListener('abort', abort);
        resolve({ kind: 'ok', value: now });
      } catch (error) {
        settled = true;
        clear();
        signal.removeEventListener('abort', abort);
        reject(error);
      }
    }
    signal.addEventListener('abort', abort, { once: true });
    arm(ms);
  });
}

// A host may keep its promise forever after abort. Detach both routes back to the owner.
function observe<T>(
  result: T | PromiseLike<T>,
  accept: ((value: T) => void) | undefined,
  reject: ((error: unknown) => void) | undefined
): () => void {
  void Promise.resolve(result).then(
    (value) => accept?.(value),
    (error) => reject?.(error)
  );
  return () => {
    accept = reject = undefined;
  };
}

const cancelled = Object.freeze({ status: 'cancelled' } as const);
const superseded = Object.freeze({ status: 'superseded' } as const);
const ownerEnded = Object.freeze({ status: 'owner-ended' } as const);
type Retirement = typeof cancelled | typeof superseded | typeof ownerEnded;
export type TaskOutcome<R> =
  | Retirement
  | { readonly status: 'completed'; readonly value: R }
  | { readonly status: 'failed'; readonly error: unknown };
export type TaskPolicy = 'latest' | 'parallel' | 'serial';
export type IteratorTaskBody<A extends readonly unknown[], R> = (
  task: TaskContext,
  ...args: A
) => Generator<TaskYield, R | PromiseLike<R>, unknown>;
type IteratorTaskFactory<A extends readonly unknown[], R> = (
  execution: TaskExecution
) => IteratorTaskBody<A, R>;
type PostCommit = (effect: () => void) => void;
export interface TaskGroup<A extends readonly unknown[], R> {
  readonly handle: TaskHandle<A, R>;
  start(afterCommit: PostCommit, args: A, settled?: (outcome: TaskOutcome<R>) => void): void;
  cancel(afterCommit: PostCommit): void;
  bindView(signal: AbortSignal | undefined): void;
  dispose(): void;
}

interface TaskJob<R> {
  epoch: AbortSignal | undefined;
  begin(): void;
  end(outcome: TaskOutcome<R>): void;
}

function notifyJobSettled<R>(
  host: TaskHost,
  settled: ((outcome: TaskOutcome<R>) => void) | undefined,
  outcome: TaskOutcome<R>
): void {
  if (settled !== undefined) queueMicrotask(() => settled(outcome));
  if (outcome.status === 'failed') queueMicrotask(() => host.report(outcome.error));
}

function externInvoke<A extends readonly unknown[], R>(
  host: TaskHost,
  command: TaskExtern<A, R>,
  declaration: TaskExternDecl,
  builtin: Builtin<A, R> | undefined,
  values: A
): (signal: AbortSignal) => R | PromiseLike<R> {
  return (signal: AbortSignal) => {
    if (builtin !== undefined) return builtin.invoke(host, signal, ...values);
    const invoke =
      host.target !== undefined &&
      declaration.targets.includes(host.target) &&
      host.bind(command, declaration);
    if (!invoke)
      throw new Error(`[Core] extern-unbound: ${declaration.name} on ${host.target ?? 'unbound'}`);
    // Resolving a binding may synchronously unmount the view or cancel the job.
    signal.throwIfAborted();
    return invoke(signal, ...values);
  };
}

/** Lifecycle bookkeeping shared by the iterator and native-async task group drivers. */
function createTaskLifecycle<A extends readonly unknown[], R>(
  policy: TaskPolicy,
  lifetime: 'instance' | 'view',
  createJob: (
    epoch: AbortSignal | undefined,
    args: A,
    settled?: (outcome: TaskOutcome<R>) => void
  ) => TaskJob<R>
) {
  let jobs = new Set<TaskJob<R>>();
  let disposed = false;
  const viewOwned = lifetime === 'view';
  let view: AbortSignal | undefined;
  let usesView = viewOwned;
  const deferred: { args: A; settled?: (outcome: TaskOutcome<R>) => void }[] = [];

  function eligible(epoch: AbortSignal | undefined): boolean {
    if (disposed) return false;
    if (!epoch) return !viewOwned;
    return !usesView || (epoch === view && !epoch.aborted);
  }

  function stop(reason: Retirement): void {
    if (!jobs.size) return;
    const retired = jobs;
    jobs = new Set();
    for (const job of retired) job.end(reason);
  }

  // A delay ties this group to its mounted epoch. Instance work that began
  // before there was a view has no ended epoch to withdraw.
  function retireViews(): void {
    if (!usesView || !jobs.size) return;
    const head = jobs.values().next().value;
    const retired: TaskJob<R>[] = [];
    for (const job of jobs) {
      if (eligible(job.epoch)) continue;
      jobs.delete(job);
      retired.push(job);
    }
    const next =
      policy === 'serial' && head && !jobs.has(head) ? jobs.values().next().value : undefined;
    for (const job of retired) job.end(ownerEnded);
    if (next && jobs.has(next)) next.begin();
  }

  function endView(): void {
    view = undefined;
    retireViews();
  }

  function settleDeferred(outcome: Retirement): void {
    if (!deferred.length) return;
    const queued = deferred.splice(0);
    for (const item of queued) {
      if (item.settled !== undefined) queueMicrotask(() => item.settled?.(outcome));
    }
  }

  function bindView(signal: AbortSignal | undefined): void {
    if (disposed || view === signal) return;
    view?.removeEventListener('abort', endView);
    view = signal?.aborted ? undefined : signal;
    view?.addEventListener('abort', endView, { once: true });
    retireViews();
    const epoch = view;
    if (!epoch || !deferred.length) return;
    // 在宿主命令有机会同步取消或追加任务之前，先为整批调用保留队列位置。
    const ready: TaskJob<R>[] = [];
    for (const { args, settled } of deferred.splice(0)) {
      const job = createJob(epoch, args, settled);
      if (reserve(job)) ready.push(job);
    }
    for (const job of ready) if (jobs.has(job)) job.begin();
  }

  function dispose(): void {
    disposed = true;
    view?.removeEventListener('abort', endView);
    view = undefined;
    settleDeferred(ownerEnded);
    stop(ownerEnded);
  }

  function finish(job: TaskJob<R>, outcome: TaskOutcome<R>): void {
    if (!jobs.delete(job)) return;
    const next = policy === 'serial' ? jobs.values().next().value : undefined;
    job.end(outcome);
    if (next && jobs.has(next)) next.begin();
  }

  function rejectIneligible(
    epoch: AbortSignal | undefined,
    settled?: (outcome: TaskOutcome<R>) => void
  ): boolean {
    if (eligible(epoch)) return false;
    if (settled !== undefined) queueMicrotask(() => settled(ownerEnded));
    return true;
  }

  function applyBuiltinLifetime(
    builtin: { lifetime: 'view' | 'instance' } | undefined,
    epoch: AbortSignal | undefined,
    job: TaskJob<R>
  ): void {
    if (builtin?.lifetime !== 'view') return;
    if (!epoch) {
      finish(job, ownerEnded);
      throw ownerEnded;
    }
    if (!usesView) {
      usesView = true;
      retireViews();
      if (!jobs.has(job)) throw ownerEnded;
    }
  }

  function reserve(job: TaskJob<R>): boolean {
    const previous = jobs.values().next().value;
    jobs.add(job);
    if (policy === 'latest' && previous) {
      jobs.delete(previous);
      previous.end(superseded);
    }
    return policy !== 'serial' || !previous;
  }

  const group = {
    handle: createHandle({}) as TaskHandle<A, R>,
    start(afterCommit: PostCommit, args: A, settled?: (outcome: TaskOutcome<R>) => void) {
      const epoch = view;
      afterCommit(() => {
        if (viewOwned && !epoch) {
          if (disposed) {
            if (settled !== undefined) queueMicrotask(() => settled(ownerEnded));
            return;
          }
          if (policy === 'latest') settleDeferred(superseded);
          deferred.push({ args, settled });
          return;
        }
        if (rejectIneligible(epoch, settled)) return;
        const job = createJob(epoch, args, settled);
        if (reserve(job) && jobs.has(job)) job.begin();
      });
    },
    cancel(afterCommit: PostCommit) {
      const epoch = view;
      afterCommit(() => {
        if (viewOwned && !epoch) {
          settleDeferred(cancelled);
          return;
        }
        if (eligible(epoch)) stop(cancelled);
      });
    },
    bindView,
    dispose,
  };

  return {
    get jobs() {
      return jobs;
    },
    eligible,
    finish,
    fail(job: TaskJob<R>, error: unknown) {
      finish(job, { status: 'failed', error });
    },
    applyBuiltinLifetime,
    group,
  };
}

function createTaskContext(
  host: TaskHost,
  name: string,
  assertActive: () => unknown,
  currentSegment: () => TaskSegment,
  makeRequest: <B extends readonly unknown[], T>(
    command: TaskExtern<B, T>,
    declaration: TaskExternDecl,
    builtin: Builtin<B, T> | undefined,
    values: B
  ) => Promise<T>
): TaskContext {
  return Object.freeze<TaskContext>({
    get: ((handle: Parameters<ReadContext['get']>[0]) =>
      currentSegment().get(handle as never)) as ReadContext['get'],
    set(state, value) {
      currentSegment().set(state, value);
    },
    now() {
      assertActive();
      return host.now();
    },
    await<B extends readonly unknown[], T>(command: TaskExtern<B, T>, ...values: B): Promise<T> {
      assertActive();
      const { declaration, builtin } = externs.get(command);
      if (!isTaskDeclaration(declaration))
        throw new TypeError(`[Core] ${name} requires a declared asynchronous task command`);
      return makeRequest(command, declaration, builtin, values);
    },
  });
}

interface IteratorRequest {
  readonly controller: AbortController;
  readonly promise: Promise<unknown>;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: unknown) => void;
  readonly invoke: (signal: AbortSignal) => unknown | PromiseLike<unknown>;
  readonly yielded: TaskYield;
  detach?: () => void;
}

interface IteratorTurn {
  readonly segment: TaskSegment;
  readonly release: () => void;
}

/**
 * Runs an Adapter-emitted synchronous generator. The public await value stays
 * a Promise for source compatibility, while the generator continuation is
 * resumed directly inside the next scheduler segment. This keeps arbitrary
 * Promise observers outside the writable segment.
 */
function createIteratorTaskGroup<A extends readonly unknown[], R>(
  host: TaskHost,
  name: string,
  { policy }: { policy: TaskPolicy },
  body: IteratorTaskFactory<A, R>,
  lifetime: 'instance' | 'view'
): TaskGroup<A, R> {
  let lifecycle: ReturnType<typeof createTaskLifecycle<A, R>>;
  function createJob(
    epoch: AbortSignal | undefined,
    args: A,
    settled?: (o: TaskOutcome<R>) => void
  ): TaskJob<R> {
    let turn: IteratorTurn | undefined;
    let waiting: IteratorRequest | undefined;
    let iterator: ReturnType<IteratorTaskBody<A, R>> | undefined;

    const job: TaskJob<R> = {
      epoch,
      begin: () => enqueueStep(),
      end(outcome) {
        const current = turn;
        turn = undefined;
        const request = waiting;
        waiting = undefined;
        request?.detach?.();
        if (request !== undefined)
          request.reject(outcome.status === 'failed' ? outcome.error : outcome);
        request?.controller.abort(outcome.status === 'failed' ? outcome.error : outcome);
        notifyJobSettled(host, settled, outcome);
        if (current !== undefined) {
          try {
            current.segment.discard();
          } finally {
            current.release();
          }
        }
      },
    };

    const finish = (outcome: TaskOutcome<R>) => lifecycle.finish(job, outcome);
    const fail = (error: unknown) => lifecycle.fail(job, error);

    function active(): IteratorTurn {
      if (turn === undefined || !lifecycle.jobs.has(job) || !lifecycle.eligible(epoch))
        throw new Error(`[Core] ${name} has no active task segment`);
      return turn;
    }

    function issue(request: IteratorRequest, terminal = false): void {
      let result: unknown;
      try {
        result = request.invoke(request.controller.signal);
      } catch (error) {
        // A synchronous host failure rejects the same await as an asynchronous one.
        if (waiting !== request) return;
        result = Promise.reject(error);
      }
      const detach = observe(
        result,
        (value) => {
          if (waiting !== request) return;
          request.resolve(value);
          waiting = undefined;
          request.detach = undefined;
          if (terminal) finish({ status: 'completed', value: value as R });
          else enqueueStep(value);
        },
        (error) => {
          if (waiting !== request) return;
          request.reject(error);
          waiting = undefined;
          request.detach = undefined;
          if (terminal) fail(error);
          else enqueueStep(error, true);
        }
      );
      if (waiting === request) request.detach = detach;
      else detach();
    }

    function commit(current: IteratorTurn, after: () => void): void {
      turn = undefined;
      try {
        current.segment.commit();
        if (lifecycle.jobs.has(job) && lifecycle.eligible(epoch)) after();
        else finish(ownerEnded);
      } catch (error) {
        fail(error);
      } finally {
        current.release();
      }
    }

    function continueIterator(value: unknown, throwing: boolean): void {
      const current = active();
      let result: IteratorResult<TaskYield, R | PromiseLike<R>>;
      try {
        result = throwing ? iterator!.throw!(value) : iterator!.next(value);
      } catch (error) {
        fail(error);
        return;
      }
      if (result.done) {
        // A returned Promise is adopted after the generator's catch/finally has
        // exited. There is no continuation and no second writable segment.
        const returned = result.value;
        // A catch or finally can return a rejection after the owner has ended.
        if (turn !== current || (waiting !== undefined && waiting.promise !== returned)) {
          void Promise.resolve(returned).catch(() => undefined);
          if (turn === current)
            fail(new Error(`[Core] ${name} returned before its pending task command`));
          return;
        }
        if (
          waiting !== undefined ||
          (returned !== null && (typeof returned === 'object' || typeof returned === 'function'))
        ) {
          const request = waiting ?? makePromiseRequest(returned);
          // Reading then during Promise resolution may itself retire the owner.
          if (turn === current) commit(current, () => issue(request, true));
        } else {
          commit(current, () => finish({ status: 'completed', value: returned as R }));
        }
        return;
      }
      if (turn !== current) return;
      const yielded = result.value;
      if (!yielded || yielded.kind !== 'await' || waiting?.yielded !== yielded) {
        fail(new Error(`[Core] ${name} yielded an unsupported task operation`));
        return;
      }
      commit(current, () => issue(waiting!));
    }

    function enqueueStep(value?: unknown, throwing = false): void {
      try {
        host.enqueue((release) => {
          if (!lifecycle.jobs.has(job)) return release();
          if (!lifecycle.eligible(epoch)) {
            finish(ownerEnded);
            return release();
          }
          let segment: TaskSegment;
          try {
            segment = host.open();
          } catch (error) {
            fail(error);
            release();
            return;
          }
          const current: IteratorTurn = { segment, release };
          turn = current;
          try {
            if (!iterator) iterator = body(execution)(context, ...args);
            continueIterator(value, throwing);
          } catch (error) {
            fail(error);
          }
        });
      } catch (error) {
        fail(error);
      }
    }

    function makeRequest<B extends readonly unknown[], T>(
      command: TaskExtern<B, T>,
      declaration: TaskExternDecl,
      builtin: Builtin<B, T> | undefined,
      values: B
    ): Promise<T> {
      if (waiting !== undefined)
        throw new Error(`[Core] ${name} created a second task command before yielding the first`);
      const controller = new AbortController();
      let resolve!: (value: unknown) => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<T>((accept, refuse) => {
        resolve = accept as (value: unknown) => void;
        reject = refuse;
      });
      // A transformed direct await has no native rejection reaction. Keep the
      // public Promise observable without creating an unhandled rejection.
      void promise.catch(() => undefined);
      const request: IteratorRequest = {
        controller,
        promise,
        yielded: { kind: 'await', promise },
        resolve,
        reject,
        invoke: externInvoke(host, command, declaration, builtin, values),
      };
      waiting = request;
      lifecycle.applyBuiltinLifetime(builtin, epoch, job);
      return promise;
    }

    function makePromiseRequest(operand: unknown): IteratorRequest {
      const controller = new AbortController();
      const promise = Promise.resolve(operand);
      void promise.catch(() => undefined);
      const request: IteratorRequest = {
        controller,
        promise,
        resolve: () => undefined,
        reject: () => undefined,
        invoke: () => promise,
        yielded: { kind: 'await', promise },
      };
      waiting = request;
      return request;
    }

    const execution: TaskExecution = {
      suspend(operand) {
        active();
        if (waiting !== undefined) {
          if (waiting.promise !== operand)
            throw new Error(`[Core] ${name} suspended before its pending task command`);
          return waiting.yielded;
        }
        const request = makePromiseRequest(operand);
        return request.yielded;
      },
    };

    const context = createTaskContext(
      host,
      name,
      () => active(),
      () => active().segment,
      makeRequest
    );

    return job;
  }
  lifecycle = createTaskLifecycle<A, R>(policy, lifetime, createJob);
  return lifecycle.group;
}

interface AsyncRequest {
  readonly controller: AbortController;
  readonly internalPromise: Promise<unknown>;
  readonly publicPromise: Promise<unknown>;
  readonly resolveInternal: (value: unknown) => void;
  readonly rejectInternal: (error: unknown) => void;
  readonly resolvePublic: (value: unknown) => void;
  readonly rejectPublic: (error: unknown) => void;
  readonly invoke: (signal: AbortSignal) => unknown | PromiseLike<unknown>;
  detach?: () => void;
}

interface AsyncTurn {
  segment?: TaskSegment;
  readonly open: () => TaskSegment;
  readonly release: () => void;
}

/**
 * Runs a native async task callback directly without requiring build-time AST
 * lowering. `task.await` returns a genuine native Promise whose own `.then` /
 * `.catch` / `.finally` delegate to a separate public Promise settled after
 * commit: ECMAScript `await` uses internal PerformPromiseThen on the internal
 * Promise (resuming only the task's own continuation inside the FIFO turn),
 * while arbitrary observers stay outside the writable segment.
 */
function createAsyncTaskGroup<A extends readonly unknown[], R>(
  host: TaskHost,
  name: string,
  { policy }: { policy: TaskPolicy },
  execute: (task: TaskContext, ...args: A) => Promise<R>,
  lifetime: 'instance' | 'view'
): TaskGroup<A, R> {
  let lifecycle: ReturnType<typeof createTaskLifecycle<A, R>>;
  function createJob(
    epoch: AbortSignal | undefined,
    args: A,
    settled?: (o: TaskOutcome<R>) => void
  ): TaskJob<R> {
    let turn: AsyncTurn | undefined;
    let pendingTurn: AsyncTurn | undefined;
    let waiting: AsyncRequest | undefined;
    let bodySettled = false;
    let bodyRejected = false;
    let bodyValue: R | undefined;
    let bodyError: unknown;

    const job: TaskJob<R> = {
      epoch,
      begin: () => startInitialSegment(),
      end(outcome) {
        const activeTurn = turn;
        const heldTurn = pendingTurn;
        turn = undefined;
        pendingTurn = undefined;
        const request = waiting;
        waiting = undefined;
        request?.detach?.();
        if (request !== undefined) {
          // Settle only the public observer promise; never resume the internal await continuation.
          request.rejectPublic(outcome.status === 'failed' ? outcome.error : outcome);
          request.controller.abort(outcome.status === 'failed' ? outcome.error : outcome);
        }
        notifyJobSettled(host, settled, outcome);
        const closing = heldTurn ?? activeTurn;
        if (closing !== undefined) {
          try {
            closing.segment?.discard();
          } finally {
            closing.release();
          }
        }
      },
    };

    const finish = (outcome: TaskOutcome<R>) => lifecycle.finish(job, outcome);
    const fail = (error: unknown) => lifecycle.fail(job, error);

    function active(): AsyncTurn {
      if (turn === undefined || !lifecycle.jobs.has(job) || !lifecycle.eligible(epoch))
        throw new Error(`[Core] ${name} has no active task segment`);
      return turn;
    }

    function ensureSegment(current: AsyncTurn): TaskSegment {
      return (current.segment ??= current.open());
    }

    function issue(request: AsyncRequest): void {
      let result: unknown;
      try {
        result = request.invoke(request.controller.signal);
      } catch (error) {
        if (waiting !== request) return;
        result = Promise.reject(error);
      }
      const detach = observe(
        result,
        (value) => {
          if (waiting !== request) return;
          waiting = undefined;
          request.detach = undefined;
          enqueueResumedTurn(request, value, false);
        },
        (error) => {
          if (waiting !== request) return;
          waiting = undefined;
          request.detach = undefined;
          enqueueResumedTurn(request, error, true);
        }
      );
      if (waiting === request) request.detach = detach;
      else detach();
    }

    function settleTurn(
      current: AsyncTurn,
      resumed?: { request: AsyncRequest; value: unknown; throwing: boolean }
    ): void {
      if (pendingTurn !== current) return;
      pendingTurn = undefined;
      turn = undefined;
      const settlePublic = () => {
        if (resumed === undefined) return;
        if (resumed.throwing) resumed.request.rejectPublic(resumed.value);
        else resumed.request.resolvePublic(resumed.value);
      };
      if (bodyRejected) {
        try {
          current.segment?.discard();
        } finally {
          current.release();
          settlePublic();
        }
        fail(bodyError);
        return;
      }
      try {
        current.segment?.commit();
      } catch (error) {
        current.release();
        settlePublic();
        fail(error);
        return;
      }
      current.release();
      settlePublic();
      if (!lifecycle.jobs.has(job)) return;
      if (!lifecycle.eligible(epoch)) {
        finish(ownerEnded);
        return;
      }
      if (waiting !== undefined) {
        if (bodySettled) {
          fail(new Error(`[Core] ${name} returned before its pending task command`));
          return;
        }
        issue(waiting);
        return;
      }
      if (bodySettled) finish({ status: 'completed', value: bodyValue as R });
    }

    function enqueueResumedTurn(request: AsyncRequest, value: unknown, throwing: boolean): void {
      try {
        host.enqueue((release) => {
          if (!lifecycle.jobs.has(job)) return release();
          if (!lifecycle.eligible(epoch)) {
            finish(ownerEnded);
            return release();
          }
          const current: AsyncTurn = {
            open: () => host.open(),
            release,
          };
          turn = current;
          pendingTurn = current;
          if (throwing) request.rejectInternal(value);
          else request.resolveInternal(value);
          // Close the writable segment immediately after the async continuation microtask
          // (before any escaped queueMicrotask), then commit/discard after bodyPromise settles.
          queueMicrotask(() => {
            if (turn === current) turn = undefined;
            queueMicrotask(() => settleTurn(current, { request, value, throwing }));
          });
        });
      } catch (error) {
        fail(error);
      }
    }

    function startInitialSegment(): void {
      try {
        host.enqueue((release) => {
          if (!lifecycle.jobs.has(job)) return release();
          if (!lifecycle.eligible(epoch)) {
            finish(ownerEnded);
            return release();
          }
          let segment: TaskSegment;
          try {
            segment = host.open();
          } catch (error) {
            fail(error);
            release();
            return;
          }
          const current: AsyncTurn = {
            segment,
            open: () => segment,
            release,
          };
          turn = current;
          pendingTurn = current;
          let bodyPromise: Promise<R>;
          try {
            bodyPromise = execute(context, ...args);
          } catch (error) {
            fail(error);
            return;
          }
          void Promise.resolve(bodyPromise).then(
            (value) => {
              bodySettled = true;
              bodyValue = value;
              if (!lifecycle.jobs.has(job) || pendingTurn !== undefined) return;
              if (waiting !== undefined) {
                fail(new Error(`[Core] ${name} returned before its pending task command`));
                return;
              }
              finish({ status: 'completed', value });
            },
            (error) => {
              bodySettled = true;
              bodyRejected = true;
              bodyError = error;
              if (!lifecycle.jobs.has(job) || pendingTurn !== undefined) return;
              fail(error);
            }
          );
          if (pendingTurn !== current) return;
          if (waiting !== undefined) {
            turn = undefined;
            pendingTurn = undefined;
            const request = waiting;
            try {
              segment.commit();
            } catch (error) {
              release();
              fail(error);
              return;
            }
            release();
            if (lifecycle.jobs.has(job) && lifecycle.eligible(epoch)) issue(request);
            else finish(ownerEnded);
            return;
          }
          // No pending task command: close writable turn immediately and settle commit/discard
          // once bodyPromise reports synchronous fulfillment or rejection.
          turn = undefined;
          queueMicrotask(() => settleTurn(current));
        });
      } catch (error) {
        fail(error);
      }
    }

    function makeRequest<B extends readonly unknown[], T>(
      command: TaskExtern<B, T>,
      declaration: TaskExternDecl,
      builtin: Builtin<B, T> | undefined,
      values: B
    ): Promise<T> {
      if (waiting !== undefined)
        throw new Error(`[Core] ${name} created a second task command before yielding the first`);
      const controller = new AbortController();
      let resolveInternal!: (value: unknown) => void;
      let rejectInternal!: (error: unknown) => void;
      const internalPromise = new Promise<T>((accept, refuse) => {
        resolveInternal = accept as (value: unknown) => void;
        rejectInternal = refuse;
      });
      let resolvePublic!: (value: unknown) => void;
      let rejectPublic!: (error: unknown) => void;
      const publicPromise = new Promise<T>((accept, refuse) => {
        resolvePublic = accept as (value: unknown) => void;
        rejectPublic = refuse;
      });
      // Suppress unhandled rejections on both channels without touching the custom .then override.
      void Promise.prototype.catch.call(internalPromise, () => undefined);
      void publicPromise.catch(() => undefined);
      Object.defineProperties(internalPromise, {
        then: {
          configurable: true,
          value: publicPromise.then.bind(publicPromise),
        },
        catch: {
          configurable: true,
          value: publicPromise.catch.bind(publicPromise),
        },
        finally: {
          configurable: true,
          value: publicPromise.finally.bind(publicPromise),
        },
      });
      const request: AsyncRequest = {
        controller,
        internalPromise,
        publicPromise,
        resolveInternal,
        rejectInternal,
        resolvePublic,
        rejectPublic,
        invoke: externInvoke(host, command, declaration, builtin, values),
      };
      waiting = request;
      lifecycle.applyBuiltinLifetime(builtin, epoch, job);
      return internalPromise;
    }

    const context = createTaskContext(
      host,
      name,
      () => active(),
      () => ensureSegment(active()),
      makeRequest
    );

    return job;
  }
  lifecycle = createTaskLifecycle<A, R>(policy, lifetime, createJob);
  return lifecycle.group;
}

/** One declaration in one logical owner. All groups in a domain use the same host queue. */
export function createTaskGroup<A extends readonly unknown[], R>(
  host: TaskHost,
  name: string,
  { policy }: { policy: TaskPolicy },
  execute: ((task: TaskContext, ...args: A) => Promise<R>) | IteratorTaskFactory<A, R>,
  lifetime: 'instance' | 'view' = 'instance'
): TaskGroup<A, R> {
  if (policy !== 'latest' && policy !== 'parallel' && policy !== 'serial')
    throw new TypeError(`[Core] Unsupported task policy for ${name}`);
  if (lifetime !== 'view' && lifetime !== 'instance')
    throw new TypeError(`[Core] Unsupported task lifetime for ${name}`);
  if (isTaskFactory<IteratorTaskBody<A, R>>(execute))
    return createIteratorTaskGroup(host, name, { policy }, execute, lifetime);
  if (typeof execute === 'function')
    return createAsyncTaskGroup(host, name, { policy }, execute, lifetime);
  throw new TypeError(`[Core] ${name} requires a task function`);
}

export function scheduleTaskDelay(
  milliseconds: number,
  callback: () => void,
  invokeInCallbackScope?: (fn: () => void) => void
): { cancel(): void } {
  const context = getActiveRuntimeDelayContext();
  if (context) return context.scheduleDelay(milliseconds, callback);
  if (invokeInCallbackScope) {
    let task: { cancel(): void } | undefined;
    invokeInCallbackScope(() => {
      task = getActiveRuntimeDelayContext()?.scheduleDelay(milliseconds, callback);
    });
    if (task) return task;
  }
  const timeout = setTimeout(callback, milliseconds);
  return { cancel: () => clearTimeout(timeout) };
}
