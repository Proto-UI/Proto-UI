import { afterEach, describe, expect, it, vi } from 'vitest';
import { ViewGeometry, type PositionSample } from '@proto.ui/module-positioning/web';
import { OverlaySurface, type OverlayLayerInputs } from '../src/web';

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON() {},
  } as DOMRect;
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly observed = new Set<Element>();
  readonly #callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(target: Element) {
    this.observed.add(target);
  }

  unobserve(target: Element) {
    this.observed.delete(target);
  }

  disconnect() {
    this.observed.clear();
  }

  trigger() {
    this.#callback([], this as unknown as ResizeObserver);
  }
}

interface RafHarness {
  scheduledIds: number[];
  cancelledIds: number[];
  pendingCount(): number;
  flush(): void;
  invokeStale(id: number): void;
  restore(): void;
}

function stubAnimationFrames(win: Window): RafHarness {
  const originalRaf = Object.getOwnPropertyDescriptor(win, 'requestAnimationFrame');
  const originalCaf = Object.getOwnPropertyDescriptor(win, 'cancelAnimationFrame');
  let nextId = 1;
  const active = new Map<number, FrameRequestCallback>();
  const allCallbacks = new Map<number, FrameRequestCallback>();
  const scheduledIds: number[] = [];
  const cancelledIds: number[] = [];

  Object.defineProperty(win, 'requestAnimationFrame', {
    configurable: true,
    value: (cb: FrameRequestCallback) => {
      const id = nextId++;
      scheduledIds.push(id);
      active.set(id, cb);
      allCallbacks.set(id, cb);
      return id;
    },
  });

  Object.defineProperty(win, 'cancelAnimationFrame', {
    configurable: true,
    value: (id: number) => {
      cancelledIds.push(id);
      active.delete(id);
    },
  });

  return {
    scheduledIds,
    cancelledIds,
    pendingCount: () => active.size,
    flush() {
      const batch = [...active.entries()];
      active.clear();
      for (const [, cb] of batch) cb(16);
    },
    invokeStale(id: number) {
      allCallbacks.get(id)?.(16);
    },
    restore() {
      if (originalRaf) Object.defineProperty(win, 'requestAnimationFrame', originalRaf);
      else Reflect.deleteProperty(win, 'requestAnimationFrame');
      if (originalCaf) Object.defineProperty(win, 'cancelAnimationFrame', originalCaf);
      else Reflect.deleteProperty(win, 'cancelAnimationFrame');
    },
  };
}

