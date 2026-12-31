import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { toastClose, toastRoot, toastViewport, type ToastViewportProps } from '../src/toast';
import { measureToastElement } from '../src/toast/measure';
import { styleContains } from '../../test-utils/style';

class ProbeResizeObserver {
  static instances: ProbeResizeObserver[] = [];
  readonly callback: ResizeObserverCallback;
  readonly observed = new Set<Element>();
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    ProbeResizeObserver.instances.push(this);
  }
  observe(target: Element): void {
    this.observed.add(target);
  }
  unobserve(target: Element): void {
    this.observed.delete(target);
  }
  disconnect(): void {
    this.observed.clear();
  }
  trigger(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

let sequence = 0;
const mounted: HTMLElement[] = [];
const flush = async () => {
  for (let tick = 0; tick < 16; tick++) await Promise.resolve();
};

function registerSet() {
  const prefix = `toast-physics-${++sequence}`;
  return {
    Viewport: AdaptToWebComponent(toastViewport, { registerAs: `${prefix}-viewport` }),
    Root: AdaptToWebComponent(toastRoot, { registerAs: `${prefix}-root` }),
    Close: AdaptToWebComponent(toastClose, { registerAs: `${prefix}-close` }),
  };
}

function sizeRoot(root: HTMLElement, width: number, height: number): void {
  root.style.width = `${width}px`;
  root.style.height = `${height}px`;
  root.style.boxSizing = 'border-box';
  root.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

function createRoot(
  set: ReturnType<typeof registerSet>,
  width: number,
  height: number,
  props: Record<string, unknown> = {}
) {
  const root = new set.Root();
  sizeRoot(root, width, height);
  setElementProps(root, { defaultOpen: true, duration: 0, ...props });
  return root;
}

async function mountFixture(
  options: Pick<ToastViewportProps, 'visibleToasts' | 'gap' | 'swipeDirection' | 'expand'> = {}
) {
  const set = registerSet();
  const viewport = new set.Viewport();
  setElementProps(viewport, { duration: 0, ...options });
  document.body.append(viewport);
  mounted.push(viewport);
  await flush();
  return { set, viewport };
}

/** The hand rests between two events unless a test says how many ms pass. */
let clock = 1000;
function dispatchPointer(root: HTMLElement, type: string, x: number, y: number, after = 200): void {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 7,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: y,
  });
  Object.defineProperty(event, 'timeStamp', { value: (clock += after) });
  root.dispatchEvent(event);
}

afterEach(() => {
  for (const element of mounted.splice(0)) element.remove();
  ProbeResizeObserver.instances = [];
  vi.unstubAllGlobals();
});

