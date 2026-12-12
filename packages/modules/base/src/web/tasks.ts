import { ActionFailure, rethrowAsync, type ActionDispatch, type ActionResult } from './actions';

export type TaskPolicy = 'latest' | 'parallel' | 'serial';
export type PostCommit = (effect: () => void) => void;
export type TaskOutcome<R> =
  | { readonly status: 'completed'; readonly value: R }
  | { readonly status: 'cancelled' }
  | { readonly status: 'superseded' }
  | { readonly status: 'owner-ended' }
  | Extract<ActionResult, { status: 'failed' | 'effect-failed' }>;
export interface TaskInvocation<R> {
  readonly id: symbol;
  readonly completion: Promise<TaskOutcome<R>>;
}
export type CommitTaskSegment<V> = (body: (view: V) => void) => ActionResult;
export type DispatchTaskSegment<V> = (
  enter: (commit: CommitTaskSegment<V>) => ActionResult | void
) => ActionDispatch;

export function checkTaskResult<T>(
  r: T | PromiseLike<T>,
  check: (v: unknown) => T
): T | PromiseLike<T> {
  if ((typeof r === 'object' && r !== null) || typeof r === 'function') {
    const then: unknown = (r as PromiseLike<T>).then;
    if (typeof then === 'function')
      return Promise.resolve({
        then: (ok: (v: T) => void, err: (e: unknown) => void) => Reflect.apply(then, r, [ok, err]),
      }).then(check);
  }
  return check(r);
}

export function observeNativeTask(task: TaskInvocation<unknown>): void {
  void task.completion.then((o) => {
    if (o.status === 'failed') rethrowAsync(new ActionFailure(o.reason, o.source));
    if (o.status === 'effect-failed')
      rethrowAsync(new AggregateError(o.errors, 'Post-commit task delivery failed.'));
  }, rethrowAsync);
}

const issue = Symbol('issue committed task exit');
type Cmd<T> = (signal: AbortSignal) => T | PromiseLike<T>;
type Resume<V, R, T> = (view: V, task: TaskControl<V, R>, value: T) => TaskExit<V, R>;
export type TaskSegment<V, R> = (view: V, task: TaskControl<V, R>) => TaskExit<V, R>;
export interface TaskExit<V, R> {
  readonly [issue]: (sink: Sink<V, R>) => void;
}
export interface TaskControl<V, R> {
  complete(value: R): TaskExit<V, R>;
  await<T>(command: Cmd<T>, resume: Resume<V, R, T>): TaskExit<V, R>;
}
interface Sink<V, R> {
  complete(value: R): void;
  wait<T>(command: Cmd<T>, resume: Resume<V, R, T>): void;
}
const ctrl = Object.freeze({
  complete: <V, R>(v: R): TaskExit<V, R> => ({ [issue]: (s) => s.complete(v) }),
  await: <V, R, T>(c: Cmd<T>, r: Resume<V, R, T>): TaskExit<V, R> => ({
    [issue]: (s) => s.wait(c, r),
  }),
});
const cancelled = Object.freeze({ status: 'cancelled' } as const);
const superseded = Object.freeze({ status: 'superseded' } as const);
const ownerEnded = Object.freeze({ status: 'owner-ended' } as const);

type Term<R> = TaskOutcome<R> | { status: 'defect'; error: unknown };
interface Inv<V, R> extends Sink<V, R> {
  readonly id: symbol;
  readonly resolve: (o: TaskOutcome<R>) => void;
  readonly reject: (e: unknown) => void;
  first?: TaskSegment<V, R>;
  waiting?: { ac: AbortController; detach: () => void };
  settled: boolean;
}

