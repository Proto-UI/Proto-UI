import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCanvasBackdropLease, inspectCanvasBackdrop } from '../src/material/source';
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
function fixture() {
  const scope = document.createElement('div'),
    canvas = document.createElement('canvas'),
    host = document.createElement('button');
  scope.append(canvas, host);
  document.body.append(scope);
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 400, 240));
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(rect(40, 30, 100, 40));
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
  const pixels = new Uint8ClampedArray(400 * 240 * 4).fill(255);
  vi.spyOn(canvas, 'getContext').mockReturnValue({ getImageData: () => ({ data: pixels }) } as any);
  const lease = createCanvasBackdropLease(scope, canvas);
  lease.draw(() => {});
  return { scope, canvas, host, lease };
}
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
describe('visible in-app canvas backdrop lease', () => {
  it('owns the exact readback range without copying or exposing bytes outside that snapshot', () => {
    const { canvas, lease } = fixture();
    const allocation = new Uint8ClampedArray(400 * 240 * 4 + 16);
    const data = allocation.subarray(7, allocation.length - 9);
    data.fill(255);
    data[0] = 37;
    Object.assign(canvas.getContext('2d')!, { getImageData: () => ({ data }) });
    lease.draw(() => {});
    const frame = lease.current()!;
    expect(frame.pixels).toBeInstanceOf(Uint8Array);
    expect(frame.pixels.buffer).toBe(data.buffer);
    expect(frame.pixels.byteOffset).toBe(7);
    expect(frame.pixels).toHaveLength(400 * 240 * 4);
    expect(frame.pixels[0]).toBe(37);
    expect(frame.pixels.at(-1)).toBe(255);
    lease.dispose();
  });

  it('admits a partly visible slide only against a fixed canvas covering the viewport', () => {
    const { canvas, host, lease } = fixture();
    const inspect = () => inspectCanvasBackdrop(host, lease.current()).reason;
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(rect(40, 220, 100, 40));
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(400);
    const height = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(240);
    expect(inspect()).toBe('source-bounds-unavailable');
    canvas.style.position = 'fixed';
    expect(inspect()).toBe('visible-app-canvas');
    height.mockReturnValue(241);
    expect(inspect()).toBe('source-bounds-unavailable');
    height.mockReturnValue(240);
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(rect(40, 240, 100, 40));
    expect(inspect()).toBe('source-bounds-unavailable');
    lease.dispose();
  });

  it('retains independent snapshot bytes across canvas redraw and revocation', () => {
    const { canvas, lease } = fixture();
    const canvasPixels = new Uint8ClampedArray(400 * 240 * 4).fill(255);
    Object.assign(canvas.getContext('2d')!, {
      // Native getImageData returns a new snapshot, not the canvas backing store.
      getImageData: () => ({ data: canvasPixels.slice() }),
    });
    lease.draw(() => {
      canvasPixels[0] = 23;
    });
    const first = lease.current()!;
    lease.draw(() => {
      canvasPixels[0] = 91;
    });
    const second = lease.current()!;
    expect(first.pixels.buffer).not.toBe(second.pixels.buffer);
    expect(first.pixels[0]).toBe(23);
    expect(second.pixels[0]).toBe(91);
    lease.revoke();
    expect(lease.current()).toBeNull();
    expect(first.pixels[0]).toBe(23);
    expect(second.pixels[0]).toBe(91);
    lease.dispose();
  });

  it('resets same-sized producer backing once without a redundant height assignment', () => {
    const { canvas, lease } = fixture();
    const context = canvas.getContext('2d')!;
    const reset = vi.fn();
    Object.assign(context, { reset });
    const width = vi.spyOn(canvas, 'width', 'set');
    const height = vi.spyOn(canvas, 'height', 'set');
    const paint = vi.fn(() => expect(width).toHaveBeenCalledOnce());
    lease.draw(paint);
    expect(paint).toHaveBeenCalledOnce();
    expect(reset).not.toHaveBeenCalled();
    expect(width).toHaveBeenCalledWith(400);
    expect(height).not.toHaveBeenCalled();
    expect(lease.current()?.revision).toBe(2);
    lease.dispose();
  });

  it('retains reset-by-resize on hosts without context reset', () => {
    const { canvas, lease } = fixture();
    const width = vi.spyOn(canvas, 'width', 'set');
    const height = vi.spyOn(canvas, 'height', 'set');
    lease.draw(() => {});
    expect(width).toHaveBeenCalledOnce();
    expect(width).toHaveBeenCalledWith(400);
    expect(height).not.toHaveBeenCalled();
    expect(lease.current()?.revision).toBe(2);
    lease.dispose();
  });

  it('restores origin-clean backing for the first producer and after a failed producer', () => {
    const { scope, canvas, lease: initialLease } = fixture();
    initialLease.dispose();
    let tainted = true;
    let backingWidth = canvas.width;
    Object.defineProperty(canvas, 'width', {
      configurable: true,
      get: () => backingWidth,
      set(value: number) {
        backingWidth = value;
        tainted = false;
      },
    });
    const context = canvas.getContext('2d')!;
    const originalRead = context.getImageData.bind(context);
    Object.assign(context, {
      // Canvas2D reset clears drawing state without guaranteeing origin-clean.
      reset() {},
      getImageData(x: number, y: number, width: number, height: number) {
        if (tainted) throw new DOMException('Tainted canvas', 'SecurityError');
        return originalRead(x, y, width, height);
      },
    });
    const lease = createCanvasBackdropLease(scope, canvas);
    const observed: unknown[] = [];
    lease.subscribe(() => observed.push(lease.current()));
    lease.draw(() => {});
    expect(lease.current()?.revision).toBe(1);
    expect(() =>
      lease.draw(() => {
        tainted = true;
      })
    ).toThrow('Tainted canvas');
    expect(lease.current()).toBeNull();
    expect(observed.at(-1)).toBeNull();
    lease.draw(() => {});
    expect(lease.current()?.revision).toBe(3);
    // External writes between draws must not poison a later clean producer.
    tainted = true;
    lease.draw(() => {});
    expect(lease.current()?.revision).toBe(4);
    lease.dispose();
  });

  it('does not publish or paint after backing reset revokes the source reentrantly', () => {
    const { canvas, lease } = fixture();
    Object.assign(canvas.getContext('2d')!, { reset() {} });
    vi.spyOn(canvas, 'width', 'set').mockImplementation(() => lease.revoke());
    const paint = vi.fn();
    lease.draw(paint);
    expect(paint).not.toHaveBeenCalled();
    expect(lease.current()).toBeNull();
    lease.dispose();
  });

  it.each([
    { name: 'undefined', value: undefined },
    { name: 'null', value: null },
    { name: 'false', value: false },
    { name: 'zero', value: 0 },
    { name: 'empty string', value: '' },
    { name: 'Error', value: new Error('backdrop listener failed') },
  ])('reports the first revoke listener failure: $name', ({ value }) => {
    const { lease } = fixture();
    const calls: string[] = [];
    const remove = lease.subscribe(() => {
      calls.push('first');
      throw value;
    });
    lease.subscribe(() => calls.push('second'));
    let caught = false;
    let error: unknown;
    try {
      lease.revoke();
    } catch (failure) {
      caught = true;
      error = failure;
    }
    expect(caught).toBe(true);
    expect(error).toBe(value);
    expect(calls).toEqual(['first', 'second']);
    expect(lease.current()).toBeNull();
    remove();
    lease.dispose();
  });

  it('retires all listeners after a falsy first disposal failure', () => {
    const { lease } = fixture();
    const calls: string[] = [];
    lease.subscribe(() => {
      calls.push('first');
      throw undefined;
    });
    lease.subscribe(() => {
      calls.push('second');
      throw new Error('later listener');
    });
    let caught = false;
    let error: unknown = 'not thrown';
    try {
      lease.dispose();
    } catch (failure) {
      caught = true;
      error = failure;
    }
    expect(caught).toBe(true);
    expect(error).toBeUndefined();
    expect(calls).toEqual(['first', 'second']);
    expect(lease.current()).toBeNull();
    lease.dispose();
    expect(calls).toEqual(['first', 'second']);
    expect(() => lease.subscribe(() => {})).toThrow('Retired');
  });

  it('preserves a paint failure over a secondary listener failure', () => {
    const { lease } = fixture();
    const primary = new Error('paint failed');
    const secondary = new Error('listener failed');
    const remove = lease.subscribe(() => {
      throw secondary;
    });
    let caught = false;
    let error: unknown;
    try {
      lease.draw(() => {
        throw primary;
      });
    } catch (failure) {
      caught = true;
      error = failure;
    }
    expect(caught).toBe(true);
    expect(error).toBe(primary);
    expect(lease.current()).toBeNull();
    remove();
    lease.dispose();
  });

  it('captures the actual visible canvas and samples the same source coordinates', () => {
    const { host, lease, canvas } = fixture();
    expect(lease.current()?.canvas).toBe(canvas);
    expect(lease.current()?.revision).toBe(1);
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      valid: true,
      bounds: [0.1, 0.125, 0.25, 1 / 6],
    });
  });
  it('keeps the anchored glass in layout coordinates through growth, reversal and a moved anchor', () => {
    const { host, lease } = fixture();
    Object.assign(host.style, {
      position: 'fixed',
      boxSizing: 'border-box',
      width: '100px',
      height: '40px',
      transform: 'none',
      transformOrigin: '25px 40px',
    });
    host.style.setProperty('--proto-ui-transform-origin', '25px 100%');
    // Happy DOM 没有把独立 scale 映射到计算样式。
    Object.defineProperty(getComputedStyle(host), 'scale', { get: () => host.style.scale });
    const sample = (scale: number, left = 40) => {
      host.style.scale = String(scale);
      vi.mocked(host.getBoundingClientRect).mockReturnValue(
        rect(left + 25 * (1 - scale), 30 + 40 * (1 - scale), 100 * scale, 40 * scale)
      );
      return inspectCanvasBackdrop(host, lease.current());
    };
    for (const scale of [0.01, 0.4, 1.015, 1, 0.5]) {
      expect(sample(scale)).toMatchObject({
        valid: true,
        scale: [1, 1],
        bounds: [0.1, 0.125, 0.25, 1 / 6],
      });
      // Sibling-deck overGlass policy must keep anchored layout-rect reuse too; only lens samples shown.
      expect(inspectCanvasBackdrop(host, lease.current(), 0, { siblings: 4 })).toMatchObject({
        valid: true,
        scale: [1, 1],
        bounds: [0.1, 0.125, 0.25, 1 / 6],
      });
    }
    // Non-round layout dimensions under scale=0.01 must not amplify 1/64px Blink rounding by 100x.
    host.style.height = '127px';
    host.style.transformOrigin = '25px 0px';
    host.style.scale = '0.01';
    vi.mocked(host.getBoundingClientRect).mockReturnValue(rect(40 + 25 * 0.99, 30, 1.0, 1.265625));
    expect(inspectCanvasBackdrop(host, lease.current(), 0, { siblings: 4 })).toMatchObject({
      valid: true,
      target: { left: 40, top: 30, width: 100, height: 127 },
    });
    host.style.height = '40px';
    host.style.transformOrigin = '25px 40px';
    expect(sample(0.5, 80)).toMatchObject({ target: { left: 80, width: 100 } });
    expect(inspectCanvasBackdrop(host, lease.current(), 0, true)).toMatchObject({
      target: { width: 50 },
    });
    host.style.removeProperty('--proto-ui-transform-origin');
    expect(sample(0.5)).toMatchObject({ target: { width: 50 } });
    lease.dispose();
  });

  it('admits a fixed overlay extending past a full-scope canvas while rejecting undersized canvases', () => {
    const { scope, canvas, host, lease } = fixture();
    vi.spyOn(scope, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 400, 240));
    host.style.position = 'fixed';
    // 普通 fixed 元素仍须由画布完整覆盖。
    vi.mocked(host.getBoundingClientRect).mockReturnValue(rect(-48, 40, 160, 80));
    expect(inspectCanvasBackdrop(host, lease.current()).reason).toBe('source-bounds-unavailable');
    host.style.setProperty('--proto-ui-transform-origin', '50% 0px');
    for (const box of [
      rect(-48, 40, 160, 80),
      rect(320, 40, 160, 80),
      rect(40, -60, 160, 100),
      rect(40, 180, 160, 100),
    ]) {
      vi.mocked(host.getBoundingClientRect).mockReturnValue(box);
      expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
        valid: true,
        reason: 'visible-app-canvas',
      });
    }
    // Zero overlap with the canvas still fails closed.
    vi.mocked(host.getBoundingClientRect).mockReturnValue(rect(-200, 40, 160, 80));
    expect(inspectCanvasBackdrop(host, lease.current()).reason).toBe('source-bounds-unavailable');
    // An explicitly undersized canvas (shorter than its scope) still fails closed.
    vi.mocked(host.getBoundingClientRect).mockReturnValue(rect(40, 180, 160, 100));
    vi.spyOn(scope, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 400, 300));
    expect(inspectCanvasBackdrop(host, lease.current()).reason).toBe('source-bounds-unavailable');
    // Static non-overlay elements outside canvas bounds keep failing closed.
    vi.spyOn(scope, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 400, 240));
    host.style.position = 'static';
    expect(inspectCanvasBackdrop(host, lease.current()).reason).toBe('source-bounds-unavailable');
    expect(canvas.isConnected).toBe(true);
    lease.dispose();
  });

  it('bounds flat paint discovery to the leased scene even during resize or withdrawal', () => {
    const { host, lease, scope } = fixture();
    const page = document.createElement('main');
    page.style.backgroundColor = 'rgb(255, 255, 255)';
    const measurePage = vi
      .spyOn(page, 'getBoundingClientRect')
      .mockReturnValue(rect(0, 0, 800, 600));
    document.body.append(page);
    page.append(scope);
    vi.mocked(host.getBoundingClientRect).mockReturnValue(rect(40, 220, 100, 40));
    expect(inspectCanvasBackdrop(host, lease.current()).reason).toBe('source-bounds-unavailable');
    lease.revoke();
    const inspect = () => inspectCanvasBackdrop(host, lease.current(), 0, false, lease.scope);
    expect(inspect().reason).toBe('source-scope-unavailable');
    expect(measurePage).not.toHaveBeenCalled();
    const card = document.createElement('section');
    card.style.backgroundColor = 'rgb(255, 255, 255)';
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(0, 200, 200, 100));
    scope.append(card);
    card.append(host);
    expect(inspect().reason).toBe('flat-boxes');
    lease.dispose();
  });

  it('withdraws before callbacks and recovers at a new revision', () => {
    const { host, lease } = fixture(),
      listener = vi.fn(() => lease.current());
    lease.subscribe(listener);
    lease.revoke();
    expect(listener.mock.results[0].value).toBeNull();
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(false);
    lease.draw(() => {});
    expect(lease.current()?.revision).toBe(3);
    lease.dispose();
    expect(lease.current()).toBeNull();
    expect(() => lease.draw(() => {})).toThrow('Retired');
  });
  it('follows a part that moves, grows and fades, but not one that is turned', () => {
    const { host, lease, scope } = fixture();
    const wrapper = document.createElement('div');
    scope.append(wrapper);
    wrapper.append(host);
    const inspect = () => inspectCanvasBackdrop(host, lease.current());
    wrapper.style.transform = 'matrix(1.1, 0, 0, 1.1, 0, 24)';
    wrapper.style.opacity = '0.4';
    host.style.transform = 'matrix(1.2, 0, 0, 1, 0, 0)';
    expect(inspect()).toMatchObject({ valid: true, scale: [1.1 * 1.2, 1.1] });
    host.style.transform = 'matrix(0.99, 0.1, -0.1, 0.99, 0, 0)';
    expect(inspect().reason).toBe('source-compositing-unavailable');
    host.style.transform = '';
    // It may start outside the scene if the scene cuts it off there.
    vi.mocked(host.getBoundingClientRect).mockReturnValue(rect(40, 220, 100, 40));
    expect(inspect().reason).toBe('source-bounds-unavailable');
    [scope.style.overflowX, scope.style.overflowY] = ['hidden', 'hidden'];
    expect(inspect().valid).toBe(true);
  });
  it('rejects portals, overlap, stale resize/DPR, and turned ancestors', () => {
    const { host, lease, scope } = fixture();
    document.body.append(host);
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(false);
    scope.append(host);
    const other = document.createElement('img');
    host.before(other);
    vi.spyOn(other, 'getBoundingClientRect').mockReturnValue(rect(70, 30, 40, 40));
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      reason: 'source-overlapping-content',
    });
    // Only a layer proves that it is painted over the glass.
    host.after(other);
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(false);
    other.style.position = 'relative';
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);
    other.remove();
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      reason: 'source-resize-or-dpr-stale',
    });
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
    document.body.style.transform = 'matrix(0, 1, -1, 0, 0, 0)';
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      reason: 'source-ancestor-compositing-unavailable',
    });
    document.body.style.transform = '';
  });
});

