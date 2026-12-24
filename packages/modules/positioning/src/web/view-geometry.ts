export interface ViewStamp {
  readonly generation: number;
  readonly revision: number;
}
export interface GeometrySample extends ViewStamp {
  readonly requested: number;
  readonly status: 'acknowledged' | 'superseded' | 'host-unavailable';
  readonly measurable: boolean;
  readonly width: number;
  readonly height: number;
}
export interface LayoutFrame extends ViewStamp {
  readonly root: HTMLElement;
  readonly bounds: DOMRect;
  readonly measurable: boolean;
}

function sameInputs(before: readonly unknown[] | undefined, after: readonly unknown[]): boolean {
  return (
    before?.length === after.length &&
    after.every((value, index) => {
      const old = before[index];
      return (
        Object.is(value, old) ||
        (Array.isArray(value) &&
          Array.isArray(old) &&
          value.length === old.length &&
          value.every((item, at) => Object.is(item, old[at])))
      );
    })
  );
}

export class ViewGeometry {
  #generation = 1;
  #disposed = false;
  #published = -1;
  #committedRevision = -1;
  #lastQueuedRequest = -1;
  #pending: number[] = [];
  #root?: HTMLElement;
  #observer?: ResizeObserver;
  #observerDoc?: Document | null;
  #report?: (sample: GeometrySample) => void;
  #frame?: LayoutFrame;
  #lastAck?: GeometrySample;
  #delivering = false;
  #deferred?: { frame: LayoutFrame; ready: number[] }[];
  #listeners = new Set<(frame: LayoutFrame) => void>();
  /** The highest revision so far. An undone write does not free its number for another one. */
  #last = -1;
  #committedInputs?: readonly unknown[];
  #publishedInputs?: readonly unknown[];
  /** The host's latest render, and the highest revision at that time. */
  #rendered?: { revision: number; inputs: readonly unknown[]; last: number };
  /** The revision that the latest `publishInputs` took back. */
  #withdrawn = -1;
  /** Someone needed the frame while a published revision was still to commit. */
  #missed = false;
  readonly #mode: string;

  constructor(mode = 'at-least') {
    this.#mode = mode;
  }

  /** The host calls this while it renders, to know which revision it will commit. */
  revisionFor(...inputs: readonly unknown[]) {
    const revision = this.#revisionOf(inputs);
    this.#rendered = { revision, inputs, last: this.#last };
    return revision;
  }