export class OwnedTaskGroup<V, R> {
  readonly #policy: TaskPolicy;
  readonly #dispatch: DispatchTaskSegment<V>;
  readonly #invs = new Map<symbol, Inv<V, R>>();
  readonly #viewOwned: boolean;
  #serial?: symbol;
  #advancing = false;
  #disposed = false;
  #view?: AbortSignal;
  readonly #endView = () => {
    this.#view = undefined;
    this.#stopAll(ownerEnded);
  };

  constructor(policy: TaskPolicy, dispatch: DispatchTaskSegment<V>, viewOwned = false) {
    this.#policy = policy;
    this.#dispatch = dispatch;
    this.#viewOwned = viewOwned;
  }

  bindView(signal: AbortSignal): void {
    if (this.#disposed || !this.#viewOwned || this.#view === signal) return;
    const prev = this.#view;
    prev?.removeEventListener('abort', this.#endView);
    this.#view = signal.aborted ? undefined : signal;
    this.#view?.addEventListener('abort', this.#endView, { once: true });
    if (prev) this.#stopAll(ownerEnded);
  }

  start(
    afterCommit: PostCommit,
    first: TaskSegment<V, R>,
    issued?: (t: TaskInvocation<R>) => void
  ): void {
    const view = this.#view;
    afterCommit(() => this.#admit(view, first, issued));
  }

  cancel(afterCommit: PostCommit, id?: symbol): void {
    const view = this.#view;
    afterCommit(() => {
      // An earlier effect may already have replaced this view and started new work.
      if (view !== this.#view || view?.aborted) return;
      if (id === undefined) this.#stopAll(cancelled);
      else {
        const inv = this.#invs.get(id);
        if (inv) this.#finish(inv, cancelled);
      }
    });
  }

  dispose(): void {
    this.#disposed = true;
    this.#view?.removeEventListener('abort', this.#endView);
    this.#endView();
  }

  #admit(
    view: AbortSignal | undefined,
    first: TaskSegment<V, R>,
    issued?: (t: TaskInvocation<R>) => void
  ): void {
    if (this.#disposed || (this.#viewOwned && (!view || view !== this.#view || view.aborted))) {
      issued?.({ id: Symbol(), completion: Promise.resolve(ownerEnded) });
      return;
    }
    const id = Symbol();
    let inv!: Inv<V, R>;
    const completion = new Promise<TaskOutcome<R>>((resolve, reject) => {
      inv = {
        id,
        first,
        resolve,
        reject,
        settled: false,
        complete: (value) => this.#finish(inv, { status: 'completed', value }),
        wait: (c, r) => this.#wait(inv, c, r),
      };
    });
    const prev = this.#policy === 'latest' ? this.#invs.values().next().value : undefined;
    this.#invs.set(id, inv);
    if (prev) this.#finish(prev, superseded);
    try {
      issued?.({ id, completion });
    } finally {
      if (this.#policy === 'serial') this.#advance();
      else this.#begin(inv);
    }
  }

  #begin(inv: Inv<V, R>): void {
    const first = inv.first;
    if (!first) return;
    inv.first = undefined;
    this.#run(inv, first);
  }

  #advance(): void {
    if (this.#policy !== 'serial' || this.#advancing || this.#serial !== undefined) return;
    this.#advancing = true;
    try {
      while (this.#serial === undefined) {
        const next = this.#invs.values().next().value;
        if (!next) break;
        this.#serial = next.id;
        this.#begin(next);
      }
    } finally {
      this.#advancing = false;
    }
  }

  #run(inv: Inv<V, R>, seg: TaskSegment<V, R>): void {
    const obs = (r: ActionResult) => {
      if (r.status === 'disposed') {
        this.dispose();
        this.#finish(inv, ownerEnded);
      } else if (r.status !== 'committed') this.#finish(inv, r);
    };
    const defect = (error: unknown) => this.#finish(inv, { status: 'defect', error });
    try {
      const d = this.#dispatch((commit) => {
        if (!this.#invs.has(inv.id)) return;
        let exit!: TaskExit<V, R>;
        let r: ActionResult;
        try {
          r = commit((view) => {
            exit = seg(view, ctrl);
          });
        } catch (e) {
          this.#withdraw(inv);
          this.#advance();
          throw e;
        }
        if (r.status === 'committed') {
          if (this.#invs.has(inv.id)) exit[issue](inv);
        } else obs(r);
        return r;
      });
      if (d.status === 'queued') void d.completion.then(obs, defect);
      else obs(d);
    } catch (e) {
      defect(e);
    }
  }

  #wait<T>(inv: Inv<V, R>, cmd: Cmd<T>, resume: Resume<V, R, T>): void {
    const ac = new AbortController();
    let accept: ((v: T) => void) | undefined;
    let reject: ((e: unknown) => void) | undefined;
    const detach = () => {
      accept = reject = inv.waiting = undefined;
    };
    accept = (v) => {
      detach();
      this.#run(inv, (view, task) => resume(view, task, v));
    };
    // Keep the rejection's controller until #finish aborts outstanding host work.
    reject = (error) => this.#finish(inv, { status: 'defect', error });
    inv.waiting = { ac, detach };
    try {
      void Promise.resolve(cmd(ac.signal)).then(
        (v) => accept?.(v),
        (e) => reject?.(e)
      );
    } catch (error) {
      this.#finish(inv, { status: 'defect', error });
    }
  }

  #withdraw(inv: Inv<V, R>): AbortController | undefined {
    this.#invs.delete(inv.id);
    if (this.#serial === inv.id) this.#serial = undefined;
    inv.first = undefined;
    const w = inv.waiting;
    w?.detach();
    return w?.ac;
  }

  #finish(inv: Inv<V, R>, outcome: Term<R>): void {
    if (inv.settled) return;
    inv.settled = true;
    const ac = this.#withdraw(inv);
    if (outcome.status === 'defect') inv.reject(outcome.error);
    else inv.resolve(outcome);
    ac?.abort(outcome.status === 'defect' ? outcome.error : outcome);
    this.#advance();
  }

  #stopAll(outcome: typeof cancelled | typeof ownerEnded): void {
    let acs: AbortController[] | undefined;
    for (const inv of this.#invs.values()) {
      inv.settled = true;
      const ac = this.#withdraw(inv);
      inv.resolve(outcome);
      if (ac) (acs ??= []).push(ac);
    }
    if (acs) for (const ac of acs) ac.abort(outcome);
  }
}