it('paints a large canvas at a lower resolution instead of not at all', () => {
  const { canvas, host, lease } = fixture();
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 3 });
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 1024, 240));
  const data = new Uint8ClampedArray(2048 * 480 * 4).fill(255);
  Object.assign(canvas.getContext('2d')!, { getImageData: () => ({ data }) });
  const paint = vi.fn();
  lease.draw(paint);
  expect(paint).toHaveBeenCalledWith(expect.anything(), 2048, 480);
  expect(lease.current()).toMatchObject({ width: 2048, height: 480, ratio: 2 });
  expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
});

describe('ancestor paint and geometry source admission', () => {
  it('rejects ancestor pseudo paint separately from ordinary border clearance', () => {
    const { host, lease, scope } = fixture();
    const panel = document.createElement('div');
    scope.append(panel);
    panel.append(host);
    const native = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      if (element === panel && pseudo === '::before')
        return {
          content: '""',
          display: 'block',
          visibility: 'visible',
          opacity: '1',
        } as CSSStyleDeclaration;
      return native(element, pseudo);
    });
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      valid: false,
      reason: 'source-painted-ancestor-pseudo',
    });
  });
  it('rejects zoom and hidden source geometry', () => {
    const { host, lease, scope } = fixture();
    host.style.visibility = 'hidden';
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(false);
    host.style.visibility = 'visible';
    (scope.style as any).zoom = '2';
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(false);
    (scope.style as any).zoom = '1';
    (scope.style as any).contentVisibility = 'hidden';
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(false);
  });
});