describe('OverlaySurface capture scroll rAF coalescing', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
    FakeResizeObserver.instances = [];
    document.body.innerHTML = '';
  });

  function setupPositionedOverlay() {
    const win = document.defaultView!;
    const docEl = document.documentElement;
    const origWidth = Object.getOwnPropertyDescriptor(docEl, 'clientWidth');
    const origHeight = Object.getOwnPropertyDescriptor(docEl, 'clientHeight');
    const origResizeObserver = globalThis.ResizeObserver;

    Object.defineProperty(docEl, 'clientWidth', { configurable: true, value: 1000 });
    Object.defineProperty(docEl, 'clientHeight', { configurable: true, value: 800 });
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;

    const raf = stubAnimationFrames(win);
    cleanups.push(() => {
      raf.restore();
      globalThis.ResizeObserver = origResizeObserver;
      if (origWidth) Object.defineProperty(docEl, 'clientWidth', origWidth);
      else Reflect.deleteProperty(docEl, 'clientWidth');
      if (origHeight) Object.defineProperty(docEl, 'clientHeight', origHeight);
      else Reflect.deleteProperty(docEl, 'clientHeight');
    });

    const scrollContainer = document.createElement('div');
    const anchor = document.createElement('button');
    const owner = document.createElement('div');
    const root = document.createElement('div');
    scrollContainer.append(anchor);
    owner.append(root);
    document.body.append(scrollContainer, owner);

    let anchorTop = 100;
    const setAnchorTop = (top: number) => {
      anchorTop = top;
    };

    const anchorRect = () => makeRect(50, anchorTop, 80, 40);
    const rootRect = () => makeRect(0, 0, 120, 60);

    vi.spyOn(anchor, 'getBoundingClientRect').mockImplementation(anchorRect);
    vi.spyOn(anchor, 'getClientRects').mockImplementation(
      () => [anchorRect()] as unknown as DOMRectList
    );
    vi.spyOn(root, 'getBoundingClientRect').mockImplementation(rootRect);
    vi.spyOn(root, 'getClientRects').mockImplementation(
      () => [rootRect()] as unknown as DOMRectList
    );

    const controller = new AbortController();
    cleanups.push(() => controller.abort());

    const geometry = new ViewGeometry();
    geometry.attach(root, controller.signal);

    let inputs: OverlayLayerInputs = {
      open: true,
      shown: true,
      portal: false,
      position: { placement: 'bottom', align: 'start', avoidCollisions: false },
    };

    const reports: PositionSample[] = [];
    const surface = new OverlaySurface();
    surface.attach(
      geometry,
      root,
      owner,
      controller.signal,
      () => inputs,
      { anchor: () => [anchor] },
      undefined,
      (sample) => reports.push(sample)
    );

    geometry.publish(1);
    geometry.commit(1);

    // Find the ResizeObserver owned by OverlaySurface (observing the anchor).
    const anchorObserver = FakeResizeObserver.instances.find((obs) => obs.observed.has(anchor));

    return {
      win,
      raf,
      scrollContainer,
      anchor,
      root,
      controller,
      surface,
      reports,
      anchorObserver,
      setAnchorTop,
      setInputs: (next: OverlayLayerInputs) => {
        inputs = next;
      },
    };
  }

  it('coalesces multiple capture-phase scroll events into one animation frame', () => {
    const { raf, scrollContainer, reports, setAnchorTop } = setupPositionedOverlay();
    expect(reports).toHaveLength(1);
    expect(reports[0]!.y).toBe(140);
    reports.length = 0;

    // Dispatch multiple scroll events before the next animation frame flushes.
    setAnchorTop(120);
    scrollContainer.dispatchEvent(new Event('scroll'));
    setAnchorTop(150);
    scrollContainer.dispatchEvent(new Event('scroll'));
    setAnchorTop(180);
    document.dispatchEvent(new Event('scroll'));

    expect(raf.scheduledIds).toHaveLength(1);
    expect(raf.pendingCount()).toBe(1);
    expect(reports).toHaveLength(0);

    raf.flush();
    expect(raf.pendingCount()).toBe(0);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.y).toBe(220);

    // A subsequent scroll after the frame finishes schedules a fresh frame.
    setAnchorTop(200);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toHaveLength(2);
    expect(reports).toHaveLength(1);

    raf.flush();
    expect(reports).toHaveLength(2);
    expect(reports[1]!.y).toBe(240);
  });

  it('keeps resize and ResizeObserver updates synchronous and cancels superseded scroll frames', () => {
    const { win, raf, scrollContainer, reports, anchorObserver, setAnchorTop } =
      setupPositionedOverlay();
    expect(anchorObserver).toBeDefined();
    reports.length = 0;

    setAnchorTop(130);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
    expect(reports).toHaveLength(0);

    // Window resize updates position synchronously and cancels the pending scroll frame.
    setAnchorTop(160);
    win.dispatchEvent(new Event('resize'));
    expect(reports).toHaveLength(1);
    expect(reports[0]!.y).toBe(200);
    expect(raf.cancelledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(0);

    raf.flush();
    expect(reports).toHaveLength(1);

    // ResizeObserver updates position synchronously without queueing a scroll rAF.
    setAnchorTop(190);
    anchorObserver!.trigger();
    expect(reports).toHaveLength(2);
    expect(reports[1]!.y).toBe(230);
    expect(raf.scheduledIds).toEqual([1]);
  });

  it('cancels a pending scroll animation frame on close and leaks zero callbacks', () => {
    const { raf, scrollContainer, surface, reports, setAnchorTop } = setupPositionedOverlay();
    reports.length = 0;

    setAnchorTop(140);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(1);

    surface.close();
    expect(raf.cancelledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(0);

    // Even if a stale rAF callback fires after close, it must not measure or report.
    raf.invokeStale(1);
    expect(reports).toHaveLength(0);

    // Further scroll events after close must not schedule new frames.
    setAnchorTop(180);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
  });

  it('cancels a pending scroll animation frame on abort (unmount) and leaks zero callbacks', () => {
    const { raf, scrollContainer, controller, reports, setAnchorTop } = setupPositionedOverlay();
    reports.length = 0;

    setAnchorTop(170);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(1);

    controller.abort();
    expect(raf.cancelledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(0);

    // Even if a stale rAF callback fires after unmount, it must not measure or report.
    raf.invokeStale(1);
    expect(reports).toHaveLength(0);

    // Further scroll events after unmount must not schedule new frames.
    setAnchorTop(210);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
  });
});
