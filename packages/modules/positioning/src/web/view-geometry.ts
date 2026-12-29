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
interface MeasuredFrame extends LayoutFrame {
  readonly width: number;
  readonly height: number;
}

function parsePx(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(-?(?:\d+\.?\d*|\.\d+))px$/i.exec(value.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

function computedBorderBoxExtent(
  style: CSSStyleDeclaration | null | undefined,
  horizontal: boolean
): number {
  if (!style) return 0;
  const specified = parsePx(horizontal ? style.width : style.height);
  if (specified === null || specified <= 0) return 0;
  if (style.boxSizing === 'border-box') return specified;
  const before = parsePx(horizontal ? style.paddingLeft : style.paddingTop) ?? 0;
  const after = parsePx(horizontal ? style.paddingRight : style.paddingBottom) ?? 0;
  const borderBefore = parsePx(horizontal ? style.borderLeftWidth : style.borderTopWidth) ?? 0;
  const borderAfter = parsePx(horizontal ? style.borderRightWidth : style.borderBottomWidth) ?? 0;
  return (
    specified +
    Math.max(0, before) +
    Math.max(0, after) +
    Math.max(0, borderBefore) +
    Math.max(0, borderAfter)
  );
}

const REPLACED_TAGS = new Set([
  'AUDIO',
  'BUTTON',
  'CANVAS',
  'EMBED',
  'IFRAME',
  'IMG',
  'INPUT',
  'MATH',
  'OBJECT',
  'SELECT',
  'SVG',
  'TEXTAREA',
  'VIDEO',
]);
function isReplaced(root: HTMLElement): boolean {
  if (REPLACED_TAGS.has(root.tagName.toUpperCase())) return true;
  const ns = root.namespaceURI;
  return ns === 'http://www.w3.org/2000/svg' || ns === 'http://www.w3.org/1998/Math/MathML';
}

/** Untransformed border-box layout size; transforms and display:none do not change layout facts. */
function measureBorderBox(
  root: HTMLElement,
  bounds: DOMRect
): {
  measurable: boolean;
  width: number;
  height: number;
} {
  let style: CSSStyleDeclaration | null = null;
  try {
    const view =
      root.ownerDocument?.defaultView ??
      (typeof window !== 'undefined' ? (window as Window) : null);
    style = view?.getComputedStyle?.(root) ?? null;
  } catch {
    style = null;
  }
  if (style?.display === 'none') return { measurable: false, width: 0, height: 0 };
  let measurable = true;
  try {
    measurable = root.getClientRects().length > 0;
  } catch {
    measurable = false;
  }
  if (!measurable) return { measurable: false, width: 0, height: 0 };
  const computedWidth = computedBorderBoxExtent(style, true);
  const computedHeight = computedBorderBoxExtent(style, false);
  const rectWidth =
    typeof bounds.width === 'number' && Number.isFinite(bounds.width) ? bounds.width : 0;
  const rectHeight =
    typeof bounds.height === 'number' && Number.isFinite(bounds.height) ? bounds.height : 0;
  // CSS width/height are ignored on non-replaced inline boxes; offsetWidth/offsetHeight report
  // their actual untransformed layout size.
  if (style?.display === 'inline' && !isReplaced(root)) {
    const layoutWidth = root.offsetWidth;
    const layoutHeight = root.offsetHeight;
    return {
      measurable: true,
      width:
        typeof layoutWidth === 'number' && Number.isFinite(layoutWidth) && layoutWidth > 0
          ? layoutWidth
          : rectWidth,
      height:
        typeof layoutHeight === 'number' && Number.isFinite(layoutHeight) && layoutHeight > 0
          ? layoutHeight
          : rectHeight,
    };
  }
  return {
    measurable: true,
    width: computedWidth > 0 ? computedWidth : rectWidth,
    height: computedHeight > 0 ? computedHeight : rectHeight,
  };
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
  #frame?: MeasuredFrame;
  #lastAck?: GeometrySample;
  #delivering = false;
  #deferred?: { frame: MeasuredFrame; ready: number[] }[];
  #listeners = new Set<(frame: LayoutFrame) => void>();
  /** The inputs after the latest write. The host has not drawn them yet if they differ from the
   * committed ones. A view that numbers its revisions has none. */
  #liveInputs?: readonly unknown[];
  #committedInputs?: readonly unknown[];
  /** The commit of a render has begun and not ended. */
  #landing = false;
  /** Someone needed the frame while the host had still to commit. */
  #missed = false;
  readonly #mode: string;

  constructor(mode = 'at-least') {
    this.#mode = mode;
  }

  /** Called with the live inputs after a write and when a view attaches. */
  publishInputs(...inputs: readonly unknown[]) {
    if (this.#disposed) return;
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
  land() {
    this.#landing = true;
  }

  /**
   * The commit of a render that read `inputs` has ended. The render may lack a write that was
   * made before or after it, so `publish` reads the live inputs again. Without `publish`, no
   * write reaches this view and what was drawn is live.
   */
  commitRender(inputs: readonly unknown[], publish?: () => void) {
    this.#landing = false;
    if (this.#disposed) return;
    if (publish) publish();
    else this.#liveInputs = inputs;
    const unchanged = sameInputs(this.#committedInputs, inputs);
    this.#commit(this.#committedRevision + (unchanged ? 0 : 1), inputs);
  }

  /** The host has still to commit something, so the last frame is not current. */
  #waits() {
    return (
      this.#landing ||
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
    const measured = measureBorderBox(root, bounds);
    const measurable = measured.measurable;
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
    const width = measurable ? measured.width : 0;
    const height = measurable ? measured.height : 0;
    const frame = Object.freeze({ generation, revision, root, bounds, measurable, width, height });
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

  #deliver(frame: MeasuredFrame, ready: number[], errors: unknown[] | undefined) {
    const { generation, revision, root, measurable, width, height } = frame;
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
        width: ack && measurable ? width : 0,
        height: ack && measurable ? height : 0,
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
    this.#landing = this.#missed = false;
    this.#listeners.clear();
  }
}
