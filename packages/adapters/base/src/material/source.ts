import { runAllSteps } from '../host/synchronous-steps';
import { contactCarrierBounds, hasAuthoredPseudoPaint } from './contact-carrier';
import { readBorderOutline, rectangleInsideBorder } from './border-outline';
/** A bounded source is the visible application canvas itself. No DOM capture,
 * screenshot API, external image fetch, or self-output sampling is performed. */
export type CanvasBackdropFrame = Readonly<{
  revision: number;
  width: number;
  height: number;
  pixels: Uint8Array;
  canvas: HTMLCanvasElement;
  scope: HTMLElement;
}>;
export type CanvasBackdropLease = {
  current(): CanvasBackdropFrame | null;
  subscribe(invalidate: () => void): () => void;
  draw(paint: (context: CanvasRenderingContext2D, width: number, height: number) => void): void;
  revoke(): void;
  dispose(): void;
};
export function createCanvasBackdropLease(
  scope: HTMLElement,
  canvas: HTMLCanvasElement
): CanvasBackdropLease {
  if (canvas.ownerDocument !== scope.ownerDocument || canvas.parentElement !== scope)
    throw new Error('Backdrop canvas must belong directly to its scope');
  let revision = 0,
    disposed = false,
    frame: CanvasBackdropFrame | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    runAllSteps([...listeners]);
  };
  return {
    current: () => frame,
    subscribe(fn) {
      if (disposed) throw new Error('Retired backdrop lease');
      const listener = () => {
        if (listeners.has(listener)) fn();
      };
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    draw(paint) {
      if (disposed) throw new Error('Retired backdrop lease');
      const operation = ++revision;
      frame = null;
      let failed = false;
      try {
        const rect = canvas.getBoundingClientRect(),
          dpr = canvas.ownerDocument.defaultView?.devicePixelRatio ?? NaN;
        if (disposed || revision !== operation) return;
        const width = Math.ceil(rect.width * dpr),
          height = Math.ceil(rect.height * dpr);
        if (
          ![width, height, dpr].every(Number.isFinite) ||
          width < 1 ||
          height < 1 ||
          width > 2048 ||
          height > 2048 ||
          width * height > 1048576
        )
          return;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (disposed || revision !== operation) return;
        if (!context) throw new Error('Backdrop 2D context unavailable');
        // One dimension reset is enough to clear pixels, drawing state and
        // origin-clean status, including after a failed or external producer.
        // Avoid the old redundant second reset when the size has not changed.
        // context.reset() alone does not guarantee origin-clean recovery.
        const resized = canvas.width !== width || canvas.height !== height;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        if (!resized) canvas.width = width;
        if (disposed || revision !== operation) return;
        paint(context, width, height);
        if (disposed || revision !== operation) return;
        // getImageData already returns an independent pixel snapshot. Retype
        // that owned byte range instead of copying the whole backdrop again
        // for every source revision; subsequent canvas draws cannot mutate it.
        const { data } = context.getImageData(0, 0, width, height);
        const pixels = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (disposed || revision !== operation) return;
        for (let i = 3; i < pixels.length; i += 4)
          if (pixels[i] !== 255) throw new Error('Backdrop must be opaque');
        frame = Object.freeze({ revision: operation, width, height, pixels, canvas, scope });
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        if (failed) {
          // Notification still retires every observer, but a secondary
          // failure must not replace the already-visible paint failure.
          try {
            notify();
          } catch {}
        } else notify();
      }
    },
    revoke() {
      if (disposed) return;
      frame = null;
      revision++;
      notify();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      frame = null;
      revision++;
      try {
        notify();
      } finally {
        listeners.clear();
      }
    },
  };
}
const composedParent = (element: Element): Element | null => {
  if (element.assignedSlot) return element.assignedSlot;
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof element.ownerDocument.defaultView!.ShadowRoot ? root.host : null;
};
const transparent = (value: string) =>
  !value || value === 'transparent' || /^rgba\([^)]*,\s*0\)$/.test(value);
const overlaps = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const neutral = (css: CSSStyleDeclaration) =>
  (!(css as any).zoom || ['normal', '1'].includes((css as any).zoom)) &&
  (!(css as any).contentVisibility || (css as any).contentVisibility === 'visible') &&
  (!css.opacity || Number(css.opacity) === 1) &&
  (!css.filter || css.filter === 'none') &&
  (!css.mixBlendMode || css.mixBlendMode === 'normal') &&
  (!css.clip || css.clip === 'auto') &&
  ['clipPath', 'maskImage', 'webkitMaskImage'].every(
    (key) => !(css as any)[key] || (css as any)[key] === 'none'
  ) &&
  ['transform', 'rotate', 'scale', 'translate'].every(
    (k) => !(css as any)[k] || (css as any)[k] === 'none'
  );
/** Conservative scene admission. Overlapping siblings and painted ancestors
 * are unavailable rather than silently omitted from an alleged DOM backdrop. */