describe('Base Toast stacking physics', () => {
  it('measures natural layout heights and projects cumulative stackOffset, frontHeight, and stackHeight', async () => {
    const { set, viewport } = await mountFixture();

    const oldest = createRoot(set, 120, 60);
    viewport.append(oldest);
    await flush();
    const second = createRoot(set, 120, 80);
    viewport.append(second);
    await flush();
    const third = createRoot(set, 120, 100);
    viewport.append(third);
    await flush();
    const newest = createRoot(set, 120, 70);
    viewport.append(newest);
    await flush();

    const roots = [newest, third, second, oldest];
    const apis = roots.map((root) => root.getExposes());
    expect(apis.map((api) => api.stackIndex.get())).toEqual([0, 1, 2, 3]);
    expect(apis.map((api) => api.cardHeight.get())).toEqual([70, 100, 80, 60]);
    expect(apis.map((api) => api.frontHeight.get())).toEqual([70, 70, 70, 70]);
    expect(apis.map((api) => api.stackOffset.get())).toEqual([0, 84, 198, 292]);
    expect(apis.map((api) => api.limited.get())).toEqual([false, false, false, true]);

    expect(viewport.getExposes().frontHeight.get()).toBe(70);
    expect(viewport.getExposes().stackHeight.get()).toBe(98);

    // Exposed numeric states project to live custom properties on the host.
    expect(third.style.getPropertyValue('--pui-stack-offset')).toBe('84');
    expect(newest.style.getPropertyValue('--pui-front-height')).toBe('70');
    expect(newest.style.getPropertyValue('--pui-card-height')).toBe('70');
    expect(viewport.style.getPropertyValue('--pui-front-height')).toBe('70');
    expect(viewport.style.getPropertyValue('--pui-stack-height')).toBe('98');

    viewport.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    await flush();
    expect(viewport.getExposes().expanded.get()).toBe(true);
    expect(third.getExposes().expanded.get()).toBe(true);
    expect(viewport.getExposes().stackHeight.get()).toBe(278);
    viewport.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
    await flush();
    expect(viewport.getExposes().expanded.get()).toBe(false);
    expect(viewport.getExposes().stackHeight.get()).toBe(98);

    setElementProps(viewport, { gap: 20 });
    await flush();
    expect(apis.map((api) => api.stackOffset.get())).toEqual([0, 90, 210, 310]);
    expect(viewport.getExposes().stackHeight.get()).toBe(110);
  });

  it('tracks ResizeObserver size changes, rounds to half pixels, and clears height on close and unmount', async () => {
    vi.stubGlobal('ResizeObserver', ProbeResizeObserver);
    const { set, viewport } = await mountFixture();

    const first = createRoot(set, 120, 80.3);
    viewport.append(first);
    await flush();
    expect(first.getExposes().cardHeight.get()).toBe(80.5);
    expect(viewport.getExposes().frontHeight.get()).toBe(80.5);
    expect(viewport.getExposes().stackHeight.get()).toBe(80.5);

    const firstObservers = ProbeResizeObserver.instances.filter((observer) =>
      observer.observed.has(first)
    );
    expect(firstObservers).toHaveLength(1);

    sizeRoot(first, 120, 120.2);
    firstObservers[0].trigger();
    await flush();
    expect(first.getExposes().cardHeight.get()).toBe(120);
    expect(viewport.getExposes().frontHeight.get()).toBe(120);
    expect(viewport.getExposes().stackHeight.get()).toBe(120);

    const second = createRoot(set, 120, 60);
    viewport.append(second);
    await flush();
    expect(second.getExposes().stackIndex.get()).toBe(0);
    expect(second.getExposes().stackOffset.get()).toBe(0);
    expect(first.getExposes().stackIndex.get()).toBe(1);
    expect(first.getExposes().stackOffset.get()).toBe(74);
    expect(viewport.getExposes().frontHeight.get()).toBe(60);
    expect(viewport.getExposes().stackHeight.get()).toBe(74);

    second.getExposes().close();
    await flush();
    expect(second.getExposes().stackIndex.get()).toBe(-1);
    expect(second.getExposes().cardHeight.get()).toBe(0);
    expect(second.getExposes().stackOffset.get()).toBe(0);
    expect(first.getExposes().stackIndex.get()).toBe(0);
    expect(first.getExposes().stackOffset.get()).toBe(0);
    expect(first.getExposes().frontHeight.get()).toBe(120);
    expect(viewport.getExposes().frontHeight.get()).toBe(120);
    expect(viewport.getExposes().stackHeight.get()).toBe(120);

    const third = createRoot(set, 120, 50);
    viewport.append(third);
    await flush();
    expect(first.getExposes().stackOffset.get()).toBe(64);
    expect(viewport.getExposes().stackHeight.get()).toBe(64);

    first.remove();
    await flush();
    expect(firstObservers.every((observer) => !observer.observed.has(first))).toBe(true);
  });

  it('keeps a collapsed back card natural height when its host is height-clamped', async () => {
    vi.stubGlobal('ResizeObserver', ProbeResizeObserver);
    const { set, viewport } = await mountFixture({ visibleToasts: 2 });

    const oldest = createRoot(set, 120, 40);
    viewport.append(oldest);
    await flush();
    const back = createRoot(set, 120, 100);
    viewport.append(back);
    await flush();
    const front = createRoot(set, 120, 56);
    viewport.append(front);
    await flush();

    expect(back.getExposes().stackIndex.get()).toBe(1);
    expect(back.getExposes().cardHeight.get()).toBe(100);
    expect(viewport.getExposes().frontHeight.get()).toBe(56);

    // A collapsed styled stack clamps back cards to the front card height.
    sizeRoot(back, 120, 56);
    const observer = ProbeResizeObserver.instances.find((candidate) =>
      candidate.observed.has(back)
    )!;
    observer.trigger();
    await flush();
    expect(back.getExposes().cardHeight.get()).toBe(100);
    expect(viewport.getExposes().stackHeight.get()).toBe(70);

    // Expanding releases the clamp; the retained natural height drives extents.
    sizeRoot(back, 120, 100);
    viewport.getExposes().setExpanded(true);
    await flush();
    expect(viewport.getExposes().stackHeight.get()).toBe(170);
    expect(oldest.getExposes().stackOffset.get()).toBe(184);
  });

  it('keeps all metrics at zero when the host has no measurable layout', async () => {
    const { set, viewport } = await mountFixture();
    const root = new set.Root();
    setElementProps(root, { duration: 0 });
    viewport.append(root);
    await flush();

    const api = root.getExposes();
    expect(api.cardHeight.get()).toBe(0);
    expect(api.frontHeight.get()).toBe(0);
    expect(api.stackOffset.get()).toBe(0);
    expect(viewport.getExposes().frontHeight.get()).toBe(0);
    expect(viewport.getExposes().stackHeight.get()).toBe(0);
  });

  it('returns a DOM-free zero measurement and rounds raw extents to half pixels', () => {
    expect(measureToastElement(null)).toEqual({ width: 0, height: 0 });
    expect(measureToastElement({})).toEqual({ width: 0, height: 0 });
    const element = document.createElement('div');
    sizeRoot(element, 123.4, 56.7);
    document.body.append(element);
    expect(measureToastElement(element)).toEqual({ width: 123.5, height: 56.5 });
    element.remove();
  });

  it('expands from toast-root hover and pauses the stack until the pointer leaves', async () => {
    const { set, viewport } = await mountFixture();
    const first = createRoot(set, 120, 80);
    viewport.append(first);
    await flush();
    const second = createRoot(set, 120, 60);
    viewport.append(second);
    await flush();

    expect(viewport.getExposes().expanded.get()).toBe(false);

    first.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    await flush();
    expect(viewport.getExposes().expanded.get()).toBe(true);
    expect(second.getExposes().expanded.get()).toBe(true);
    expect(viewport.getExposes().paused.get()).toBe(true);
    expect(first.getExposes().paused.get()).toBe(true);
    expect(second.getExposes().paused.get()).toBe(true);

    first.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
    await flush();
    expect(viewport.getExposes().expanded.get()).toBe(false);
    expect(viewport.getExposes().paused.get()).toBe(false);
    expect(second.getExposes().paused.get()).toBe(false);
  });

  it('supports setExpanded/toggleExpanded and keeps expand=true pinned', async () => {
    const { set, viewport } = await mountFixture();
    const root = createRoot(set, 120, 80);
    viewport.append(root);
    await flush();
    const vp = viewport.getExposes();

    vp.setExpanded(true);
    await flush();
    expect(vp.expanded.get()).toBe(true);
    expect(root.getExposes().expanded.get()).toBe(true);
    vp.setExpanded(false);
    await flush();
    expect(vp.expanded.get()).toBe(false);
    expect(root.getExposes().expanded.get()).toBe(false);

    vp.toggleExpanded();
    await flush();
    expect(vp.expanded.get()).toBe(true);
    vp.toggleExpanded();
    await flush();
    expect(vp.expanded.get()).toBe(false);

    viewport.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    await flush();
    expect(vp.expanded.get()).toBe(true);
    vp.toggleExpanded();
    await flush();
    expect(vp.expanded.get()).toBe(false);
    viewport.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    await flush();
    expect(vp.expanded.get()).toBe(true);
    viewport.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
    await flush();
    expect(vp.expanded.get()).toBe(false);

    setElementProps(viewport, { expand: true });
    await flush();
    expect(vp.expanded.get()).toBe(true);
    vp.setExpanded(false);
    await flush();
    expect(vp.expanded.get()).toBe(true);
    vp.toggleExpanded();
    await flush();
    expect(vp.expanded.get()).toBe(true);
    viewport.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
    await flush();
    expect(vp.expanded.get()).toBe(true);
    setElementProps(viewport, { expand: false });
    await flush();
    expect(vp.expanded.get()).toBe(false);
  });

  it('spreads on a tap of a finger until the next press elsewhere, and not on a swipe', async () => {
    const { set, viewport } = await mountFixture();
    const roots = [80, 60].map((height) => createRoot(set, 200, height));
    for (const root of roots) {
      viewport.append(root);
      await flush();
    }
    const send = async (target: EventTarget, type: string, clientX = 100) => {
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: type !== 'pointerenter' && type !== 'pointerleave',
          cancelable: true,
          composed: true,
          pointerId: 9,
          pointerType: 'touch',
          isPrimary: true,
          button: 0,
          clientX,
          clientY: 30,
        })
      );
      await flush();
    };
    const tap = async (target: EventTarget, way = 0) => {
      await send(target, 'pointerenter');
      await send(target, 'pointerdown');
      expect(viewport.getExposes().expanded.get()).toBe(spread);
      if (way) await send(target, 'pointermove', 100 - way);
      await send(target, 'pointerup', 100 - way);
      await send(target, 'pointerleave');
      await new Promise((done) => setTimeout(done, 0));
      await flush();
      return (spread = viewport.getExposes().expanded.get());
    };
    let spread = false;
    expect(await tap(roots[1]!, 40)).toBe(false);
    expect(await tap(roots[1]!)).toBe(true);
    expect(roots[0]!.getExposes().paused.get()).toBe(true);
    expect(await tap(roots[0]!)).toBe(true);
    expect(await tap(document.body)).toBe(false);
    expect(roots[0]!.getExposes().paused.get()).toBe(false);

    // A tap that closes a card is spent on it.
    const third = createRoot(set, 200, 80);
    viewport.append(third);
    await flush();
    const close = third.appendChild(new set.Close());
    await flush();
    await tap(close);
    expect(third.getExposes().open.get()).toBe(false);
    expect(spread).toBe(false);
  });

  it('keeps an explicit collapse through hovered refreshes and re-expands on a fresh pointer enter', async () => {
    vi.stubGlobal('ResizeObserver', ProbeResizeObserver);
    const { set, viewport } = await mountFixture();
    const root = createRoot(set, 120, 80);
    viewport.append(root);
    await flush();
    const vp = viewport.getExposes();

    root.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    await flush();
    expect(vp.expanded.get()).toBe(true);

    vp.setExpanded(false);
    await flush();
    expect(vp.expanded.get()).toBe(false);

    const observer = ProbeResizeObserver.instances.find((candidate) =>
      candidate.observed.has(root)
    )!;
    sizeRoot(root, 120, 96);
    observer.trigger();
    await flush();
    expect(vp.expanded.get()).toBe(false);
    expect(root.getExposes().cardHeight.get()).toBe(96);

    root.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
    await flush();
    root.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    await flush();
    expect(vp.expanded.get()).toBe(true);
  });

  it('keeps limited overflow hidden by default and lets a root opt into keeping layout', async () => {
    const { set, viewport } = await mountFixture({ visibleToasts: 2 });
    const oldest = createRoot(set, 120, 60);
    viewport.append(oldest);
    await flush();
    const middle = createRoot(set, 120, 70);
    viewport.append(middle);
    await flush();
    const newest = createRoot(set, 120, 80);
    viewport.append(newest);
    await flush();

    expect(oldest.getExposes().limited.get()).toBe(true);
    expect(styleContains(oldest, 'hidden')).toBe(true);
    expect(oldest.getAttribute('aria-hidden')).toBe('true');

    setElementProps(oldest, { hideOverflow: false });
    await flush();
    expect(oldest.getExposes().limited.get()).toBe(true);
    expect(styleContains(oldest, 'hidden')).toBe(false);
    expect(oldest.getAttribute('aria-hidden')).toBe('true');

    setElementProps(oldest, { hideOverflow: true });
    await flush();
    expect(styleContains(oldest, 'hidden')).toBe(true);
  });

  it('exposes signed live swipeOffset and swiping during drags and resets on end/cancel', async () => {
    const { set, viewport } = await mountFixture({ swipeDirection: 'right' });
    const root = createRoot(set, 200, 100);
    viewport.append(root);
    await flush();
    const api = root.getExposes();

    dispatchPointer(root, 'pointerdown', 100, 50);
    dispatchPointer(root, 'pointermove', 140, 50);
    await flush();
    expect(api.swiping.get()).toBe(true);
    expect(api.swipeOffset.get()).toBe(40);
    expect(root.style.getPropertyValue('--pui-swipe-offset')).toBe('40');
    expect(root.hasAttribute('data-swiping')).toBe(true);

    dispatchPointer(root, 'pointerup', 140, 50);
    await flush();
    expect(api.swiping.get()).toBe(false);
    expect(api.swipeOffset.get()).toBe(0);
    expect(root.style.getPropertyValue('--pui-swipe-offset')).toBe('0');
    expect(root.hasAttribute('data-swiping')).toBe(false);
    expect(api.open.get()).toBe(true);

    dispatchPointer(root, 'pointerdown', 100, 50);
    dispatchPointer(root, 'pointermove', 150, 50);
    await flush();
    expect(api.swiping.get()).toBe(true);
    expect(api.swipeOffset.get()).toBe(50);
    dispatchPointer(root, 'pointercancel', 150, 50);
    await flush();
    expect(api.swiping.get()).toBe(false);
    expect(api.swipeOffset.get()).toBe(0);
    expect(api.open.get()).toBe(true);

    setElementProps(viewport, { swipeDirection: 'left' });
    await flush();
    dispatchPointer(root, 'pointerdown', 150, 50);
    dispatchPointer(root, 'pointermove', 90, 50);
    await flush();
    expect(api.swiping.get()).toBe(true);
    expect(api.swipeOffset.get()).toBe(-60);
    dispatchPointer(root, 'pointerup', 90, 50);
    await flush();
    expect(api.open.get()).toBe(false);

    api.openToast();
    setElementProps(viewport, { swipeDirection: 'up' });
    await flush();
    expect(api.open.get()).toBe(true);
    dispatchPointer(root, 'pointerdown', 100, 80);
    dispatchPointer(root, 'pointermove', 100, 40);
    await flush();
    expect(api.swiping.get()).toBe(true);
    expect(api.swipeOffset.get()).toBe(-40);
    dispatchPointer(root, 'pointerup', 100, 40);
    await flush();
    expect(api.open.get()).toBe(false);
  });

  it('settles a refused swipe back to the controlled owner', async () => {
    const { set, viewport } = await mountFixture({ swipeDirection: 'right' });
    const root = createRoot(set, 200, 100, { open: true, leaveDuration: 200 });
    viewport.append(root);
    await flush();
    const api = root.getExposes();
    const requests: unknown[] = [];
    root.addEventListener('openChange', (event) => requests.push((event as CustomEvent).detail));
    dispatchPointer(root, 'pointerdown', 100, 50);
    dispatchPointer(root, 'pointermove', 180, 50);
    expect(api.swipeOffset.get()).toBe(80);
    dispatchPointer(root, 'pointerup', 180, 50);
    await flush();
    expect(requests).toEqual([{ open: false, reason: 'swipe' }]);
    expect(api.open.get()).toBe(true);
    expect(api.swiping.get()).toBe(false);
    expect(api.swipeOffset.get()).toBe(0);
  });

  it('retains displacement when a controlled owner accepts the swipe synchronously', async () => {
    const { set, viewport } = await mountFixture({ swipeDirection: 'right' });
    const root = createRoot(set, 200, 100, { open: true, leaveDuration: 200 });
    viewport.append(root);
    await flush();
    const api = root.getExposes();
    root.addEventListener('openChange', () =>
      setElementProps(root, { open: false, leaveDuration: 200 })
    );
    dispatchPointer(root, 'pointerdown', 100, 50);
    dispatchPointer(root, 'pointermove', 180, 50);
    dispatchPointer(root, 'pointerup', 180, 50);
    await flush();
    expect(api.transitionState.get()).toBe('leaving');
    expect(api.swipeOffset.get()).toBe(80);
  });

  it('preserves swipeOffset while a swipe-dismiss leaves and resets it at closed', async () => {
    vi.useFakeTimers();
    try {
      const { set, viewport } = await mountFixture({ swipeDirection: 'right' });
      const root = createRoot(set, 200, 100, { duration: 60_000, leaveDuration: 200 });
      viewport.append(root);
      await flush();
      await vi.advanceTimersByTimeAsync(0);
      const api = root.getExposes();

      dispatchPointer(root, 'pointerdown', 100, 50);
      dispatchPointer(root, 'pointermove', 160, 50);
      await flush();
      expect(api.swiping.get()).toBe(true);
      expect(api.swipeOffset.get()).toBe(60);

      dispatchPointer(root, 'pointerup', 160, 50);
      await flush();
      expect(api.open.get()).toBe(false);
      expect(api.swiping.get()).toBe(false);
      expect(api.transitionState.get()).toBe('leaving');
      expect(api.swipeOffset.get()).toBe(60);

      await vi.advanceTimersByTimeAsync(199);
      expect(api.transitionState.get()).toBe('leaving');
      expect(api.swipeOffset.get()).toBe(60);

      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(api.transitionState.get()).toBe('closed');
      expect(api.swipeOffset.get()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
