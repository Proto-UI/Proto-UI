import { runAllSteps } from '../host/synchronous-steps';
import {
  alphaOf,
  composedParent,
  createFlatBoxes,
  isBlurred,
  overlaps,
  signFlatBoxes,
  type OverGlassPolicy,
} from './flat-boxes';
import { isGlassLayer } from './glass-layer';
import { readBorderOutline, rectangleInsideBorder } from './border-outline';
import { TOUCH_LIGHT_MARK } from '@proto.ui/module-feedback/web';
/** A bounded source is the visible application canvas itself. No DOM capture,
 * screenshot API, external image fetch, or self-output sampling is performed. */
export type CanvasBackdropFrame = Readonly<{
  revision: number;
  width: number;
  height: number;
  /** Pixels of the picture per CSS pixel. Below the pixel ratio of the screen for a large canvas. */
  ratio?: number;
  pixels: Uint8Array;
  canvas: HTMLCanvasElement;
  scope: HTMLElement;
}>;
export type CanvasBackdropLease = {
  /** 背板暂时不可用时，场景仍然限定可采样的范围。 */
  readonly scope?: HTMLElement;
  current(): CanvasBackdropFrame | null;
  subscribe(invalidate: () => void): () => void;
  draw(paint: (context: CanvasRenderingContext2D, width: number, height: number) => void): void;
  revoke(): void;
  dispose(): void;
};
/** A larger canvas is painted at a lower resolution, so that its picture stays in this many pixels. */
const LONGEST = 2048;
function pictureSize(rect: DOMRect, dpr: number) {
  const ratio = Math.min(dpr, LONGEST / Math.max(rect.width, rect.height));
  const size = (length: number) => Math.min(LONGEST, Math.ceil(length * ratio));
  return { ratio, width: size(rect.width), height: size(rect.height) };
}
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
    scope,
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
        const { width, height, ratio } = pictureSize(rect, dpr);
        if (![width, height, dpr].every(Number.isFinite) || width < 1 || height < 1) return;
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
        frame = Object.freeze({
          revision: operation,
          width,
          height,
          ratio,
          pixels,
          canvas,
          scope,
        });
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
const holds = (outer: DOMRect, inner: DOMRect) =>
  inner.left >= outer.left &&
  inner.top >= outer.top &&
  inner.right <= outer.right &&
  inner.bottom <= outer.bottom;
const clips = (css: CSSStyleDeclaration) =>
  [css.overflowX, css.overflowY].every((value) => ['hidden', 'clip'].includes(value));
/** Nothing but the box, its place and its opacity decides how the element reaches the screen. */
const plain = (css: CSSStyleDeclaration, mayBlur = false) =>
  (!(css as any).zoom || ['normal', '1'].includes((css as any).zoom)) &&
  (!(css as any).contentVisibility || (css as any).contentVisibility === 'visible') &&
  (!css.filter || css.filter === 'none' || (mayBlur && isBlurred(css))) &&
  (!css.mixBlendMode || css.mixBlendMode === 'normal') &&
  (!css.clip || css.clip === 'auto') &&
  ['clipPath', 'maskImage', 'webkitMaskImage'].every(
    (key) => !(css as any)[key] || (css as any)[key] === 'none'
  );
