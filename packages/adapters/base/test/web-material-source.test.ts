import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCanvasBackdropLease, inspectCanvasBackdrop } from '../src/material/source';
import { createContactCarrier } from '../src/material/contact-carrier';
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
  it('rejects portals, overlap, stale resize/DPR, and composed transforms', () => {
    const { host, lease, scope } = fixture();
    document.body.append(host);
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(false);
    scope.append(host);
    const other = document.createElement('div');
    scope.append(other);
    vi.spyOn(other, 'getBoundingClientRect').mockReturnValue(rect(70, 30, 40, 40));
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      reason: 'source-overlapping-content',
    });
    other.remove();
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      reason: 'source-resize-or-dpr-stale',
    });
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
    document.body.style.transform = 'translateX(1px)';
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      reason: 'source-ancestor-compositing-unavailable',
    });
    document.body.style.transform = '';
  });
  it('rejects a source hidden under opaque intermediate application paint', () => {
    const { host, lease, scope } = fixture(),
      panel = document.createElement('div');
    panel.style.backgroundColor = '#fff';
    scope.append(panel);
    panel.append(host);
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      reason: 'source-painted-ancestor',
    });
  });
});

describe('expanded contact paint source admission', () => {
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
    expect(inspectCanvasBackdrop(host, lease.current(), 9)).toMatchObject({
      valid: false,
      reason: 'source-painted-ancestor-pseudo',
    });
  });
  it('skips zero-width border paint reads and remeasures a newly painted rounded border', () => {
    const { host, lease, scope } = fixture();
    const panel = document.createElement('div');
    panel.style.cssText =
      'border-width:0px;border-style:solid;border-color:#222;border-radius:16px';
    scope.append(panel);
    panel.append(host);
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(rect(30, 20, 120, 80));
    const readProperty = vi.spyOn(window.getComputedStyle(panel), 'getPropertyValue');
    expect(inspectCanvasBackdrop(host, lease.current(), 9).valid).toBe(true);
    expect(readProperty).not.toHaveBeenCalledWith('border-top-style');
    expect(readProperty).not.toHaveBeenCalledWith('border-top-color');

    panel.style.borderWidth = '1px';
    expect(inspectCanvasBackdrop(host, lease.current(), 9)).toMatchObject({
      valid: false,
      reason: 'source-painted-ancestor-border',
    });
    vi.mocked(host.getBoundingClientRect).mockReturnValue(rect(40, 46, 100, 18));
    expect(inspectCanvasBackdrop(host, lease.current(), 9).valid).toBe(true);
  });
  it('checks the full paint box without changing source mapping or hitbox', () => {
    const { host, lease } = fixture();
    expect(inspectCanvasBackdrop(host, lease.current(), 9)).toMatchObject({
      valid: true,
      bounds: [0.1, 0.125, 0.25, 1 / 6],
    });
    expect(inspectCanvasBackdrop(host, lease.current(), 31)).toMatchObject({
      valid: false,
      reason: 'source-bounds-unavailable',
    });
  });
  it('rejects content overlapping only the expansion', () => {
    const { host, lease, scope } = fixture();
    const other = document.createElement('div');
    scope.append(other);
    vi.spyOn(other, 'getBoundingClientRect').mockReturnValue(rect(143, 30, 20, 20));
    expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);
    expect(inspectCanvasBackdrop(host, lease.current(), 9)).toMatchObject({
      reason: 'source-overlapping-content',
    });
  });
  it('checks clipping above a shadow-root boundary as well as ordinary ancestors', () => {
    const { host, lease, scope } = fixture();
    const outer = document.createElement('div');
    document.body.append(outer);
    outer.attachShadow({ mode: 'open' }).append(scope);
    outer.style.overflow = 'hidden';
    expect(inspectCanvasBackdrop(host, lease.current(), 9)).toMatchObject({
      reason: 'source-expanded-paint-clipped',
    });
  });
  it('rejects zoom and hidden source geometry before an expanded carrier can override visibility', () => {
    const { host, lease, scope } = fixture();
    host.style.visibility = 'hidden';
    expect(inspectCanvasBackdrop(host, lease.current(), 9).valid).toBe(false);
    host.style.visibility = 'visible';
    (scope.style as any).zoom = '2';
    expect(inspectCanvasBackdrop(host, lease.current(), 9).valid).toBe(false);
    (scope.style as any).zoom = '1';
    (scope.style as any).contentVisibility = 'hidden';
    expect(inspectCanvasBackdrop(host, lease.current(), 9).valid).toBe(false);
  });
  it('rejects clipping and paint containment instead of presenting a truncated contour', () => {
    const { host, lease, scope } = fixture();
    scope.style.overflow = 'hidden';
    expect(inspectCanvasBackdrop(host, lease.current(), 9)).toMatchObject({
      reason: 'source-expanded-paint-clipped',
    });
    scope.style.overflow = 'visible';
    host.style.contain = 'paint';
    expect(inspectCanvasBackdrop(host, lease.current(), 9)).toMatchObject({
      reason: 'source-expanded-paint-clipped',
    });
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
  it('does not treat an author-supplied carrier marker as private ownership', () => {
    const { host, lease, sibling, pseudos } = pseudoFixture();
    sibling.setAttribute('data-pui-material-carrier', 'contact-v1');
    pseudos['::before'] = { ...authoredPaint };
    expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
      valid: false,
      reason: 'source-authored-pseudo-unavailable',
    });
  });
  it('retains bounded owned before paint, rejects its overlap and never exempts author after paint', () => {
    const { host, lease, sibling, pseudos } = pseudoFixture();
    sibling.style.isolation = 'isolate';
    const carrier = createContactCarrier(sibling);
    try {
      pseudos['::before'] = {
        ...authoredPaint,
        position: 'absolute',
        left: '0px',
        top: '0px',
        width: '20px',
        height: '20px',
        pointerEvents: 'none',
        zIndex: '-1',
        backgroundImage: 'url("data:image/png;base64,AA==")',
        backgroundSize: '100% 100%',
        backgroundPosition: '0% 0%',
        backgroundRepeat: 'no-repeat',
        backgroundAttachment: 'scroll',
        backgroundOrigin: 'border-box',
        backgroundClip: 'border-box',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        overflowX: 'visible',
        overflowY: 'visible',
        outlineWidth: '0px',
        outlineStyle: 'none',
        transform: 'none',
      };
      for (const key of ['left', 'top', 'width', 'height'])
        sibling.style.setProperty(`--pui-material-${key}`, pseudos['::before'][key]);
      expect(carrier.valid('data:image/png;base64,AA==')).toBe(true);
      expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);
      pseudos['::before'].left = '-220px';
      sibling.style.setProperty('--pui-material-left', '-220px');
      expect(carrier.valid('data:image/png;base64,AA==')).toBe(true);
      expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
        valid: false,
        reason: 'source-overlapping-content',
      });
      pseudos['::before'].left = '0px';
      sibling.style.setProperty('--pui-material-left', '0px');
      pseudos['::after'] = { ...authoredPaint };
      expect(inspectCanvasBackdrop(host, lease.current())).toMatchObject({
        valid: false,
        reason: 'source-authored-pseudo-unavailable',
      });
      pseudos['::after'].content = 'none';
      expect(inspectCanvasBackdrop(host, lease.current()).valid).toBe(true);
    } finally {
      carrier.release();
    }
  });
});
