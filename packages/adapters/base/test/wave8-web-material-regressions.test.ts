import { afterEach, describe, expect, it, vi } from 'vitest';
import { observeMaterialGeometry } from '../src/material/geometry-watch';
import { createCanvasBackdropLease, inspectCanvasBackdrop } from '../src/material/source';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) {
    try {
      fn();
    } catch {}
  }
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const rect = (x: number, y: number, width: number, height: number) =>
  ({
    x,
    y,
    left: x,
    top: y,
    width,
    height,
    right: x + width,
    bottom: y + height,
    toJSON() {},
  }) as DOMRect;

describe('adapter-base web-material wave-8 regressions', () => {
  it('geometry-watch supports overlapping watchers on the same host and isolates rAF throws across sibling surfaces', async () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const observed = new Set<Element>();
    const unobserveSpy = vi.fn((el: Element) => observed.delete(el));
    const observeSpy = vi.fn((el: Element) => observed.add(el));
    vi.spyOn(window, 'ResizeObserver').mockImplementation(
      () =>
        ({
          observe: observeSpy,
          unobserve: unobserveSpy,
          disconnect: vi.fn(() => observed.clear()),
        }) as any
    );

    const host = document.createElement('div');
    const sibling = document.createElement('div');
    document.body.append(host, sibling);

    const cb1 = vi.fn();
    const cb2 = vi.fn();
    const siblingCb = vi.fn();

    // 1. Overlapping watchers on the same host
    const off1 = observeMaterialGeometry(host, cb1, () => host.getAttribute('style'));
    const off2 = observeMaterialGeometry(host, cb2, () => host.getAttribute('style'));
    cleanups.push(off1, off2);

    expect(observeSpy).toHaveBeenCalledTimes(1);
    off1();
    // Watcher 2 is still alive: ResizeObserver must NOT unobserve host yet.
    expect(unobserveSpy).not.toHaveBeenCalled();
    expect(observed.has(host)).toBe(true);

    // Own-style mutation on host must still be suppressed for watcher 2.
    host.style.opacity = '0.5';
    await new Promise((r) => setTimeout(r, 0));
    expect(rafCallbacks).toHaveLength(0);

    // Migrating host to another document must still notify watcher 2 immediately.
    const otherDoc = document.implementation.createHTMLDocument('adopted');
    otherDoc.body.append(otherDoc.adoptNode(host));
    await new Promise((r) => setTimeout(r, 0));
    expect(cb2).toHaveBeenCalled();

    off2();
    expect(unobserveSpy).toHaveBeenCalledWith(host);

    // 2. Throwing surface in rAF must not starve sibling surfaces on the same document
    const hostA = document.createElement('div');
    const hostB = document.createElement('div');
    document.body.append(hostA, hostB);
    const offA = observeMaterialGeometry(
      hostA,
      () => {
        throw new Error('surface-a boom');
      },
      () => null
    );
    const offB = observeMaterialGeometry(hostB, siblingCb, () => null);
    cleanups.push(offA, offB);

    window.dispatchEvent(new Event('resize'));
    expect(rafCallbacks.length).toBeGreaterThan(0);
    const flush = rafCallbacks.pop()!;
    expect(() => flush(16)).toThrow('surface-a boom');
    expect(siblingCb).toHaveBeenCalledOnce();
  });

  it('source.ts skips descendants inside display:none / opacity:0 subtrees and isolates duplicate/retired backdrop subscribers', () => {
    const scope = document.createElement('div');
    const canvas = document.createElement('canvas');
    const host = document.createElement('button');
    const hiddenByDisplay = document.createElement('div');
    const hiddenByOpacity = document.createElement('div');
    const childUnderDisplay = document.createElement('span');
    const childUnderOpacity = document.createElement('span');
    hiddenByDisplay.append(childUnderDisplay);
    hiddenByOpacity.append(childUnderOpacity);
    scope.append(canvas, host, hiddenByDisplay, hiddenByOpacity);
    document.body.append(scope);

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 400, 240));
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(rect(40, 30, 100, 40));
    // Children inside hidden containers have overlapping rects — must be skipped because parent is hidden.
    vi.spyOn(childUnderDisplay, 'getBoundingClientRect').mockReturnValue(rect(40, 30, 100, 40));
    vi.spyOn(childUnderOpacity, 'getBoundingClientRect').mockReturnValue(rect(40, 30, 100, 40));
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
    const pixels = new Uint8ClampedArray(400 * 240 * 4).fill(255);
    vi.spyOn(canvas, 'getContext').mockReturnValue({
      getImageData: () => ({ data: pixels }),
    } as any);

    let displayHidden = true;
    let opacityZero = true;
    const origGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (el: Element, pseudo?: string | null) => {
        if (pseudo === '::before' && (el === childUnderDisplay || el === childUnderOpacity)) {
          return {
            content: '"badge"',
            display: 'block',
            visibility: 'visible',
            opacity: '1',
          } as any;
        }
        if (!pseudo && el === hiddenByDisplay) {
          return {
            display: displayHidden ? 'none' : 'block',
            opacity: '1',
            visibility: 'visible',
          } as any;
        }
        if (!pseudo && el === hiddenByOpacity) {
          return {
            display: 'block',
            opacity: opacityZero ? '0' : '1',
            visibility: 'visible',
          } as any;
        }
        if (!pseudo && (el === childUnderDisplay || el === childUnderOpacity)) {
          // Non-inherited CSS properties report visible on descendants even under display:none / opacity:0!
          return { display: 'inline', opacity: '1', visibility: 'visible' } as any;
        }
        return origGetComputedStyle(el, pseudo ?? undefined);
      }
    );

    const lease = createCanvasBackdropLease(scope, canvas);
    cleanups.push(() => lease.dispose());
    lease.draw(() => {});

    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);

    // Restoring visibility of the parent makes the descendant's ::before pseudo reject admission.
    displayHidden = false;
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      valid: false,
      reason: 'source-authored-pseudo-unavailable',
    });
    displayHidden = true;
    opacityZero = false;
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      valid: false,
      reason: 'source-authored-pseudo-unavailable',
    });

    // Duplicate callback subscriptions and mid-notify unsubscribes on createCanvasBackdropLease
    const shared = vi.fn();
    const off1 = lease.subscribe(shared);
    const off2 = lease.subscribe(shared);
    off1();
    lease.draw(() => {});
    expect(shared).toHaveBeenCalledTimes(1);
    off2();

    const peer = vi.fn();
    let offPeer!: () => void;
    const offFirst = lease.subscribe(() => offPeer());
    offPeer = lease.subscribe(peer);
    lease.draw(() => {});
    expect(peer).not.toHaveBeenCalled();
    offFirst();
  });
});
