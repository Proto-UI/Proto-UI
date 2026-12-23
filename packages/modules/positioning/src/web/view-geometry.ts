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

/** What a host drew in one render: the view inputs it read, and the writes made before it. */
export interface ViewRender {
  readonly inputs: readonly unknown[];
  readonly writes: number;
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
  /** The inputs after the latest write. The host has not drawn them yet if they differ from the
   * committed ones. A view that publishes revisions has none. */
  #liveInputs?: readonly unknown[];
  #committedInputs?: readonly unknown[];
  #writes = 0;
  /** The render whose commit has begun. */
  #landing?: ViewRender;
  /** Someone needed the frame while the host had still to commit. */
  #missed = false;
  readonly #mode: string;

  constructor(mode = 'at-least') {
    this.#mode = mode;
  }

  /** The host calls this while it renders, and commits what it returns if it keeps the render. */
  rendered(...inputs: readonly unknown[]): ViewRender {
    return { inputs, writes: this.#writes };
  }

  /** Called with the live inputs after a write and when a view attaches. */
  publishInputs(...inputs: readonly unknown[]) {
    if (this.#disposed) return;
    this.#writes++;
    this.#liveInputs = inputs;
    // A host does not commit for a write that is undone before it renders, so whoever waited
    // for that commit is served now.
    if (!this.#missed || this.#waits()) return;
    const generation = this.#generation;
    queueMicrotask(() => {
      if (this.#live(generation) && this.#missed) this.#remeasure();
    });
  }

  /** The commit of a render begins. No frame is current until it has ended. */
  land(render: ViewRender) {
    this.#landing = render;
  }

  /**
   * The commit of a render has ended. What was written after the render is still to come if it
   * differs. `publish` reads that again, since this commit may have brought new props.
   */
  commitRender({ inputs, writes }: ViewRender, publish?: () => void) {
    this.#landing = undefined;
    if (this.#disposed) return;
    if (writes === this.#writes) this.#liveInputs = inputs;
    else publish?.();
    const unchanged = sameInputs(this.#committedInputs, inputs);
    this.#commit(this.#committedRevision + (unchanged ? 0 : 1), inputs);
  }

  /** The host has still to commit something, so the last frame is not current. */
  #waits() {
    return (
      this.#landing !== undefined ||
      (this.#liveInputs
        ? !sameInputs(this.#committedInputs, this.#liveInputs)
        : this.#committedRevision !== this.#published)
    );
  }

  publish(revision: number, request = revision) {
    if (this.#disposed) return;
    if (![revision, request].every((n) => Number.isSafeInteger(n) && n >= 0))
      throw new RangeError('Invalid view revision');
    if (revision < this.#published) return;
    this.#published = revision;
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

  /** Measures the committed view again, unless the host has still to commit. */
  #remeasure() {
    if (this.#committedRevision < 0) return;
    if (this.#waits()) {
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
    if (!this.#waits()) return frame;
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
    this.#commit(revision);
  }

  #commit(revision: number, inputs?: readonly unknown[]) {
    const root = this.#root;
    if (!root?.isConnected) {
      this.unavailable();
      return;
    }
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
    this.#committedInputs = this.#liveInputs = undefined;
    this.#pending = [];
    this.#missed = false;
    this.#listeners.clear();
  }
}