/** How much an element is enlarged along each axis, or nothing if it is also turned or skewed. */
function enlargement(css: CSSStyleDeclaration): readonly [number, number] | null {
  const { transform, rotate, scale } = css as { [key: string]: any };
  if (rotate && rotate !== 'none') return null;
  let [x, y] = [1, 1];
  if (transform && transform !== 'none') {
    const matrix = /^matrix\(([^)]*)\)$/.exec(transform)?.[1]!.split(',').map(Number);
    if (matrix?.length !== 6 || Math.abs(matrix[1]!) > 1e-4 || Math.abs(matrix[2]!) > 1e-4)
      return null;
    [x, y] = [matrix[0]!, matrix[3]!];
  }
  if (scale && scale !== 'none') {
    const parts = String(scale).split(/\s+/).map(Number);
    x *= parts[0]!;
    y *= parts[1] ?? parts[0]!;
  }
  return x > 0 && y > 0 ? [x, y] : null;
}
/** A pseudo-element has no box to ask for, and may paint outside its element. */
function hasPseudoPaint(element: Element): boolean {
  return ['::before', '::after'].some((pseudo) => {
    // The light under a finger stays inside the box of its part, which is checked by itself.
    if (pseudo === '::after' && element.hasAttribute(TOUCH_LIGHT_MARK)) return false;
    const css = element.ownerDocument.defaultView!.getComputedStyle(element, pseudo);
    return (
      !!css.content &&
      !['none', 'normal'].includes(css.content) &&
      css.display !== 'none' &&
      !['hidden', 'collapse'].includes(css.visibility) &&
      Number(css.opacity || '1') !== 0
    );
  });
}
/** Why the visible canvas is no picture of what lies behind the target, or nothing if it is. */
function sceneReason(
  frame: CanvasBackdropFrame,
  source: DOMRect,
  target: DOMRect,
  win: Window,
  host: HTMLElement
) {
  if (source.width <= 0 || source.height <= 0) return 'source-bounds-unavailable';
  const canvasCss = win.getComputedStyle(frame.canvas);
  if (!holds(source, target)) {
    // 滑入或按压时，固定画布只有覆盖整个视口才能保证越界部分不可见。
    const coversViewport =
      canvasCss.position === 'fixed' &&
      source.left === 0 &&
      source.top === 0 &&
      source.right === win.innerWidth &&
      source.bottom === win.innerHeight;
    // 锚定面板翻转或贴边后仍与完整场景相交时，由纹理边界承接外沿。
    const scopeRect = frame.scope.getBoundingClientRect();
    const fixedOverlayOverScene =
      win.getComputedStyle(host).position === 'fixed' &&
      host.style.getPropertyValue('--proto-ui-transform-origin') &&
      scopeRect.width > 0 &&
      scopeRect.height > 0 &&
      holds(source, scopeRect) &&
      !holds(scopeRect, target);
    if (
      !overlaps(target, source) ||
      (!coversViewport && !clips(win.getComputedStyle(frame.scope)) && !fixedOverlayOverScene)
    )
      return 'source-bounds-unavailable';
  }
  const size = pictureSize(source, win.devicePixelRatio);
  if (
    size.width !== frame.width ||
    size.height !== frame.height ||
    frame.canvas.width !== frame.width ||
    frame.canvas.height !== frame.height
  )
    return 'source-resize-or-dpr-stale';
  if (
    ['Top', 'Right', 'Bottom', 'Left']
      .flatMap((side) => [`border${side}Width`, `padding${side}`])
      .some((name) => parseFloat((canvasCss as any)[name] || '0') !== 0)
  )
    return 'source-canvas-insets-unavailable';
  if (
    canvasCss.display === 'none' ||
    canvasCss.visibility === 'hidden' ||
    !plain(canvasCss) ||
    (canvasCss.opacity && Number(canvasCss.opacity) !== 1) ||
    enlargement(canvasCss)?.join() !== '1,1'
  )
    return 'source-not-visible-or-composited';
  return null;
}
/** The nearest box around the host that is opaque and covers it, so that nothing behind it shows. */
function coveringBox(
  host: HTMLElement,
  target: DOMRect,
  win: Window,
  scope?: HTMLElement
): Element | null {
  const { body, documentElement } = host.ownerDocument;
  // 画布过期时可以使用场景内的实色卡片，但不能退到整页并遍历无关内容。
  for (
    let node = host.parentElement;
    node && node !== scope && node !== body && node !== documentElement;
    node = node.parentElement
  ) {
    if (alphaOf(win.getComputedStyle(node).backgroundColor) < 1) continue;
    const outline = readBorderOutline(node, true);
    if (
      holds(node.getBoundingClientRect(), target) &&
      (outline.status !== 'border' || rectangleInsideBorder(target, outline.border))
    )
      return node;
  }
  return null;
}
/** 锚定面板的弹簧缩放整个图层。按展开位置采样一次，让浏览器连同文字一起缩放玻璃。
 * 只还原定位宿主自己的等比缩放，保留页面缩放、锚点移动和布局尺寸变化。 */
