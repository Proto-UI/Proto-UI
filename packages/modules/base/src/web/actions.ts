export class DisposedInstanceError extends Error {
  readonly code = 'disposed';
  constructor() {
    super('This component handle has been released.');
    this.name = 'DisposedInstanceError';
  }
}

export interface InputLease<I> {
  active(): boolean;
  read(): I;
}

export class PublishedInputs<I> implements InputLease<I> {
  #s?: { v: I };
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

export type ActionResult =
  | { readonly status: 'committed' }
  | { readonly status: 'failed'; readonly reason: string; readonly source: ActionSource }
  | { readonly status: 'disposed' }
  | { readonly status: 'effect-failed'; readonly errors: readonly unknown[] };
export type ActionDispatch =
  | ActionResult
  | { readonly status: 'queued'; readonly completion: Promise<ActionResult> };
export const committed = Object.freeze({ status: 'committed' } as const);
export const disposed = Object.freeze({ status: 'disposed' } as const);

export class FieldDraft<F extends object> {
  readonly #b: F;
  current: F;
  constructor(f: F) {
    this.#b = this.current = f;
  }
  edit(): F {
    return this.current === this.#b ? (this.current = { ...this.#b }) : this.current;
  }
}

export class FieldStore<F extends object> {
  #f: F;
  readonly #ls = new Set<() => void>();
  constructor(f: F) {
    this.#f = f;
  }
  readonly snapshot = () => this.#f;
  readonly subscribe = (fn: () => void) => (this.#ls.add(fn), () => void this.#ls.delete(fn));
  publish(next: F, same: (a: F, b: F) => boolean): unknown[] | undefined {
    if (this.#f === next || same(this.#f, next)) return;
    this.#f = next;
    let errs: unknown[] | undefined;
    for (const fn of this.#ls) {
      try {
        fn();
      } catch (e) {
        (errs ??= []).push(e);
      }
    }
    return errs;
  }
}

function deliver<I>(lease: InputLease<I>, fns: readonly ((i: I) => void)[], errs?: unknown[]) {
  for (const fn of fns) {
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

export class SignalQueue<I> {
  #q?: ((i: I) => void)[];
  readonly afterCommit = (fn: () => void) => void (this.#q ??= []).push(fn);
  send<T>(get: (i: I) => ((v: T) => void) | undefined, v: T) {
    (this.#q ??= []).push((i) => get(i)?.(v));
  }
  deliver(lease: InputLease<I>, errs?: unknown[]) {
    return this.#q ? deliver(lease, this.#q, errs) : errs;
  }
}

export const sendSignals = <I>(
  lease: InputLease<I>,
  ...fns: readonly ((i: I) => void)[]
): ActionResult => {
  const errors = deliver(lease, fns);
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

export function finishAction<I>(lease: InputLease<I>, signals?: SignalQueue<I>): ActionResult;
export function finishAction<I, F extends object>(
  lease: InputLease<I>,
  signals: SignalQueue<I> | undefined,
  store: FieldStore<F>,
  next: F,
  same: (a: F, b: F) => boolean
): ActionResult;
export function finishAction<I, F extends object>(
  lease: InputLease<I>,
  signals?: SignalQueue<I>,
  store?: FieldStore<F>,
  next?: F,
  same?: (a: F, b: F) => boolean
): ActionResult {
  if (!lease.active()) return disposed;
  let errors = store?.publish(next!, same!);
  if (signals) errors = signals.deliver(lease, errors);
  return errors ? { status: 'effect-failed', errors } : committed;
}

type Job = { readonly run: () => void; next?: Job };
export let deferAction: typeof dispatchAction | undefined;
let head: Job | undefined;
let tail: Job | undefined;

export const rethrowAsync = (e: unknown): void => {
  queueMicrotask(() => {
    throw e;
  });
};

function exec<I>(lease: InputLease<I>, fn: (i: I) => ActionResult | void): ActionResult {
  if (!lease.active()) return disposed;
  try {
    return fn(lease.read()) ?? committed;
  } catch (e) {
    if (!(e instanceof ActionFailure)) throw e;
    return { status: 'failed', reason: e.reason, source: e.source };
  }
}

export const dispatchViewCleanup = <I>(
  lease: InputLease<I>,
  fn: (i: I) => ActionResult | void
): ActionDispatch => (deferAction ? exec(lease, fn) : dispatchAction(lease, fn));

export function dispatchAction<I>(
  lease: InputLease<I>,
  fn: (i: I) => ActionResult | void
): ActionDispatch {
  if (deferAction) {
    if (!lease.active()) return disposed;
    return {
      status: 'queued',
      completion: new Promise<ActionResult>((resolve, reject) => {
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

export function observeNativeActions(...outcomes: ActionDispatch[]): void {
  let first: { e: unknown } | undefined;
  for (let i = 0; i < outcomes.length; i++) {
    const o = outcomes[i]!;
    if (i > 0 && o.status === 'disposed') continue;
    try {
      observeNativeAction(o);
    } catch (e) {
      if (!first) first = { e };
      else rethrowAsync(e);
    }
  }
  if (first) throw first.e;
}

export function observeNativeAction(o: ActionDispatch): void {
  if (o.status === 'disposed') throw new DisposedInstanceError();
  if (o.status === 'failed') throw new ActionFailure(o.reason, o.source);
  if (o.status === 'effect-failed')
    throw new AggregateError(o.errors, 'Post-commit delivery failed.');
  if (o.status === 'queued') void o.completion.then(observeNativeAction).catch(rethrowAsync);
}

export function observeCallback(o: ActionDispatch): void {
  if (o.status === 'queued') void o.completion.then(observeCallback).catch(rethrowAsync);
  else if (o.status !== 'disposed') observeNativeAction(o);
}
