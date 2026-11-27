import { DisposedInstanceError, type InputLease } from './lifetime.ts';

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
  | {
      readonly status: 'queued';
      readonly completion: Promise<ActionResult>;
    };

const committed = Object.freeze({ status: 'committed' } as const);
const disposed = Object.freeze({ status: 'disposed' } as const);

export class FieldDraft<Fields extends object> {
  readonly #base: Fields;
  current: Fields;

  constructor(fields: Fields) {
    this.#base = fields;
    this.current = fields;
  }

  edit(): Fields {
    if (this.current === this.#base) this.current = { ...this.#base };
    return this.current;
  }
}

export class FieldStore<Fields extends object> {
  #fields: Fields;
  readonly #listeners = new Set<() => void>();

  constructor(fields: Fields) {
    this.#fields = fields;
  }

  readonly snapshot = (): Fields => this.#fields;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  publish(next: Fields, same: (before: Fields, after: Fields) => boolean): unknown[] | undefined {
    if (this.#fields === next || same(this.#fields, next)) return undefined;
    this.#fields = next;
    let errors: unknown[] | undefined;
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch (error) {
        (errors ??= []).push(error);
      }
    }
    return errors;
  }
}

export class SignalQueue<Inputs> {
  #effects?: Array<(inputs: Inputs) => void>;

  readonly afterCommit = (effect: () => void): void => {
    (this.#effects ??= []).push(effect);
  };

  send<T>(listener: (inputs: Inputs) => ((value: T) => void) | undefined, value: T): void {
    (this.#effects ??= []).push((inputs) => listener(inputs)?.(value));
  }

  deliver(lease: InputLease<Inputs>, errors: unknown[] | undefined): unknown[] | undefined {
    if (!this.#effects) return errors;
    for (const effect of this.#effects) {
      if (!lease.active()) {
        (errors ??= []).push(new DisposedInstanceError());
        break;
      }
      try {
        effect(lease.read());
      } catch (error) {
        (errors ??= []).push(error);
      }
    }
    return errors;
  }
}

export function finishAction<Inputs>(lease: InputLease<Inputs>): ActionResult;
export function finishAction<Inputs>(
  lease: InputLease<Inputs>,
  signals: SignalQueue<Inputs>
): ActionResult;
export function finishAction<Inputs, Fields extends object>(
  lease: InputLease<Inputs>,
  signals: SignalQueue<Inputs> | undefined,
  store: FieldStore<Fields>,
  next: Fields,
  same: (before: Fields, after: Fields) => boolean
): ActionResult;
export function finishAction<Inputs, Fields extends object>(
  lease: InputLease<Inputs>,
  signals?: SignalQueue<Inputs>,
  store?: FieldStore<Fields>,
  next?: Fields,
  same?: (before: Fields, after: Fields) => boolean
): ActionResult {
  if (!lease.active()) return disposed;
  let errors = store?.publish(next!, same!);
  if (signals) errors = signals.deliver(lease, errors);
  return errors ? { status: 'effect-failed', errors } : committed;
}

interface PendingAction {
  readonly execute: () => ActionResult;
  readonly resolve: (result: ActionResult) => void;
  readonly reject: (reason: unknown) => void;
  next?: PendingAction;
}

let running = false;
let first: PendingAction | undefined;
let last: PendingAction | undefined;

export function dispatchAction<Inputs>(
  lease: InputLease<Inputs>,
  action: (inputs: Inputs) => ActionResult | void
): ActionDispatch {
  if (!lease.active()) return disposed;
  function execute(): ActionResult {
    if (!lease.active()) return disposed;
    try {
      return action(lease.read()) ?? committed;
    } catch (error) {
      if (!(error instanceof ActionFailure)) throw error;
      return { status: 'failed', reason: error.reason, source: error.source };
    }
  }
  if (running) {
    const completion = new Promise<ActionResult>((resolve, reject) => {
      const job: PendingAction = { execute, resolve, reject };
      if (last) last.next = job;
      else first = job;
      last = job;
    });
    return { status: 'queued', completion };
  }
  running = true;
  try {
    return execute();
  } finally {
    try {
      while (first) {
        const job = first;
        first = job.next;
        if (!first) last = undefined;
        try {
          job.resolve(job.execute());
        } catch (error) {
          job.reject(error);
        }
      }
    } finally {
      running = false;
    }
  }
}

export function observeNativeAction(dispatch: ActionDispatch): void {
  const report = (error: unknown): void => {
    queueMicrotask(() => {
      throw error;
    });
  };
  const check = (result: ActionResult): void => {
    if (result.status === 'failed') report(new ActionFailure(result.reason, result.source));
    if (result.status === 'effect-failed') {
      report(new AggregateError(result.errors, 'Post-commit action delivery failed.'));
    }
  };
  if (dispatch.status === 'queued') void dispatch.completion.then(check, report);
  else check(dispatch);
}