export function materialLayoutRect(host: HTMLElement, css: CSSStyleDeclaration, rect: DOMRect) {
  const scale = Number(css.scale);
  if (
    !(scale > 0) ||
    scale === 1 ||
    css.position !== 'fixed' ||
    css.transform !== 'none' ||
    css.boxSizing !== 'border-box' ||
    !host.style.getPropertyValue('--proto-ui-transform-origin')
  )
    return rect;
  const [x, y] = css.transformOrigin.split(' ').map(parseFloat);
  const width = parseFloat(css.width),
    height = parseFloat(css.height);
  if (!(width > 0 && height > 0 && Number.isFinite(x) && Number.isFinite(y))) return rect;
  const snap = (px: number) => Math.round(px * 64) / 64;
  // 极小的入场缩放会放大边界框舍入误差。由布局尺寸和祖先缩放还原，
  // 实测尺寸不符时保留原有的几何反推路径。
  let ox = 1,
    oy = 1;
  const win = host.ownerDocument.defaultView;
  for (let node = composedParent(host); win && node; node = composedParent(node)) {
    const outer = win.getComputedStyle(node);
    const factor = plain(outer) && enlargement(outer);
    if (!factor) {
      ox = NaN;
      break;
    }
    ox *= factor[0];
    oy *= factor[1];
  }
  if (
    !(
      Math.abs(rect.width - width * ox * scale) <= 1 / 64 &&
      Math.abs(rect.height - height * oy * scale) <= 1 / 64
    )
  ) {
    ox = rect.width / (width * scale);
    oy = rect.height / (height * scale);
  }
  return new DOMRect(
    snap(rect.left + x! * ox * (scale - 1)),
    snap(rect.top + y! * oy * (scale - 1)),
    snap(width * ox),
    snap(height * oy)
  );
}

/** Conservative scene admission. Flat boxes that are painted between the scene and the host belong
 * to its backdrop; they are returned in paint order. Any other paint there makes the backdrop
 * unavailable rather than being silently left out of it. An opaque box that covers the host needs
 * no scene behind it.
 * `scale` says how much larger than its layout box the host is shown, `reach` how far around the
 * host its glass reads, and `overGlass` whether one other glass may be among the boxes. */