  /** Inputs that are committed or published already keep their revision. */
  #revisionOf(inputs: readonly unknown[]) {
    if (sameInputs(this.#committedInputs, inputs)) return this.#committedRevision;
    if (sameInputs(this.#publishedInputs, inputs)) return this.#published;
    return this.#last + 1;
  }

  /** Called with the live inputs after a write, and with the rendered ones right before a commit. */
  publishInputs(...inputs: readonly unknown[]) {
    if (this.#disposed) return;
    const revision = this.#revisionOf(inputs);
    // A host that renders nothing for a write which is undone before the next render does not
    // commit either, so nothing may wait for that commit.
    const undone = revision < this.#published;
    this.#withdrawn = undone ? this.#published : -1;
    this.#published = revision;
    this.#publishedInputs = inputs;
    this.#last = Math.max(this.#last, revision);
    if (!undone || !this.#missed) return;
    const generation = this.#generation;
    queueMicrotask(() => {
      if (this.#live(generation) && this.#missed) this.#remeasure();
    });
  }

  publish(revision: number, request = revision) {
    if (this.#disposed) return;
    if (![revision, request].every((n) => Number.isSafeInteger(n) && n >= 0))
      throw new RangeError('Invalid view revision');
    if (revision < this.#published) return;
    this.#published = revision;
    this.#last = Math.max(this.#last, revision);
    if (request !== this.#lastQueuedRequest) {
      this.#lastQueuedRequest = request;
      this.#pending.push(request);
    }
  }

  #observe(root: HTMLElement, epoch: number) {
    const doc = root.ownerDocument ?? null;
    if (this.#observer && this.#observerDoc === doc) return;
    this.#observer?.disconnect();
    this.#observer = undefined;
    this.#observerDoc = doc;
    const viewObserver = doc?.defaultView?.ResizeObserver;
    const Observer =
      typeof viewObserver === 'function'
        ? viewObserver
        : typeof ResizeObserver === 'function'
          ? ResizeObserver
          : undefined;
    if (!Observer) return;
    this.#observer = new Observer(() => {
      if (this.#live(epoch)) this.#remeasure();
    });
    this.#observer.observe(root);
  }

  /** Measures the committed revision again, unless a later one is still to commit. */
  #remeasure() {
    if (this.#committedRevision < 0) return;
    if (this.#committedRevision !== this.#published) {
      this.#missed = true;
      return;
    }
    if (this.#root!.isConnected)
      this.#measure(this.#committedRevision, this.#committedInputs, true);
    else this.unavailable();
  }

  attach(root: HTMLElement, signal: AbortSignal, report?: (sample: GeometrySample) => void) {
    if (signal.aborted) return;
    if (this.#root) this.dispose();
    this.#disposed = false;
    const epoch = this.#generation;
    this.#root = root;
    this.#report = report;
    this.#observe(root, epoch);
    signal.addEventListener(
      'abort',
      () => {
        if (this.#live(epoch)) this.dispose();
      },
      { once: true }
    );
  }

  #live(epoch: number) {
    return epoch === this.#generation && !this.#disposed;
  }

  listen(signal: AbortSignal, listener: (frame: LayoutFrame) => void) {
    if (signal.aborted) return;
    this.#listeners.add(listener);
    signal.addEventListener('abort', () => this.#listeners.delete(listener), { once: true });
  }

  current(): LayoutFrame | undefined {
    const frame = this.#frame;
    if (!frame?.root.isConnected) return undefined;
    if (frame.revision === this.#published) return frame;
    this.#missed = true;
    return undefined;
  }

  unavailable() {
    if (this.#disposed || this.#root?.isConnected) return;
    this.#frame = this.#lastAck = undefined;
    const generation = this.#generation;
    const revision = Math.max(0, this.#committedRevision);
    for (const requested of this.#pending.splice(0)) {
      if (!this.#live(generation)) break;
      this.#report?.({
        generation,
        revision,
        requested,
        status: 'host-unavailable',
        measurable: false,
        width: 0,
        height: 0,
      });
    }
  }

  commit(revision: number) {
    if (
      this.#disposed ||
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      revision < this.#committedRevision ||
      revision > this.#published
    )
      return;
    const root = this.#root;
    if (!root?.isConnected) {
      this.unavailable();
      return;
    }
    // The host just published what it rendered. If that took back a write made after the render,
    // the write is still to come.
    const rendered = this.#rendered;
    const inputs = rendered?.revision === revision ? rendered.inputs : this.#publishedInputs;
    if (this.#withdrawn > (rendered?.last ?? -1)) {
      this.#published = this.#withdrawn;
      this.#publishedInputs = undefined;
    }
    this.#withdrawn = -1;
    this.#observe(root, this.#generation);
    this.#measure(revision, inputs, false);
  }

  #measure(revision: number, inputs: readonly unknown[] | undefined, resized: boolean) {
    const root = this.#root!;
    const generation = this.#generation;
    const previous = this.#frame;
    const bounds = root.getBoundingClientRect();
    const measurable = root.getClientRects().length > 0;
    // Host reads can reenter. Only their original view may claim the waiting requests.
    if (!this.#live(generation) || this.#frame !== previous) return;
    if (!root.isConnected) {
      this.unavailable();
      return;
    }
    this.#committedRevision = revision;
    this.#committedInputs = inputs;
    this.#missed = false;
    const ready: number[] = [];
    if (!resized) {
      let kept = 0;
      for (const request of this.#pending) {
        if (request <= revision) ready.push(request);
        else this.#pending[kept++] = request;
      }
      this.#pending.length = kept;
    }
    const width = measurable ? bounds.width : 0;
    const height = measurable ? bounds.height : 0;
    const frame = Object.freeze({ generation, revision, root, bounds, measurable });
    this.#frame = frame;
    const last = this.#lastAck;
    if (
      resized &&
      last?.revision === revision &&
      (last.measurable !== measurable || last.width !== width || last.height !== height)
    )
      ready.push(last.requested);
    // A callback may commit another frame while a coalesced batch is being reported.
    // The new frame is already current, but its notifications follow this entire batch.
    if (this.#delivering) {
      (this.#deferred ??= []).push({ frame, ready });
      return;
    }
    this.#delivering = true;
    let errors: unknown[] | undefined;
    try {
      errors = this.#deliver(frame, ready, errors);
      if (this.#deferred) {
        for (const next of this.#deferred) {
          errors = this.#deliver(next.frame, next.ready, errors);
        }
      }
    } finally {
      this.#deferred = undefined;
      this.#delivering = false;
    }
    if (errors?.length === 1) throw errors[0];
    if (errors) throw new AggregateError(errors, 'View subscribers failed');
  }

  #deliver(frame: LayoutFrame, ready: number[], errors: unknown[] | undefined) {
    const { generation, revision, root, bounds, measurable } = frame;
    for (const requested of ready) {
      if (!this.#live(generation)) return errors;
      const status = !root.isConnected
        ? 'host-unavailable'
        : this.#mode === 'exact' && requested !== revision
          ? 'superseded'
          : 'acknowledged';
      const ack = status === 'acknowledged';
      const facts = Object.freeze({
        generation,
        revision,
        requested,
        status,
        measurable: ack && measurable,
        width: ack && measurable ? bounds.width : 0,
        height: ack && measurable ? bounds.height : 0,
      });
      if (ack && this.#frame === frame) this.#lastAck = facts;
      try {
        this.#report?.(facts);
      } catch (error) {
        (errors ??= []).push(error);
      }
    }
    for (const listener of this.#listeners) {
      if (this.current() !== frame) break;
      try {
        listener(frame);
      } catch (error) {
        (errors ??= []).push(error);
      }
    }
    return errors;
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    ++this.#generation;
    this.#observer?.disconnect();
    this.#observer =
      this.#observerDoc =
      this.#root =
      this.#report =
      this.#frame =
      this.#lastAck =
        undefined;
    this.#committedRevision = this.#published = this.#lastQueuedRequest = -1;
    this.#last = this.#withdrawn = -1;
    this.#committedInputs = this.#publishedInputs = this.#rendered = undefined;
    this.#pending = [];
    this.#missed = false;
    this.#listeners.clear();
  }
}
