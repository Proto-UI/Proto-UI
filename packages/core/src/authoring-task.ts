import { PROTO_TARGETS, type ProtoTarget } from './targets.ts';
import { createHandle } from './handle.ts';
import { bindings } from './authoring-bindings.ts';
import { isTaskFactory, type TaskExecution, type TaskYield } from './internal/task-operators.ts';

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
  externs.set(handle, builtin ? { declaration, builtin } : { declaration });
  return handle;
}

type DelayResult = Result<number, 'invalid-duration'>;
export const delay = registerExtern<[milliseconds: number], DelayResult>(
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
  readonly target: ProtoTarget;
  /** Reserve a FIFO turn in the action domain. Hold it until release, including native promise jobs. */
  enqueue(enter: (release: () => void) => void): void;
  open(): TaskSegment;
  now(): number;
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
  return new Promise((resolve, reject) => {
    const start = host.now();
    let timer: ReturnType<typeof setTimeout>;
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    function arm(remaining: number) {
      timer = setTimeout(wake, Math.min(0x7fffffff, Math.ceil(remaining)));
    }
    function wake() {
      try {
        const now = host.now();
        const remaining = ms - (now - start);
        if (remaining > 0) return arm(remaining);
        signal.removeEventListener('abort', abort);
        resolve({ kind: 'ok', value: now });
      } catch (error) {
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
  type Job = {
    epoch: AbortSignal | undefined;
    begin(): void;
    end(outcome: TaskOutcome<R>): void;
  };
  let jobs = new Set<Job>();
  let disposed = false;
  const viewOwned = lifetime === 'view';
  let view: AbortSignal | undefined;
  let usesView = viewOwned;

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
    const retired: Job[] = [];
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

  function admit(
    epoch: AbortSignal | undefined,
    args: A,
    settled?: (o: TaskOutcome<R>) => void
  ): void {
    if (!eligible(epoch)) {
      if (settled) queueMicrotask(() => settled(ownerEnded));
      return;
    }
    let turn: IteratorTurn | undefined;
    let waiting: IteratorRequest | undefined;
    let iterator: ReturnType<IteratorTaskBody<A, R>> | undefined;

    const job: Job = {
      epoch,
      begin: () => enqueueStep(),
      end(outcome) {
        const current = turn;
        turn = undefined;
        const request = waiting;
        waiting = undefined;
        request?.detach?.();
        if (request) request.reject(outcome.status === 'failed' ? outcome.error : outcome);
        request?.controller.abort(outcome.status === 'failed' ? outcome.error : outcome);
        if (settled) queueMicrotask(() => settled(outcome));
        if (outcome.status === 'failed') queueMicrotask(() => host.report(outcome.error));
        if (current) {
          try {
            current.segment.discard();
          } finally {
            current.release();
          }
        }
      },
    };

    function finish(outcome: TaskOutcome<R>): void {
      if (!jobs.delete(job)) return;
      const next = policy === 'serial' ? jobs.values().next().value : undefined;
      job.end(outcome);
      if (next && jobs.has(next)) next.begin();
    }

    function fail(error: unknown): void {
      finish({ status: 'failed', error });
    }

    function active(): IteratorTurn {
      if (!turn || !jobs.has(job) || !eligible(epoch))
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
        if (jobs.has(job) && eligible(epoch)) after();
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
        if (turn !== current || (waiting && waiting.promise !== returned)) {
          void Promise.resolve(returned).catch(() => undefined);
          if (turn === current)
            fail(new Error(`[Core] ${name} returned before its pending task command`));
          return;
        }
        if (
          waiting ||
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
          if (!jobs.has(job)) return release();
          if (!eligible(epoch)) {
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
      if (waiting)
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
        invoke: (signal: AbortSignal) => {
          if (builtin) return builtin.invoke(host, signal, ...values);
          const invoke =
            declaration.targets.includes(host.target) && host.bind(command, declaration);
          if (!invoke)
            throw new Error(`[Core] extern-unbound: ${declaration.name} on ${host.target}`);
          // Resolving a binding may synchronously unmount the view or cancel the job.
          signal.throwIfAborted();
          return invoke(signal, ...values);
        },
      };
      waiting = request;
      if (builtin?.lifetime === 'view') {
        if (!epoch) {
          finish(ownerEnded);
          throw ownerEnded;
        }
        if (!usesView) {
          usesView = true;
          retireViews();
          if (!jobs.has(job)) throw ownerEnded;
        }
      }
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
        if (waiting) {
          if (waiting.promise !== operand)
            throw new Error(`[Core] ${name} suspended before its pending task command`);
          return waiting.yielded;
        }
        const request = makePromiseRequest(operand);
        return request.yielded;
      },
    };

    const context = Object.freeze<TaskContext>({
      get: ((handle: Parameters<ReadContext['get']>[0]) =>
        active().segment.get(handle as never)) as ReadContext['get'],
      set(state, value) {
        active().segment.set(state, value);
      },
      now() {
        active();
        return host.now();
      },
      await<B extends readonly unknown[], T>(command: TaskExtern<B, T>, ...values: B): Promise<T> {
        active();
        const { declaration, builtin } = externs.get(command);
        if (!isTaskDeclaration(declaration))
          throw new TypeError(`[Core] ${name} requires a declared asynchronous task command`);
        return makeRequest(command, declaration, builtin, values);
      },
    });

    const previous = jobs.values().next().value;
    jobs.add(job);
    if (policy === 'latest' && previous) {
      jobs.delete(previous);
      previous.end(superseded);
    }
    if (jobs.has(job) && (policy !== 'serial' || !previous)) job.begin();
  }

  return {
    handle: createHandle({}) as TaskHandle<A, R>,
    start(afterCommit, args, settled) {
      const epoch = view;
      afterCommit(() => admit(epoch, args, settled));
    },
    cancel(afterCommit) {
      const epoch = view;
      afterCommit(() => {
        if (eligible(epoch)) stop(cancelled);
      });
    },
    bindView(signal) {
      if (disposed || view === signal) return;
      view?.removeEventListener('abort', endView);
      view = signal?.aborted ? undefined : signal;
      view?.addEventListener('abort', endView, { once: true });
      retireViews();
    },
    dispose() {
      disposed = true;
      view?.removeEventListener('abort', endView);
      view = undefined;
      stop(ownerEnded);
    },
  };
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
  throw new TypeError(`[Core] ${name} requires Adapter task lowering before installation`);
}