export function inspectCanvasBackdrop(
  host: HTMLElement,
  frame: CanvasBackdropFrame | null,
  reach: number | ((target: DOMRect) => number) = 0,
  overGlass: OverGlassPolicy = false,
  scope = frame?.scope
) {
  const fail = (reason: string) => ({ valid: false as const, reason });
  const win = host.ownerDocument.defaultView;
  if (!win) return fail('source-document-unavailable');
  if (!host.isConnected) return fail('source-scope-unavailable');
  if (frame && host.contains(frame.canvas)) return fail('source-includes-own-output');
  const shown = host.getBoundingClientRect();
  const target =
    overGlass === true ? shown : materialLayoutRect(host, win.getComputedStyle(host), shown);
  if (typeof reach === 'function') reach = reach(target);
  const scene =
    frame &&
    frame.scope.isConnected &&
    frame.canvas.isConnected &&
    frame.scope.contains(host) &&
    host !== frame.scope &&
    host.ownerDocument === frame.scope.ownerDocument &&
    frame.canvas.parentElement === frame.scope
      ? frame
      : null;
  const picture = scene?.canvas.getBoundingClientRect();
  const missing = !picture
    ? 'source-scope-unavailable'
    : target.width <= 0 || target.height <= 0
      ? 'source-bounds-unavailable'
      : sceneReason(scene!, picture, target, win, host);
  const base =
    missing && target.width > 0 && target.height > 0 ? coveringBox(host, target, win, scope) : null;
  if (missing && !base) return fail(missing);
  const root = base ?? scene!.scope;
  const flat = createFlatBoxes(
    host,
    root,
    (css) => (plain(css) ? enlargement(css) : null),
    base ? null : scene!.canvas,
    overGlass
  );
  let scale: readonly [number, number] = [1, 1];
  let current: Element | null = host;
  while (current) {
    const css = win.getComputedStyle(current);
    // The part fades as a whole, so its opacity changes nothing about its glass.
    const larger = plain(css, current === host) && enlargement(css);
    if (!larger) return fail('source-compositing-unavailable');
    if (current !== scene?.scope && (current !== host || target === shown))
      scale = [scale[0] * larger[0], scale[1] * larger[1]];
    if (css.visibility && css.visibility !== 'visible')
      return fail('source-not-visible-or-composited');
    if (current !== host) {
      if (hasPseudoPaint(current)) return fail('source-painted-ancestor-pseudo');
      if (current !== scene?.scope) {
        if (!flat.addAncestor(current, target)) return fail('source-painted-ancestor');
      } else {
        const outline = readBorderOutline(current, true);
        if (outline.status === 'unsupported') return fail('source-ancestor-outline-unsupported');
        if (outline.status === 'border' && !rectangleInsideBorder(target, outline.border))
          return fail('source-painted-ancestor-border');
      }
    }
    if (current === root) break;
    current = composedParent(current);
  }
  if (current !== root) return fail('source-cross-scope');
  for (
    let ancestor: Element | null = base ? null : composedParent(root);
    ancestor;
    ancestor = composedParent(ancestor)
  ) {
    const css = win.getComputedStyle(ancestor);
    if (!plain(css) || !enlargement(css)) return fail('source-ancestor-compositing-unavailable');
    if (hasPseudoPaint(ancestor)) return fail('source-painted-ancestor-pseudo');
    const outline = readBorderOutline(ancestor, true);
    if (outline.status === 'unsupported') return fail('source-ancestor-outline-unsupported');
    if (outline.status === 'border' && !rectangleInsideBorder(target, outline.border))
      return fail('source-painted-ancestor-border');
  }
  // What the glass can read, cut to the picture that there is.
  const limit = base ? base.getBoundingClientRect() : picture!;
  const area = {
    left: Math.max(limit.left, target.left - reach),
    top: Math.max(limit.top, target.top - reach),
    right: Math.min(limit.right, target.right + reach),
    bottom: Math.min(limit.bottom, target.bottom + reach),
  };
  const stack: Element[] = Array.from(root.children);
  while (stack.length) {
    const element = stack.pop()!;
    if (element === frame?.canvas || element === host || isGlassLayer(element)) continue;
    if (!element.contains(host)) {
      const css = win.getComputedStyle(element);
      if (css.display === 'none' || Number(css.opacity || '1') === 0) continue;
      if (hasPseudoPaint(element)) return fail('source-authored-pseudo-unavailable');
      if (css.visibility !== 'hidden' && !flat.addBeside(element, target, area))
        return fail('source-overlapping-content');
    }
    for (let i = element.children.length - 1; i >= 0; i--) stack.push(element.children[i]!);
  }
  const boxes = flat.list();
  return {
    valid: true as const,
    reason: base ? 'flat-boxes' : 'visible-app-canvas',
    scale,
    target,
    /** Whether an opaque box covers what lies behind the host, so that no scene is read. */
    covered: !!base,
    /** The rectangle of the scene, or of the covering box. */
    limit,
    area,
    boxes,
    /** The first glass under this one, whose picture is among the boxes. */
    glass: flat.glass(),
    /** All lower glasses under this one, whose pictures are among the boxes. */
    glasses: flat.glasses(),
    /** Same boxes at the same place of the scene, wherever the page is scrolled to. */
    signature: signFlatBoxes(boxes, limit),
    bounds: [
      (target.left - limit.left) / limit.width,
      (target.top - limit.top) / limit.height,
      target.width / limit.width,
      target.height / limit.height,
    ] as [number, number, number, number],
  };
}
