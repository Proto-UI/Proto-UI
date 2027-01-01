export class DisposedInstanceError extends Error {
  readonly code = 'disposed';
  constructor() {
    super('This component handle has been released.');
    this.name = 'DisposedInstanceError';
  }
}

export interface InputLease<I> {
  readonly viewGeneration?: number;
  active(): boolean;
  read(): I;
}

// 只有可以再次发布的输入才需要区分代次。一次性输入释放后永远失效。
export const inputGeneration = (lease: InputLease<unknown>) => lease.viewGeneration;

export class PublishedInputs<I> implements InputLease<I> {
  #s?: { v: I };
  #generation = 0;
  get viewGeneration() {
    return this.#generation;
  }
  active(): boolean {
    return this.#s !== undefined;
  }
  read(): I {
    if (!this.#s) throw new DisposedInstanceError();
    return this.#s.v;
  }
  publish(v: I): void {
    if (this.#s) this.#s.v = v;
    else this.#s = { v };
  }
  release(): void {
    this.#generation++;
    this.#s = undefined;
  }
}

export class LiveInputs<I> implements InputLease<I> {
  #r?: () => I;
  constructor(r: () => I) {
    this.#r = r;
  }
  active(): boolean {
    return this.#r !== undefined;
  }
  read(): I {
    if (!this.#r) throw new DisposedInstanceError();
    return this.#r();
  }
  release(): void {
    this.#r = undefined;
  }
}

export interface ActionSource {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}
export class ActionFailure extends Error {
  readonly reason: string;
  readonly source: ActionSource;
  constructor(reason: string, source: ActionSource) {
    super(`${source.file}:${source.start}-${source.end}: ${reason}`);
    this.name = 'ActionFailure';
    this.reason = reason;
    this.source = source;
  }
}

type ActionValue<T> = { readonly value: T } | ([T] extends [void] ? {} : never);
export type ActionResult<T = void> =
  | ({ readonly status: 'committed' } & ActionValue<T>)
  | { readonly status: 'failed'; readonly reason: string; readonly source: ActionSource }
  | { readonly status: 'disposed' }
  | ({ readonly status: 'effect-failed'; readonly errors: readonly unknown[] } & ActionValue<T>);
export type ActionDispatch<T = void> =
  | ActionResult<T>
  | { readonly status: 'queued'; readonly completion: Promise<ActionResult<T>> };
export const committed = Object.freeze({ status: 'committed' } as const);
export const disposed = Object.freeze({ status: 'disposed' } as const);

/** A return value was captured before publication; delivery failure cannot undo it. */
export function actionValue<T>(outcome: ActionResult, value: T): ActionResult<T> {
  if (outcome.status === 'committed' || outcome.status === 'effect-failed')
    return { ...outcome, value };
  return outcome;
}

type Delivery<I> = ((i: I) => void) | undefined;

function deliver<I>(lease: InputLease<I>, fns: Iterable<Delivery<I>>) {
  let errs: unknown[] | undefined;
  for (const fn of fns) {
    if (fn === undefined) continue;
    if (!lease.active()) {
      (errs ??= []).push(new DisposedInstanceError());
      break;
    }
    try {
      fn(lease.read());
    } catch (e) {
      (errs ??= []).push(e);
    }
  }
  return errs;
}

export const sendSignals = <I>(
  lease: InputLease<I>,
  ...fns: readonly Delivery<I>[]
): ActionResult => {
  const errors = deliver(lease, fns);
  return errors ? { status: 'effect-failed', errors } : committed;
};

export const sendMethodSignals = <I>(
  lease: InputLease<I>,
  current: () => boolean,
  ...fns: readonly Delivery<I>[]
): ActionResult => {
  function* pending() {
    for (const fn of fns) {
      if (!current()) return;
      yield fn;
    }
  }
  const errors = deliver(lease, pending());
  return errors ? { status: 'effect-failed', errors } : committed;
};

export const sendSignal = <T>(fn: ((v: T) => void) | undefined, v: T): ActionResult => {
  try {
    fn?.(v);
  } catch (e) {
    return { status: 'effect-failed', errors: [e] };
  }
  return committed;
};

export const finishAction = <I>(lease: InputLease<I>): ActionResult =>
  lease.active() ? committed : disposed;

type Job = { readonly run: () => void; next?: Job };
export let deferAction: typeof dispatchAction | undefined;
let head: Job | undefined;
let tail: Job | undefined;

export const rethrowAsync = (e: unknown): void => {
  queueMicrotask(() => {
    throw e;
  });
};

type AnyActionResult = ActionResult | ActionResult<unknown>;
type AnyActionDispatch =
  | AnyActionResult
  | { readonly status: 'queued'; readonly completion: Promise<AnyActionResult> };

function exec<I>(lease: InputLease<I>, fn: (i: I) => AnyActionResult | void): AnyActionResult {
  if (!lease.active()) return disposed;
  try {
    return fn(lease.read()) ?? committed;
  } catch (e) {
    if (!(e instanceof ActionFailure)) throw e;
    return { status: 'failed', reason: e.reason, source: e.source };
  }
}

export function dispatchViewCleanup<I, T>(
  lease: InputLease<I>,
  fn: (i: I) => ActionResult<T>
): ActionDispatch<T>;
export function dispatchViewCleanup<I>(
  lease: InputLease<I>,
  fn: (i: I) => ActionResult | void
): ActionDispatch;
export function dispatchViewCleanup<I>(
  lease: InputLease<I>,
  fn: (i: I) => AnyActionResult | void
): AnyActionDispatch {
  return deferAction ? exec(lease, fn) : dispatchAction(lease, fn);
}

export function dispatchAction<I, T>(
  lease: InputLease<I>,
  fn: (i: I) => ActionResult<T>
): ActionDispatch<T>;
export function dispatchAction<I>(
  lease: InputLease<I>,
  fn: (i: I) => ActionResult | void
): ActionDispatch;
export function dispatchAction<I>(
  lease: InputLease<I>,
  fn: (i: I) => AnyActionResult | void
): AnyActionDispatch {
  if (deferAction) {
    if (!lease.active()) return disposed;
    return {
      status: 'queued',
      completion: new Promise<AnyActionResult>((resolve, reject) => {
        const job: Job = {
          run() {
            try {
              resolve(exec(lease, fn));
            } catch (e) {
              reject(e);
            }
          },
        };
        tail = tail ? (tail.next = job) : (head = job);
      }),
    };
  }
  deferAction = dispatchAction;
  try {
    return exec(lease, fn);
  } finally {
    try {
      while (head) {
        const job = head;
        head = job.next;
        if (!head) tail = undefined;
        job.run();
      }
    } finally {
      deferAction = undefined;
    }
  }
}

/** Direct reentry shares the outer queue. Only its outermost owner drains deferred work. */
export function runSynchronous<I, T>(
  lease: InputLease<I>,
  run: (inputs: I) => ActionResult<T>,
  fallback: () => T,
  connected?: () => boolean
): T;
export function runSynchronous<I, T>(
  lease: InputLease<I>,
  run: (inputs: I) => ActionResult<T>
): T | undefined;
export function runSynchronous<I>(
  lease: InputLease<I>,
  run: (inputs: I) => ActionResult | void
): void;
export function runSynchronous<I>(
  lease: InputLease<I>,
  run: (inputs: I) => AnyActionResult | void,
  fallback?: () => unknown,
  connected?: () => boolean
): unknown {
  // 自定义元素在微任务中释放实例，调用返回前已重连的移动仍保留提交结果。
  const mounted = connected?.();
  const outcome = deferAction
    ? exec(lease, run)
    : dispatchAction(lease, (input) => run(input) ?? committed);
  if (outcome.status === 'effect-failed') throw outcome.errors[0];
  if (
    outcome.status !== 'committed' ||
    (fallback && (!lease.active() || (mounted && !connected?.())))
  )
    return fallback?.();
  if ('value' in outcome) return outcome.value;
}

export function observeNativeActions(...outcomes: AnyActionDispatch[]): void {
  let first: { e: unknown } | undefined;
  for (let i = 0; i < outcomes.length; i++) {
    const o = outcomes[i]!;
    try {
      if (i > 0) observeCallback(o);
      else observeNativeAction(o);
    } catch (e) {
      if (!first) first = { e };
      else rethrowAsync(e);
    }
  }
  if (first) throw first.e;
}

export function observeNativeAction(o: AnyActionDispatch): void {
  if (o.status === 'disposed') throw new DisposedInstanceError();
  if (o.status === 'failed') throw new ActionFailure(o.reason, o.source);
  if (o.status === 'effect-failed')
    throw new AggregateError(o.errors, 'Post-commit delivery failed.');
  if (o.status === 'queued') void o.completion.then(observeNativeAction).catch(rethrowAsync);
}

export function observeCallback(o: AnyActionDispatch): void {
  if (o.status === 'queued') void o.completion.then(observeCallback).catch(rethrowAsync);
  else if (o.status !== 'disposed') observeNativeAction(o);
}
