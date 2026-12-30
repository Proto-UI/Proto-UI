import { createLiveGlassFilter, type LiveGlassShape } from './live-filter';

/**
 * What only the browser can answer: something other than flat boxes lies between the scene and the
 * part, or the part is not over the scene.
 */
const UNSEEN = new Set([
  'source-scope-unavailable',
  'source-bounds-unavailable',
  'source-cross-scope',
  'source-overlapping-content',
  'source-authored-pseudo-unavailable',
  'source-painted-ancestor',
  'source-painted-ancestor-pseudo',
  'source-painted-ancestor-border',
  'source-ancestor-outline-unsupported',
]);

/** The other browsers accept the value and draw nothing, so support has to be known by name. */
function drawsFilters(window: Window): boolean {
  const { userAgentData, userAgent } = window.navigator as Navigator & {
    userAgentData?: { brands?: readonly { brand: string }[] };
  };
  const chromium =
    userAgentData?.brands?.some(({ brand }) => brand === 'Chromium') ??
    / Chrome\/\d/.test(userAgent);
  const css = (window as Window & { CSS?: typeof CSS }).CSS;
  return chromium && !!css?.supports?.('backdrop-filter', 'url("#f")');
}

const NONE = new Set(['', 'none', 'normal', 'auto']);
/** Whether an ancestor hands its content on as one picture, so that nothing behind it shows. */
function isolates(css: CSSStyleDeclaration): boolean {
  const { clipPath, maskImage, webkitMaskImage, backdropFilter, willChange } = css as {
    [key: string]: any;
  };
  return (
    Number(css.opacity || '1') < 1 ||
    ![css.filter, css.mixBlendMode, clipPath, maskImage, webkitMaskImage, backdropFilter].every(
      (value) => !value || NONE.has(value)
    ) ||
    /opacity|filter|clip-path|mask|mix-blend/.test(willChange ?? '')
  );
}

/**
 * Whether the browser itself can give this part what lies behind it. Glass inside another glass
 * stays without: the picture would leave out the outer one.
 */
export function seesLiveBackdrop(host: HTMLElement, reason: string): boolean {
  const window = host.ownerDocument.defaultView!;
  if (!UNSEEN.has(reason) || !host.isConnected || !drawsFilters(window)) return false;
  for (let node: Node | null = host; (node = above(node)); ) {
    const { dataset } = node as HTMLElement;
    if (dataset?.materialQuality === 'self-optical' || dataset?.materialIntent) return false;
    if (isolates(window.getComputedStyle(node as Element))) return false;
  }
  return true;
}
function above(node: Node): Element | null {
  const parent: Node | null = (node as Partial<Element>).assignedSlot ?? node.parentNode;
  if (parent?.nodeType === 11) return (parent as Partial<ShadowRoot>).host ?? null;
  return parent?.nodeType === 1 ? (parent as Element) : null;
}

/** Enough for the parts of one page. Making a filter draws two pictures of the whole shape. */
const KEPT = 24;
const filters = new WeakMap<Document, Map<string, string>>();
/** A larger map has softer edges, which only shows on panels much larger than a menu. */
const MAP_PIXELS = 400_000;

export function liveGlassFilter(document: Document, shape: LiveGlassShape): string {
  const dpr = Math.min(shape.dpr, Math.sqrt(MAP_PIXELS / (shape.width * shape.height)));
  const key = JSON.stringify({ ...shape, dpr });
  let known = filters.get(document);
  if (!known) filters.set(document, (known = new Map()));
  const filter = known.get(key) ?? createLiveGlassFilter(document, { ...shape, dpr });
  known.delete(key);
  known.set(key, filter);
  if (known.size > KEPT) known.delete(known.keys().next().value!);
  return filter;
}
