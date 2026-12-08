import { afterEach, describe, expect, it, vi } from 'vitest';
import { acquireWebOpticalProgram, inspectWebOpticalResources } from '../src/material/program-pool';
import { observeMaterialGeometry } from '../src/material/geometry-watch';
import { createCanvasBackdropLease, inspectCanvasBackdrop } from '../src/material/source';
import { createContactCarrier } from '../src/material/contact-carrier';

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
  it('program-pool tracks shared invalidated callbacks independently, skips retired listeners, and preserves falsy throws', () => {
    const loseContext = vi.fn();
    let createdCanvas!: HTMLCanvasElement;
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: any) => {
      const el = origCreateElement(tag, options);
      if (tag === 'canvas') {
        createdCanvas = el as HTMLCanvasElement;
        vi.spyOn(createdCanvas, 'getContext').mockReturnValue({
          getExtension: () => ({ loseContext }),
          isContextLost: () => false,
          getError: () => 0,
        } as any);
      }
      return el;
    }) as any);

    // 1. Two acquisitions sharing the exact same callback must have consumers === 2;
    // releasing the first must NOT destroy the shared pool/context.
    const shared = vi.fn();
    const a = acquireWebOpticalProgram(document, shared);
    const b = acquireWebOpticalProgram(document, shared);
    cleanups.push(
      () => a.release(),
      () => b.release()
    );

    expect(inspectWebOpticalResources(document).consumers).toBe(2);
    expect(inspectWebOpticalResources(document).contexts).toBe(1);

    a.release();
    expect(inspectWebOpticalResources(document).consumers).toBe(1);
    expect(inspectWebOpticalResources(document).contexts).toBe(1);
    expect(loseContext).not.toHaveBeenCalled();

    createdCanvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(shared).toHaveBeenCalledTimes(1);

    // 2. Releasing a peer during notify skips it, and falsy errors are not swallowed.
    let c!: ReturnType<typeof acquireWebOpticalProgram>;
    const cCallback = vi.fn();
    const d = acquireWebOpticalProgram(document, () => {
      c.release();
      throw 0;
    });
    c = acquireWebOpticalProgram(document, cCallback);
    cleanups.push(
      () => d.release(),
      () => c.release()
    );

    let caught: unknown = 'not-thrown';
    try {
      createdCanvas.dispatchEvent(new Event('webglcontextrestored'));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(0);
    expect(cCallback).not.toHaveBeenCalled();

    b.release();
    d.release();
    expect(inspectWebOpticalResources(document).contexts).toBe(0);
  });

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

  it('contact-carrier reinstalls a detached cached <style> sheet and rolls back owners/refcount on setAttribute throw', () => {
    const hostA = document.createElement('button');
    const hostB = document.createElement('button');
    const hostFail = document.createElement('button');
    document.body.append(hostA, hostB, hostFail);

    const beforeStyles = document.head.querySelectorAll('style').length;
    const origGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (el: Element, pseudo?: string | null) => {
        if (pseudo) {
          return {
            content: 'none',
          } as any;
        }
        return origGetComputedStyle(el);
      }
    );

    // 1. Detached cached <style> sheet must not poison subsequent carriers
    const carrierA = createContactCarrier(hostA);
    cleanups.push(() => carrierA.release());
    const firstSheet = document.head.querySelectorAll('style')[beforeStyles]!;
    expect(firstSheet.isConnected).toBe(true);

    // Externally remove the cached <style> node
    firstSheet.remove();
    expect(firstSheet.isConnected).toBe(false);

    const carrierB = createContactCarrier(hostB);
    cleanups.push(() => carrierB.release());
    const secondSheet = document.head.querySelectorAll('style')[beforeStyles]!;
    expect(secondSheet).toBeDefined();
    expect(secondSheet).not.toBe(firstSheet);
    expect(secondSheet.isConnected).toBe(true);

    // Releasing carrierA must NOT delete carrierB's active stylesheet
    carrierA.release();
    expect(secondSheet.isConnected).toBe(true);
    carrierB.release();
    expect(secondSheet.isConnected).toBe(false);

    // 2. Throwing setAttribute rolls back owners and stylesheet refcount
    const setAttrSpy = vi.spyOn(hostFail, 'setAttribute').mockImplementationOnce(() => {
      throw new Error('marker write rejected');
    });
    expect(() => createContactCarrier(hostFail)).toThrow('marker write rejected');
    setAttrSpy.mockRestore();
    expect(document.head.querySelectorAll('style').length).toBe(beforeStyles);

    // A retry on the same host succeeds without 'contact-carrier-owner-conflict'
    const retry = createContactCarrier(hostFail);
    expect(document.head.querySelectorAll('style').length).toBe(beforeStyles + 1);
    retry.release();
    expect(document.head.querySelectorAll('style').length).toBe(beforeStyles);
  });
});
