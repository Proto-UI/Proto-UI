export { bindScrollSurface } from './bind-scroll-surface';
export type StyleEntry = readonly [value: string, priority: string];
export const clampRatio = (value: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
export const readStyleProp = (target: HTMLElement, name: string): StyleEntry => [
  target.style.getPropertyValue(name),
  target.style.getPropertyPriority(name),
];
export const writeStyleProp = (
  target: HTMLElement,
  name: string,
  [value, priority]: StyleEntry
) => {
  if (
    target.style.getPropertyValue(name) === value &&
    target.style.getPropertyPriority(name) === priority
  )
    return;
  if (value) target.style.setProperty(name, value, priority);
  else target.style.removeProperty(name);
};

export interface ScrollLayoutFrame {
  readonly generation: number;
  readonly revision: number;
  readonly root: HTMLElement;
  readonly measurable: boolean;
}
export interface ScrollGeometryHost {
  current(): ScrollLayoutFrame | undefined;
  listen(signal: AbortSignal, listener: (frame: ScrollLayoutFrame) => void): void;
}
export interface ScrollSample {
  readonly generation: number;
  readonly revision: number;
  readonly position: number;
  readonly viewportRatio: number;
  readonly atStart: boolean;
  readonly atEnd: boolean;
}
export interface WindowSample {
  readonly generation: number;
  readonly revision: number;
  readonly start: number;
  readonly end: number;
  readonly keys: readonly string[];
  readonly available: boolean;
}

export function bindScroll(
  geometry: ScrollGeometryHost,
  root: HTMLElement,
  signal: AbortSignal,
  axis: string,
  read: () => { preserveAnchor?: boolean; position?: number },
  report?: (facts: ScrollSample) => void,
  keyed = false
) {
  const vertical = axis === 'vertical';
  const offset = vertical ? 'scrollTop' : 'scrollLeft';
  const size = vertical ? 'clientHeight' : 'clientWidth';
  const extent = vertical ? 'scrollHeight' : 'scrollWidth';
  const overflow = vertical ? 'overflow-y' : 'overflow-x';
  const prevOverflow = readStyleProp(root, overflow);
  const prevAnchor = readStyleProp(root, 'overflow-anchor');
  writeStyleProp(root, overflow, ['auto', '']);
  writeStyleProp(root, 'overflow-anchor', ['none', '']);
  let previous: { head: Element | null; size: number; extent: number } | undefined;
  let requested: number | undefined;
  let last: ScrollSample | undefined;
  const update = () => {
    const frame = geometry.current();
    if (!frame?.measurable) return;
    const { preserveAnchor, position } = read();
    const head = keyed ? null : root.firstElementChild;
    const length = root[extent];
    const viewport = root[size];
    const range = Math.max(0, length - viewport);
    if (position !== undefined && Number.isFinite(position) && position !== requested)
      root[offset] = clampRatio(position) * range;
    else if (
      preserveAnchor &&
      previous?.head &&
      head !== previous.head &&
      previous.head.parentNode === root &&
      previous.size === viewport &&
      root[offset] < previous.extent - viewport - 1 &&
      length > previous.extent
    )
      root[offset] += length - previous.extent;
    requested = position;
    const at = root[offset];
    previous = { head, size: viewport, extent: length };
    const next: ScrollSample = {
      generation: frame.generation,
      revision: frame.revision,
      position: range ? clampRatio(at / range) : 0,
      viewportRatio: length ? Math.min(1, viewport / length) : 1,
      atStart: at <= 1,
      atEnd: at >= range - 1,
    };
    if (
      !last ||
      next.revision !== last.revision ||
      next.position !== last.position ||
      next.viewportRatio !== last.viewportRatio ||
      next.atEnd !== last.atEnd ||
      next.atStart !== last.atStart
    ) {
      last = next;
      report?.(next);
    }
  };
  geometry.listen(signal, update);
  root.addEventListener('scroll', update, { signal });
  const mutations = new MutationObserver(() => {
    if (!signal.aborted) update();
  });
  mutations.observe(root, { childList: true });
  signal.addEventListener(
    'abort',
    () => {
      mutations.disconnect();
      writeStyleProp(root, overflow, prevOverflow);
      writeStyleProp(root, 'overflow-anchor', prevAnchor);
    },
    { once: true }
  );
}

export function windowRange(
  count: number,
  start: number,
  end: number,
  overscan: number,
  limit: number
) {
  if (
    ![start, end, overscan, limit].every(Number.isSafeInteger) ||
    overscan < 0 ||
    limit < 1 ||
    limit > 10000 ||
    end - start > limit ||
    start < 0 ||
    end < start ||
    end > count
  )
    return;
  let from = Math.max(0, start - overscan);
  let to = Math.min(count, end + overscan);
  if (to - from > limit) {
    from = Math.max(0, start - Math.floor((limit - (end - start)) / 2));
    to = Math.min(count, from + limit);
  }
  return { start: from, end: to };
}

export interface WindowRequest {
  readonly generation: number;
  readonly revision: number;
  readonly start: number;
  readonly end: number;
  readonly keys: readonly string[];
}
export interface WindowInputs {
  keys: readonly string[];
  itemExtent: number;
  overscan?: number;
  limit?: number;
  preserveAnchor?: boolean;
}
const sameKeys = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((k, i) => k === b[i]);

export class WindowCoordinator {
  #lease?: { isCurrent(): boolean; release(): void };
  #generation = 0;
  #revision = -1;
  #overscan = 2;
  #limit = 100;
  #keys: readonly string[] = [];
  #extent = 0;
  #valid = false;
  #status: 'idle' | 'requesting' | 'committed' | 'unavailable' = 'idle';
  #rejected = false;
  #hasRenderer = false;
  #request: WindowRequest | null = null;
  #committed: WindowRequest | null = null;
  #vertical = true;
  #refresh?: () => void;
  #frame?: () => ScrollLayoutFrame | undefined;
  #report?: (facts: WindowSample) => void;
  #anchor?: number;
  #failedAt = -1;

  get request() {
    return this.#request;
  }
  get committed() {
    return this.#committed;
  }
  get trackStyle() {
    return {
      position: 'relative' as const,
      [this.#vertical ? 'height' : 'width']:
        `${this.#valid ? this.#keys.length * this.#extent : 0}px`,
    };
  }
  rowStyle(index: number) {
    return {
      position: 'absolute' as const,
      [this.#vertical ? 'height' : 'width']: `${this.#extent}px`,
      [this.#vertical ? 'top' : 'left']: `${index * this.#extent}px`,
    };
  }
  acquireMaterializer(onRetired: () => void) {
    if (this.#lease) throw new Error('Window already has an active materializer');
    const lease = Object.freeze({
      isCurrent: () => this.#lease === lease,
      release: () => {
        if (!lease.isCurrent()) return;
        this.#lease = undefined;
        ++this.#generation;
        this.#request = this.#committed = null;
        this.#status = 'idle';
        this.#rejected = this.#valid = false;
        this.#revision = this.#failedAt = -1;
        this.#keys = [];
        this.#anchor = this.#frame = this.#report = this.#refresh = undefined;
        onRetired();
      },
    });
    this.#lease = lease;
    return lease;
  }
  configure({ keys, itemExtent, overscan = 2, limit = 100 }: WindowInputs, revision: number) {
    const valid =
      Number.isFinite(itemExtent) &&
      itemExtent > 0 &&
      Number.isFinite(keys.length * itemExtent) &&
      Number.isSafeInteger(overscan) &&
      overscan >= 0 &&
      Number.isSafeInteger(limit) &&
      limit >= 1 &&
      limit <= 10000 &&
      keys.every((k) => typeof k === 'string' && k.length > 0) &&
      new Set(keys).size === keys.length;
    if (
      revision !== this.#revision ||
      valid !== this.#valid ||
      !sameKeys(this.#keys, keys) ||
      !Object.is(itemExtent, this.#extent) ||
      overscan !== this.#overscan ||
      limit !== this.#limit
    ) {
      ++this.#generation;
      this.#keys = Object.freeze([...keys]);
      this.#revision = revision;
      this.#extent = itemExtent;
      this.#overscan = overscan;
      this.#limit = limit;
      this.#valid = valid;
      this.#request = this.#committed = null;
      this.#status = 'idle';
      this.#rejected = false;
    }
    return valid;
  }
  propose(start: number, end: number): WindowRequest | null {
    if (!this.#lease?.isCurrent()) return null;
    const range =
      this.#valid && windowRange(this.#keys.length, start, end, this.#overscan, this.#limit);
    if (!range) {
      this.#clear();
      return null;
    }
    if (this.#request?.start === range.start && this.#request.end === range.end)
      return this.#request;
    this.#status = 'requesting';
    this.#request = Object.freeze({
      ...range,
      generation: ++this.#generation,
      revision: this.#revision,
      keys: Object.freeze(this.#keys.slice(range.start, range.end)),
    });
    this.#refresh?.();
    return this.#request;
  }
  #accepts(req: WindowRequest) {
    return (
      this.#lease?.isCurrent() &&
      req === this.#request &&
      req.generation === this.#generation &&
      req.revision === this.#revision &&
      this.#status === 'requesting'
    );
  }
  commit(req: WindowRequest, materializedKeys: readonly string[]) {
    if (!this.#accepts(req) || !sameKeys(req.keys, materializedKeys)) return false;
    this.#committed = req;
    this.#status = 'committed';
    this.#failedAt = -1;
    const frame = this.#frame?.();
    if (frame) {
      if (this.#anchor !== undefined)
        frame.root[this.#vertical ? 'scrollTop' : 'scrollLeft'] = this.#anchor;
      this.#anchor = undefined;
      this.#report?.({
        generation: frame.generation,
        revision: frame.revision,
        start: req.start,
        end: req.end,
        keys: req.keys,
        available: true,
      });
    }
    return true;
  }
  #clear() {
    if (this.#status === 'unavailable') return;
    this.#request = this.#committed = null;
    this.#status = 'unavailable';
    this.#anchor = undefined;
    this.#refresh?.();
  }
  reject(req: WindowRequest) {
    if (this.#accepts(req)) {
      this.#rejected = true;
      this.#clear();
    }
  }
  retry() {
    this.#rejected = false;
    this.#failedAt = -1;
    this.#request = this.#committed = null;
    this.#status = 'idle';
  }
  retireMaterializer() {
    this.#lease?.release();
  }
  attach(
    geometry: ScrollGeometryHost,
    root: HTMLElement,
    signal: AbortSignal,
    axis: string,
    read: () => WindowInputs,
    refresh: () => void,
    report?: (facts: WindowSample) => void
  ) {
    if (signal.aborted) return;
    const life = new AbortController();
    const lease = this.acquireMaterializer(() => life.abort());
    this.#hasRenderer = false;
    this.#vertical = axis === 'vertical';
    const offset = this.#vertical ? 'scrollTop' : 'scrollLeft';
    const size = this.#vertical ? 'clientHeight' : 'clientWidth';
    this.#refresh = refresh;
    this.#report = report;
    this.#frame = () => geometry.current();
    const update = () => {
      const frame = geometry.current();
      if (!frame || !lease.isCurrent()) return;
      const inputs = read();
      const { keys, itemExtent, preserveAnchor } = inputs;
      const old = this.#keys;
      const extent = this.#extent;
      const viewport = root[size];
      const at = root[offset];
      const first = Math.floor(at / extent);
      if (!this.configure(inputs, frame.revision) || !frame.measurable) {
        this.#clear();
        return;
      }
      if (
        preserveAnchor &&
        extent === itemExtent &&
        keys.length > old.length &&
        old[0] !== keys[0] &&
        first >= 0 &&
        first < old.length &&
        at + viewport < old.length * extent - 1
      ) {
        const idx = keys.indexOf(old[first]!);
        if (idx > first) this.#anchor = at + (idx - first) * extent;
      }
      if (this.#rejected) return;
      const start = Math.max(0, this.#anchor ?? at);
      this.propose(
        Math.min(keys.length, Math.floor(start / itemExtent)),
        Math.min(keys.length, Math.ceil((start + viewport) / itemExtent))
      );
    };
    geometry.listen(life.signal, update);
    root.addEventListener('scroll', update, { signal: life.signal });
    signal.addEventListener('abort', lease.release, { once: true, signal: life.signal });
  }
  commitDOM(rendered: WindowRequest | null, hasRenderer: boolean) {
    const frame = this.#frame?.();
    if (!frame || this.#revision !== frame.revision) return;
    if (hasRenderer !== this.#hasRenderer) {
      this.#hasRenderer = hasRenderer;
      if (this.#rejected && hasRenderer) {
        this.retry();
        this.#refresh?.();
        return;
      }
    }
    if (this.#request !== rendered) return;
    const track = frame.root.firstElementChild;
    if (!rendered) {
      if (
        this.#status === 'unavailable' &&
        !track?.childElementCount &&
        this.#failedAt !== frame.revision
      ) {
        this.#failedAt = frame.revision;
        this.#report?.({
          generation: frame.generation,
          revision: frame.revision,
          start: 0,
          end: 0,
          keys: Object.freeze([]),
          available: false,
        });
      }
      return;
    }
    if (!hasRenderer && this.#status === 'committed') {
      this.#rejected = true;
      this.#clear();
      return;
    }
    if (!this.#accepts(rendered)) return;
    if (
      !hasRenderer ||
      !track ||
      !this.commit(
        rendered,
        Array.from(track.children, (n) => n.getAttribute('data-window-key') ?? '')
      )
    )
      this.reject(rendered);
  }
}

export class ElementWindowRows {
  #nodes = new Map<string, HTMLElement>();
  clear() {
    for (const node of this.#nodes.values()) node.remove();
    this.#nodes.clear();
  }
  render(track: HTMLElement, win: WindowCoordinator, renderItem?: (key: string) => HTMLElement) {
    const req = win.request;
    Object.assign(track.style, win.trackStyle);
    if (!req || !renderItem) {
      this.clear();
      return;
    }
    const nodes = new Map<string, HTMLElement>();
    const ids = new Map([...this.#nodes].map(([k, n]) => [n, k]));
    for (const key of req.keys) {
      let node: HTMLElement;
      try {
        node = this.#nodes.get(key) ?? renderItem(key);
      } catch (error) {
        if (win.request === req) {
          win.reject(req);
          this.clear();
        }
        throw error;
      }
      if (win.request !== req) return;
      if (
        !(node instanceof track.ownerDocument.defaultView!.HTMLElement) ||
        node === track ||
        node.contains(track) ||
        (ids.has(node) && ids.get(node) !== key)
      ) {
        win.reject(req);
        this.clear();
        return;
      }
      nodes.set(key, node);
      ids.set(node, key);
    }
    for (const [key, node] of this.#nodes) if (!nodes.has(key)) node.remove();
    let idx = req.start;
    let next = track.firstElementChild;
    for (const [key, node] of nodes) {
      node.dataset.windowKey = key;
      Object.assign(node.style, win.rowStyle(idx++));
      if (node !== next) track.insertBefore(node, next);
      next = node.nextElementSibling;
    }
    this.#nodes = nodes;
  }
}