export function inspectCanvasBackdrop(
  host: HTMLElement,
  frame: CanvasBackdropFrame | null,
  paintOutset = 0
) {
  const fail = (reason: string) => ({ valid: false as const, reason });
  if (
    !frame ||
    !host.isConnected ||
    !frame.scope.isConnected ||
    !frame.canvas.isConnected ||
    !frame.scope.contains(host) ||
    host === frame.scope ||
    host.ownerDocument !== frame.scope.ownerDocument ||
    frame.canvas.parentElement !== frame.scope
  )
    return fail('source-scope-unavailable');
  if (host.contains(frame.canvas)) return fail('source-includes-own-output');
  const win = host.ownerDocument.defaultView;
  if (!win) return fail('source-document-unavailable');
  const source = frame.canvas.getBoundingClientRect(),
    target = host.getBoundingClientRect();
  if (!Number.isFinite(paintOutset) || paintOutset < 0 || paintOutset > 165)
    return fail('source-paint-outset-unavailable');
  const paint = {
    left: target.left - paintOutset,
    top: target.top - paintOutset,
    right: target.right + paintOutset,
    bottom: target.bottom + paintOutset,
  } as DOMRect;
  if (
    source.width <= 0 ||
    source.height <= 0 ||
    target.width <= 0 ||
    target.height <= 0 ||
    paint.left < source.left ||
    paint.top < source.top ||
    paint.right > source.right ||
    paint.bottom > source.bottom
  )
    return fail('source-bounds-unavailable');
  const dpr = win.devicePixelRatio;
  if (
    Math.ceil(source.width * dpr) !== frame.width ||
    Math.ceil(source.height * dpr) !== frame.height ||
    frame.canvas.width !== frame.width ||
    frame.canvas.height !== frame.height
  )
    return fail('source-resize-or-dpr-stale');
  const canvasCss = win.getComputedStyle(frame.canvas);
  if (
    [
      'borderTopWidth',
      'borderRightWidth',
      'borderBottomWidth',
      'borderLeftWidth',
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
    ].some((name) => parseFloat((canvasCss as any)[name] || '0') !== 0)
  )
    return fail('source-canvas-insets-unavailable');
  if (canvasCss.display === 'none' || canvasCss.visibility === 'hidden' || !neutral(canvasCss))
    return fail('source-not-visible-or-composited');
  let current: Element | null = host;
  while (current) {
    const css = win.getComputedStyle(current);
    if (!neutral(css)) return fail('source-compositing-unavailable');
    if (css.visibility && css.visibility !== 'visible')
      return fail('source-not-visible-or-composited');
    // Painted ancestry is the more specific diagnosis: an opaque ancestor
    // already hides the canvas even when it also clips expansion, so a
    // scrolling painted panel reports paint before clip.
    if (
      current !== host &&
      current !== frame.scope &&
      (!transparent(css.backgroundColor) || (css.backgroundImage && css.backgroundImage !== 'none'))
    )
      return fail('source-painted-ancestor');
    if (current !== host) {
      if (hasAuthoredPseudoPaint(current, true)) return fail('source-painted-ancestor-pseudo');
      const outline = readBorderOutline(current, true);
      if (outline.status === 'unsupported') return fail('source-ancestor-outline-unsupported');
      if (outline.status === 'border' && !rectangleInsideBorder(paint, outline.border))
        return fail('source-painted-ancestor-border');
    }
    if (
      paintOutset > 0 &&
      ([css.overflow, css.overflowX, css.overflowY].some((v) => v && v !== 'visible') ||
        /(?:paint|strict|content)/.test(css.contain))
    )
      return fail('source-expanded-paint-clipped');
    if (current === frame.scope) break;
    current = composedParent(current);
  }
  if (current !== frame.scope) return fail('source-cross-scope');
  for (
    let ancestor: Element | null = composedParent(frame.scope);
    ancestor;
    ancestor = composedParent(ancestor)
  ) {
    const css = win.getComputedStyle(ancestor);
    if (!neutral(css)) return fail('source-ancestor-compositing-unavailable');
    if (hasAuthoredPseudoPaint(ancestor, true)) return fail('source-painted-ancestor-pseudo');
    const outline = readBorderOutline(ancestor, true);
    if (outline.status === 'unsupported') return fail('source-ancestor-outline-unsupported');
    if (outline.status === 'border' && !rectangleInsideBorder(paint, outline.border))
      return fail('source-painted-ancestor-border');
    if (
      paintOutset > 0 &&
      ([css.overflow, css.overflowX, css.overflowY].some((v) => v && v !== 'visible') ||
        /(?:paint|strict|content)/.test(css.contain))
    )
      return fail('source-expanded-paint-clipped');
  }
  const stack: Element[] = Array.from(frame.scope.children);
  while (stack.length) {
    const element = stack.pop()!;
    if (element === frame.canvas || element === host) continue;
    const enclosesHost = element.contains(host);
    if (!enclosesHost) {
      const css = win.getComputedStyle(element);
      if (css.display === 'none' || Number(css.opacity || '1') === 0) continue;
      if (hasAuthoredPseudoPaint(element)) return fail('source-authored-pseudo-unavailable');
      const bounds = contactCarrierBounds(element);
      if (bounds && overlaps(paint, bounds)) return fail('source-overlapping-content');
    }
    for (let i = element.children.length - 1; i >= 0; i--) stack.push(element.children[i]!);
  }
  return {
    valid: true as const,
    reason: 'visible-app-canvas',
    bounds: [
      (target.left - source.left) / source.width,
      (target.top - source.top) / source.height,
      target.width / source.width,
      target.height / source.height,
    ] as [number, number, number, number],
  };
}
