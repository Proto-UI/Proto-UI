import type { ScrollSample, WindowSample } from '../../prelude/authoring.d.ts';
import type { ViewGeometry } from './view-geometry.ts';

export function bindScroll(
  geometry: ViewGeometry,
  root: HTMLElement,
  signal: AbortSignal,
  axis: string,
  read: () => { preserveAnchor?: boolean; position?: number },
  report?: (facts: ScrollSample) => void,
  keyed = false
) {
  const vertical = axis === 'vertical';
  const offset = vertical ? 'scrollTop' : 'scrollLeft',
    size = vertical ? 'clientHeight' : 'clientWidth',
    extent = vertical ? 'scrollHeight' : 'scrollWidth';
  const overflow = vertical ? 'overflowY' : 'overflowX';
  const previousOverflow = root.style[overflow],
    previousAnchor = root.style.overflowAnchor;
  root.style[overflow] = 'auto';
  root.style.overflowAnchor = 'none';
  let previous: { head: Element | null; size: number; extent: number } | undefined;
  let requested: number | undefined, last: ScrollSample | undefined;
  const update = () => {
    const frame = geometry.current();
    if (!frame?.measurable) return;
    const { preserveAnchor, position } = read();
    const head = keyed ? null : root.firstElementChild,
      length = root[extent],
      viewport = root[size],
      range = Math.max(0, length - viewport);
    if (position !== undefined && Number.isFinite(position) && position !== requested)
      root[offset] = Math.max(0, Math.min(1, position)) * range;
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
    const at = root[offset],
      atEnd = at >= range - 1;
    previous = { head, size: viewport, extent: length };
    const next = {
      generation: frame.generation,
      revision: frame.revision,
      position: range ? Math.max(0, Math.min(1, at / range)) : 0,
      viewportRatio: length ? Math.min(1, viewport / length) : 1,
      atStart: at <= 1,
      atEnd,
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
      root.style[overflow] = previousOverflow;
      root.style.overflowAnchor = previousAnchor;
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
  let from = Math.max(0, start - overscan),
    to = Math.min(count, end + overscan);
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
interface WindowInputs {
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
  #frame?: () => ReturnType<ViewGeometry['current']>;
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
        this.#rejected = false;
        this.#valid = false;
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
  #accepts(request: WindowRequest) {
    return (
      this.#lease?.isCurrent() &&
      request === this.#request &&
      request.generation === this.#generation &&
      request.revision === this.#revision &&
      this.#status === 'requesting'
    );
  }
  commit(request: WindowRequest, materializedKeys: readonly string[]) {
    if (!this.#accepts(request) || !sameKeys(request.keys, materializedKeys)) return false;
    this.#committed = request;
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
        start: request.start,
        end: request.end,
        keys: request.keys,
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
  reject(request: WindowRequest) {
    if (this.#accepts(request)) {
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
    geometry: ViewGeometry,
    root: HTMLElement,
    signal: AbortSignal,
    axis: string,
    read: () => WindowInputs,
    refresh: () => void,
    report?: (facts: WindowSample) => void
  ) {
    if (signal.aborted) return;
    const lifetime = new AbortController();
    const lease = this.acquireMaterializer(() => lifetime.abort());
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
      const inputs = read(),
        { keys, itemExtent, preserveAnchor } = inputs;
      const old = this.#keys,
        extent = this.#extent,
        viewport = root[size],
        at = root[offset];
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
        const index = keys.indexOf(old[first]!);
        if (index > first) this.#anchor = at + (index - first) * extent;
      }
      if (this.#rejected) return;
      const start = Math.max(0, this.#anchor ?? at);
      this.propose(
        Math.min(keys.length, Math.floor(start / itemExtent)),
        Math.min(keys.length, Math.ceil((start + viewport) / itemExtent))
      );
    };
    geometry.listen(lifetime.signal, update);
    root.addEventListener('scroll', update, { signal: lifetime.signal });
    signal.addEventListener('abort', lease.release, { once: true, signal: lifetime.signal });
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
        Array.from(track.children, (node) => node.getAttribute('data-window-key') ?? '')
      )
    )
      this.reject(rendered);
  }
}

/** 自定义元素仅保存当前窗口的行。先验证整批节点，再改动 DOM。 */
export class ElementWindowRows {
  #nodes = new Map<string, HTMLElement>();
  clear() {
    for (const node of this.#nodes.values()) node.remove();
    this.#nodes.clear();
  }
  render(track: HTMLElement, window: WindowCoordinator, renderItem?: (key: string) => HTMLElement) {
    const request = window.request;
    Object.assign(track.style, window.trackStyle);
    if (!request || !renderItem) {
      this.clear();
      return;
    }
    const nodes = new Map<string, HTMLElement>(),
      identities = new Map([...this.#nodes].map(([k, n]) => [n, k]));
    for (const key of request.keys) {
      let node: HTMLElement;
      try {
        node = this.#nodes.get(key) ?? renderItem(key);
      } catch (error) {
        if (window.request === request) {
          window.reject(request);
          this.clear();
        }
        throw error;
      }
      if (window.request !== request) return;
      if (
        !(node instanceof track.ownerDocument.defaultView!.HTMLElement) ||
        node === track ||
        node.contains(track) ||
        (identities.has(node) && identities.get(node) !== key)
      ) {
        window.reject(request);
        this.clear();
        return;
      }
      nodes.set(key, node);
      identities.set(node, key);
    }
    for (const [key, node] of this.#nodes) if (!nodes.has(key)) node.remove();
    let index = request.start,
      next = track.firstElementChild;
    for (const [key, node] of nodes) {
      node.dataset.windowKey = key;
      Object.assign(node.style, window.rowStyle(index++));
      if (node !== next) track.insertBefore(node, next);
      next = node.nextElementSibling;
    }
    this.#nodes = nodes;
  }
}
