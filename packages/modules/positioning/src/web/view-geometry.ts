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

export class ViewGeometry {
  #generation = 1;
  #disposed = false;
  #published = -1;
  #committedRevision = -1;
  #lastQueuedRequest = -1;
  #pending: number[] = [];
  #root?: HTMLElement;
  #observer?: ResizeObserver;
  #report?: (sample: GeometrySample) => void;
  #frame?: LayoutFrame;
  #lastAck?: GeometrySample;
  #listeners = new Set<(frame: LayoutFrame) => void>();
  #inputs?: readonly unknown[];
  readonly #mode: string;

  constructor(mode = 'at-least') {
    this.#mode = mode;
  }

  revisionFor(...values: readonly unknown[]) {
    const before = this.#inputs;
    return before &&
      before.length === values.length &&
      values.every((v, i) => {
        const old = before[i];
        return (
          Object.is(v, old) ||
          (Array.isArray(v) &&
            Array.isArray(old) &&
            v.length === old.length &&
            v.every((k, j) => k === old[j]))
        );
      })
      ? this.#published
      : this.#published + 1;
  }

  publishInputs(...values: readonly unknown[]) {
    if (this.#disposed) return;
    const rev = this.revisionFor(...values);
    this.#inputs = values;
    this.publish(rev);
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

  attach(root: HTMLElement, signal: AbortSignal, report?: (sample: GeometrySample) => void) {
    if (signal.aborted) return;
    if (this.#root) this.dispose();
    this.#disposed = false;
    const epoch = this.#generation;
    this.#root = root;
    this.#report = report;
    this.#observer = new ResizeObserver(() => {
      if (
        !this.#live(epoch) ||
        this.#committedRevision !== this.#published ||
        this.#committedRevision < 0
      )
        return;
      if (!root.isConnected) {
        this.unavailable();
        return;
      }
      this.#measure(this.#committedRevision, [], true);
    });
    this.#observer.observe(root);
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
    return frame?.root.isConnected && frame.revision === this.#published ? frame : undefined;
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
      revision < 0 ||
      revision < this.#committedRevision ||
      revision > this.#published
    )
      return;
    if (!this.#root?.isConnected) {
      this.unavailable();
      return;
    }
    this.#committedRevision = revision;
    const ready = this.#pending.filter((req) => req <= revision);
    this.#pending = this.#pending.filter((req) => req > revision);
    this.#measure(revision, ready, false);
  }

  #measure(revision: number, ready: number[], resized: boolean) {
    const root = this.#root!;
    const generation = this.#generation;
    const bounds = root.getBoundingClientRect();
    const measurable = root.getClientRects().length > 0;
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
    for (const requested of ready) {
      if (!this.#live(generation)) return;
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
        width: ack ? width : 0,
        height: ack ? height : 0,
      });
      if (ack) this.#lastAck = facts;
      this.#report?.(facts);
    }
    for (const listener of this.#listeners) {
      if (this.current() !== frame) break;
      listener(frame);
    }
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    ++this.#generation;
    this.#observer?.disconnect();
    this.#observer =
      this.#root =
      this.#report =
      this.#frame =
      this.#lastAck =
      this.#inputs =
        undefined;
    this.#committedRevision = this.#published = this.#lastQueuedRequest = -1;
    this.#pending = [];
    this.#listeners.clear();
  }
}