// These explicit computed-style and rectangle inputs exercise admission, not
// browser layout or rendered pixels. A pseudo's fixed/absolute painted box can
// reach the material even when its originating element's border box cannot.
describe('authored pseudo source admission (computed-style inputs)', () => {
  function pseudoFixture() {
    const f = fixture(),
      sibling = document.createElement('div');
    sibling.style.position = 'relative';
    f.scope.append(sibling);
    vi.spyOn(sibling, 'getBoundingClientRect').mockReturnValue(rect(260, 30, 20, 20));
    const pseudos: Record<string, Record<string, string>> = {
      '::before': { content: 'none' },
      '::after': { content: 'none' },
    };
    const nativeStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
      element === sibling && pseudo
        ? (pseudos[pseudo] as unknown as CSSStyleDeclaration)
        : nativeStyle(element, pseudo)
    );
    return { ...f, sibling, pseudos };
  }
  const authoredPaint = {
    content: '\"\"',
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    position: 'fixed',
    left: '40px',
    top: '30px',
    width: '100px',
    height: '40px',
    backgroundColor: 'rgb(255, 0, 0)',
  };
  it.each(['::before', '::after'])(
    'rejects out-of-box authored %s and recovers when removed',
    (pseudo) => {
      const { host, lease, pseudos } = pseudoFixture();
      expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);
      pseudos[pseudo] = { ...authoredPaint };
      expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
        valid: false,
        reason: 'source-authored-pseudo-unavailable',
      });
      pseudos[pseudo].content = 'none';
      expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);
    }
  );
  it('accepts the light under a finger on another part', () => {
    const { host, lease, sibling, pseudos } = pseudoFixture();
    pseudos['::after'] = { ...authoredPaint };
    sibling.setAttribute('data-touch-light', '');
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);
  });
  it('does not hide a visible pseudo behind its hidden originating element', () => {
    const { host, lease, sibling, pseudos } = pseudoFixture();
    sibling.style.visibility = 'hidden';
    pseudos['::after'] = { ...authoredPaint };
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      valid: false,
      reason: 'source-authored-pseudo-unavailable',
    });
  });
  it.each([
    { content: 'none' },
    { content: 'normal' },
    { display: 'none' },
    { visibility: 'hidden' },
    { visibility: 'collapse' },
    { opacity: '0' },
  ])('retains ordinary enhancement for nonpainted pseudo %j', (override) => {
    const { host, lease, pseudos } = pseudoFixture();
    pseudos['::before'] = { ...authoredPaint, ...override };
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);
  });
});
