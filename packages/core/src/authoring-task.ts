import { createHandle } from './handle.ts';
import { bindings } from './authoring-bindings.ts';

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

const targets = ['react', 'gpui', 'vue2', 'vue3', 'web-components', 'flutter'] as const;
type Target = (typeof targets)[number];
type ExternDecl = Readonly<{
  name: string;
  effect: string;
  lifetime: string;
  async: boolean;
  targets: readonly Target[];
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

export function declareExtern<A extends readonly unknown[], R>(decl: TaskExternDecl): TaskExtern<A, R>;
export function declareExtern<A extends readonly unknown[], R>(decl: ExternDecl): ExternHandle<A, R>;
export function declareExtern<A extends readonly unknown[], R>(decl: ExternDecl): ExternHandle<A, R> {
  return registerExtern<A, R>(decl);
}

function registerExtern<A extends readonly unknown[], R>(
  decl: TaskExternDecl, builtin: Builtin<A, R>
): TaskExtern<A, R>;
function registerExtern<A extends readonly unknown[], R>(decl: ExternDecl): ExternHandle<A, R>;
function registerExtern<A extends readonly unknown[], R>(
  decl: ExternDecl, builtin?: Builtin<A, R>
): ExternHandle<A, R> {
  if (!decl.targets.length || !decl.targets.every((target) => targets.includes(target)))
    throw new TypeError(`[Core] Invalid extern targets for ${decl.name}`);
  const handle = createHandle({}) as ExternHandle<A, R>;
  const declaration = Object.freeze({ ...decl, targets: Object.freeze([...decl.targets]) });
  externs.set(handle, builtin ? { declaration, builtin } : { declaration });
  return handle;
}

type DelayResult = Result<number, 'invalid-duration'>;
export const delay = registerExtern<[milliseconds: number], DelayResult>({
  name: 'delay', effect: 'after-state-commit', lifetime: 'task', async: true, targets,
}, { lifetime: 'view', invoke: waitFor });

export interface TaskSegment extends ReadContext {
  readonly set: TaskContext['set'];
  /** Consume this segment, publishing its writes and delivering its effects. */
  commit(): void;
  discard(): void;
}

export interface TaskHost {
  readonly target: Target;
  /** Reserve a FIFO turn in the action domain. Hold it until release, including native promise jobs. */
  enqueue(enter: (release: () => void) => void): void;
  open(): TaskSegment;
  now(): number;
  bind<A extends readonly unknown[], R>(
    command: TaskExtern<A, R>, declaration: TaskExternDecl
  ): ((signal: AbortSignal, ...args: A) => R | PromiseLike<R>) | undefined;
  report(error: unknown): void;
}

function waitFor(host: TaskHost, signal: AbortSignal, ms: number): DelayResult | Promise<DelayResult> {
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
  void Promise.resolve(result).then((value) => accept?.(value), (error) => reject?.(error));
  return () => { accept = reject = undefined; };
}

const cancelled = Object.freeze({ status: 'cancelled' } as const);
const superseded = Object.freeze({ status: 'superseded' } as const);
const ownerEnded = Object.freeze({ status: 'owner-ended' } as const);
type Retirement = typeof cancelled | typeof superseded | typeof ownerEnded;
export type TaskOutcome<R> = Retirement
  | { readonly status: 'completed'; readonly value: R }
  | { readonly status: 'failed'; readonly error: unknown };
export type TaskPolicy = 'latest' | 'parallel' | 'serial';
type PostCommit = (effect: () => void) => void;
export interface TaskGroup<A extends readonly unknown[], R> {
  readonly handle: TaskHandle<A, R>;
  start(afterCommit: PostCommit, args: A, settled?: (outcome: TaskOutcome<R>) => void): void;
  cancel(afterCommit: PostCommit): void;
  bindView(signal: AbortSignal | undefined): void;
  dispose(): void;
}

interface Turn {
  segment: TaskSegment;
  release: () => void;
  open: boolean;
  issue?: () => void;
}
interface Request {
  controller: AbortController;
  detach?: () => void;
}

/** One declaration in one logical owner. All groups in a domain use the same host queue. */
export function createTaskGroup<A extends readonly unknown[], R>(
  host: TaskHost,
  name: string,
  { policy }: { policy: TaskPolicy },
  execute: (task: TaskContext, ...args: A) => Promise<R>,
  lifetime: 'instance' | 'view' = 'instance'
): TaskGroup<A, R> {
  if (policy !== 'latest' && policy !== 'parallel' && policy !== 'serial')
    throw new TypeError(`[Core] Unsupported task policy for ${name}`);
  type Job = { epoch: AbortSignal | undefined; begin(): void; end(outcome: TaskOutcome<R>): void };
  let jobs = new Set<Job>();
  let disposed = false;
  let viewOwned = lifetime === 'view';
  let view: AbortSignal | undefined;

  function stop(reason: Retirement) {
    if (!jobs.size) return;
    // Withdraw the whole batch before abort listeners can submit replacement work.
    const retired = jobs;
    jobs = new Set();
    for (const job of retired) job.end(reason);
  }

  function endView() {
    view = undefined;
    if (viewOwned) stop(ownerEnded);
  }

  function eligible(epoch: AbortSignal | undefined) {
    return !disposed && (!viewOwned || (epoch !== undefined && epoch === view && !epoch.aborted));
  }

  function acquireView() {
    if (viewOwned) return;
    viewOwned = true;
    const head = jobs.values().next().value;
    const retired: Job[] = [];
    // Remove every stale invocation before its abort listeners can reenter.
    for (const job of jobs) {
      if (eligible(job.epoch)) continue;
      jobs.delete(job);
      retired.push(job);
    }
    const next = policy === 'serial' && head && !jobs.has(head) ? jobs.values().next().value : undefined;
    for (const job of retired) job.end(ownerEnded);
    if (next && jobs.has(next)) next.begin();
  }

  function admit(epoch: AbortSignal | undefined, args: A, settled?: (o: TaskOutcome<R>) => void) {
    if (!eligible(epoch)) {
      if (settled) queueMicrotask(() => settled(ownerEnded));
      return;
    }
    let turn: Turn | undefined;
    let waiting: Request | undefined;
    const job: Job = {
      epoch,
      begin: () => enqueue(),
      end(outcome) {
        const current = turn;
        turn = undefined;
        const request = waiting;
        waiting = undefined;
        request?.detach?.();
        if (settled) queueMicrotask(() => settled(outcome));
        if (outcome.status === 'failed') queueMicrotask(() => host.report(outcome.error));
        request?.controller.abort(outcome.status === 'failed' ? outcome.error : outcome);
        if (current) {
          try { current.segment.discard(); } finally { current.release(); }
        }
      },
    };

    function finish(outcome: TaskOutcome<R>) {
      if (!jobs.delete(job)) return;
      const next = policy === 'serial' ? jobs.values().next().value : undefined;
      job.end(outcome);
      if (next && jobs.has(next)) next.begin();
    }
    function fail(error: unknown) {
      finish({ status: 'failed', error });
    }
    function active(): Turn {
      if (!turn?.open || !jobs.has(job) || !eligible(epoch))
        throw new Error(`[Core] ${name} has no active task segment`);
      return turn;
    }

    function issue<B extends readonly unknown[], T>(
      command: TaskExtern<B, T>, declaration: TaskExternDecl, builtin: Builtin<B, T> | undefined,
      values: B, resolve: (value: T) => void
    ) {
      const request: Request = { controller: new AbortController() };
      waiting = request;
      const { signal } = request.controller;
      let result: T | PromiseLike<T>;
      if (builtin) {
        result = builtin.invoke(host, signal, ...values);
      } else {
        const invoke = declaration.targets.includes(host.target) && host.bind(command, declaration);
        if (!invoke) throw new Error(`[Core] extern-unbound: ${declaration.name} on ${host.target}`);
        if (signal.aborted) return;
        result = invoke(signal, ...values);
      }
      const detach = observe<T>(result, (value) => {
        waiting = undefined;
        enqueue(() => resolve(value));
      }, fail);
      if (waiting === request) request.detach = detach;
      else detach(); // Synchronous host reentry retired this invocation during issue.
    }

    const context = Object.freeze<TaskContext>({
      get(handle) { return active().segment.get(handle); },
      set(state, value) { active().segment.set(state, value); },
      now() { active(); return host.now(); },
      await<B extends readonly unknown[], T>(command: TaskExtern<B, T>, ...values: B): Promise<T> {
        const current = active();
        const { declaration, builtin } = externs.get(command);
        if (!isTaskDeclaration(declaration))
          throw new TypeError(`[Core] ${name} requires a declared asynchronous task command`);
        // Revoking stale work can synchronously call an abort listener.
        current.open = false;
        if (builtin?.lifetime === 'view') {
          acquireView();
          if (!jobs.has(job)) throw ownerEnded;
        }
        return new Promise<T>((resolve) => {
          current.issue = () => issue(command, declaration, builtin, values, resolve);
        });
      },
    });

    function publish(current: Turn, after: () => void) {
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

    function seal(current: Turn) {
      current.open = false;
      if (turn !== current) return;
      if (!eligible(epoch)) return finish(ownerEnded);
      if (current.issue) return publish(current, current.issue);
      // A native return or throw already queued the body promise reaction. A further
      // suspension without an owned boundary cannot keep a writable turn alive.
      queueMicrotask(() => {
        if (turn === current) fail(new Error(`[Core] Unsupported untracked suspension in ${name}`));
      });
    }

    function enqueue(resume?: () => void) {
      try {
        host.enqueue((release) => {
          if (!jobs.has(job)) return release();
          if (!eligible(epoch)) { finish(ownerEnded); return release(); }
          let segment: TaskSegment;
          try { segment = host.open(); } catch (error) { fail(error); return release(); }
          const current: Turn = { segment, release, open: !resume };
          turn = current;
          if (resume) {
            // Resolving the private native promise queues its await reaction between
            // these two jobs. No unrelated queued callback gets the writable view.
            queueMicrotask(() => { current.open = true; });
            resume();
            queueMicrotask(() => seal(current));
            return;
          }
          try {
            void execute(context, ...args).then((value) => {
              if (!jobs.has(job)) return;
              if (!turn) return fail(new Error(`[Core] ${name} returned with an outstanding command`));
              if (!eligible(epoch)) return finish(ownerEnded);
              publish(turn, () => finish({ status: 'completed', value }));
            }, fail);
          } catch (error) {
            fail(error);
          }
          seal(current);
        });
      } catch (error) {
        fail(error);
      }
    }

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
      afterCommit(() => { if (eligible(epoch)) stop(cancelled); });
    },
    bindView(signal) {
      if (disposed || view === signal) return;
      view?.removeEventListener('abort', endView);
      view = signal?.aborted ? undefined : signal;
      view?.addEventListener('abort', endView, { once: true });
      if (viewOwned) stop(ownerEnded);
    },
    dispose() {
      disposed = true;
      view?.removeEventListener('abort', endView);
      view = undefined;
      stop(ownerEnded);
    },
  };
}
