/**
 * Action dispatch, outcomes and published inputs for every JavaScript host.
 * Nothing here depends on a framework.
 */
export class DisposedInstanceError extends Error {
  readonly code = 'disposed';

  constructor() {
    super('This component handle has been released.');
    this.name = 'DisposedInstanceError';
  }
}

export interface InputLease<Inputs> {
  active(): boolean;
  read(): Inputs;
}

export class PublishedInputs<Inputs> implements InputLease<Inputs> {
  #snapshot: { inputs: Inputs } | undefined;

  active(): boolean {
    return this.#snapshot !== undefined;
  }

  read(): Inputs {
    if (!this.#snapshot) throw new DisposedInstanceError();
    return this.#snapshot.inputs;
  }

  publish(inputs: Inputs): void {
    if (this.#snapshot) this.#snapshot.inputs = inputs;
    else this.#snapshot = { inputs };
  }

  release(): void {
    this.#snapshot = undefined;
  }
}

/** A lease over inputs the host keeps current itself, such as a reactive props object. */
export class LiveInputs<Inputs> implements InputLease<Inputs> {
  #read: (() => Inputs) | undefined;

  constructor(read: () => Inputs) {
    this.#read = read;
  }

  active(): boolean {
    return this.#read !== undefined;
  }

  read(): Inputs {
    if (!this.#read) throw new DisposedInstanceError();
    return this.#read();
  }

  release(): void {
    this.#read = undefined;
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
  | {
      readonly status: 'queued';
      readonly completion: Promise<ActionResult>;
    };

export const committed = Object.freeze({ status: 'committed' } as const);
export const disposed = Object.freeze({ status: 'disposed' } as const);

/** Field values are immutable, including token sequences. Copy on the first write. */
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
    // The instruction captures its payload. Each published event resolves the
    // active host listener, including changes committed by a preceding listener.
    (this.#effects ??= []).push((inputs) => listener(inputs)?.(value));
  }

  deliver(lease: InputLease<Inputs>, errors: unknown[] | undefined): unknown[] | undefined {
    return this.#effects ? deliverEffects(lease, this.#effects, errors) : errors;
  }
}

function deliverEffects<Inputs>(
  lease: InputLease<Inputs>,
  effects: readonly ((inputs: Inputs) => void)[],
  errors: unknown[] | undefined
): unknown[] | undefined {
  for (const effect of effects) {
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

/** The printer has already captured the payloads and published the writes. */
export function sendSignals<Inputs>(
  lease: InputLease<Inputs>,
  ...signals: readonly ((inputs: Inputs) => void)[]
): ActionResult {
  const errors = deliverEffects(lease, signals, undefined);
  return errors ? { status: 'effect-failed', errors } : committed;
}

/** Deliver the one effect of a segment whose writes are already published. A
 * listener's failure is the action's result and cannot undo the publication. */
export function sendSignal<T>(listener: ((value: T) => void) | undefined, value: T): ActionResult {
  try {
    listener?.(value);
  } catch (error) {
    return { status: 'effect-failed', errors: [error] };
  }
  return committed;
}

/** Publication precedes every signal. A callback failure cannot roll back publication. */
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

// A host callback can dispatch into another instance in this JS execution domain.
interface PendingAction {
  readonly execute: () => void;
  next?: PendingAction;
}

// Set only while an action that may call back into the host is running; standalone direct actions reference only this export.
export let deferAction: typeof dispatchAction | undefined;
let first: PendingAction | undefined;
let last: PendingAction | undefined;

/** Drain the reentry queue directly so Qt 6.12 QML still runs queued follow-up actions when returning inside finally. */
function runQueued(): void {
  try {
    // Detach each completed job so a chain of reentries retains only pending work.
    while (first) {
      const job: PendingAction = first;
      first = job.next;
      if (!first) last = undefined;
      job.execute();
    }
  } finally {
    deferAction = undefined;
  }
}

function executeAction<Inputs>(
  lease: InputLease<Inputs>,
  action: (inputs: Inputs) => ActionResult | void
): ActionResult {
  if (!lease.active()) return disposed;
  try {
    return action(lease.read()) ?? committed;
  } catch (error) {
    if (!(error instanceof ActionFailure)) throw error;
    return { status: 'failed', reason: error.reason, source: error.source };
  }
}

/** The host releases the instance and listeners right after this checkpoint; cleanup runs synchronously while its effect-triggered actions still queue. */
export function dispatchViewCleanup<Inputs>(
  lease: InputLease<Inputs>,
  action: (inputs: Inputs) => ActionResult | void
): ActionDispatch {
  return deferAction ? executeAction(lease, action) : dispatchAction(lease, action);
}

export function dispatchAction<Inputs>(
  lease: InputLease<Inputs>,
  action: (inputs: Inputs) => ActionResult | void
): ActionDispatch {
  if (deferAction) {
    if (!lease.active()) return disposed;
    return {
      status: 'queued',
      completion: new Promise<ActionResult>((resolve, reject) => {
        const job: PendingAction = {
          execute() {
            try {
              resolve(executeAction(lease, action));
            } catch (error) {
              reject(error);
            }
          },
        };
        if (last) last.next = job;
        else first = job;
        last = job;
      }),
    };
  }
  deferAction = dispatchAction;
  try {
    return executeAction(lease, action);
  } finally {
    runQueued();
  }
}

/**
 * Several registrations of one host event, for a host that takes one handler
 * per event. Each action has already run, in registration order. Each failure
 * is then reported on its own and keeps its type, as separate listeners would
 * report it: the first through the handler, the others as uncaught errors.
 */
export function observeNativeActions(...outcomes: ActionDispatch[]): void {
  let first: { error: unknown } | undefined;
  for (let i = 0; i < outcomes.length; i++) {
    const outcome = outcomes[i]!;
    // An earlier registration's listener can retire the instance mid-event; later
    // registrations then stop quietly as unbound DOM listeners do, while an already
    // released view (i === 0) still throws DisposedInstanceError.
    if (i > 0 && outcome.status === 'disposed') continue;
    try {
      observeNativeAction(outcome);
    } catch (error) {
      if (!first) first = { error };
      else
        queueMicrotask(() => {
          throw error;
        });
    }
  }
  if (first) throw first.error;
}

/** Native clicks have no return channel. Surface failures through the host error path. */
export function observeNativeAction(outcome: ActionDispatch): void {
  switch (outcome.status) {
    case 'committed':
      return;
    case 'disposed':
      throw new DisposedInstanceError();
    case 'failed':
      throw new ActionFailure(outcome.reason, outcome.source);
    case 'effect-failed':
      throw new AggregateError(outcome.errors, 'Post-commit delivery failed.');
    case 'queued':
      void outcome.completion.then(observeNativeAction).catch((error: unknown) => {
        queueMicrotask(() => {
          throw error;
        });
      });
  }
}

/** The owner may dispose before a queued internal callback runs; real action and effect failures still report to the host. */
export function observeCallback(outcome: ActionDispatch): void {
  if (outcome.status === 'queued') {
    void outcome.completion.then(observeCallback).catch((error: unknown) =>
      queueMicrotask(() => {
        throw error;
      })
    );
  } else if (outcome.status !== 'disposed') observeNativeAction(outcome);
}
