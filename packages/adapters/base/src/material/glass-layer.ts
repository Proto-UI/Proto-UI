const layers = new WeakSet<Node>();

/** A canvas that shows the glass of its parent. It is no content of the part, for nobody. */
export const isGlassLayer = (node: Node): boolean => layers.has(node);

/** Elements that show no children. */
const LEAVES = 'input, textarea, select, img, video, audio, canvas, iframe, object, embed, hr, br';

/** Whether a layer in this part would show the whole of its glass and stay where the part is. */
export function canHoldGlassLayer(
  host: HTMLElement,
  css: CSSStyleDeclaration,
  /** Whether the border of the part gives way to the glass. */
  hairline = false
): boolean {
  if (host.matches(LEAVES) || ['inline', 'contents', 'none'].includes(css.display)) return false;
  // A shadow tree only shows children that it has a place for.
  if (host.shadowRoot && !host.shadowRoot.querySelector('slot:not([name])')) return false;
  const bordered = ['top', 'right', 'bottom', 'left'].filter((side) =>
    parseFloat(css.getPropertyValue(`border-${side}-width`))
  );
  // Children lie over the border of their parent, and the glass reaches under it.
  const clear = /^(transparent|rgba\(.*, 0\)|.*\/ 0\))$/;
  if (
    !hairline &&
    bordered.some((side) => !clear.test(css.getPropertyValue(`border-${side}-color`)))
  )
    return false;
  const cut = [css.overflowX, css.overflowY].some((value) => value && value !== 'visible');
  if (!cut) return true;
  // The part cuts at the inner side of its border, and what scrolls takes the layer along.
  return (
    !bordered.length &&
    host.scrollWidth <= host.clientWidth &&
    host.scrollHeight <= host.clientHeight
  );
}

/**
 * The glass as a canvas under the content of its part. It gets each picture straight from the
 * graphics card, in the same frame: nothing is read back, encoded or decoded.
 */
export function createGlassLayer(host: HTMLElement) {
  const window = host.ownerDocument.defaultView!;
  const canvas = host.ownerDocument.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return null;
  layers.add(canvas);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.puiGlassLayer = '';
  // A framework that replaces all of the content also drops the layer. It is back before the next paint.
  const keeper = new window.MutationObserver(() => {
    if (canvas.parentNode !== host) host.append(canvas);
  });
  // The canvas is placed in its part and stays above what is behind it. Whoever places the part, such
  // as a positioned panel, may write its own value over this at any time.
  const lent = { position: 'relative', isolation: 'isolate' };
  const before = new Map<keyof typeof lent, string>();
  const lend = (name: keyof typeof lent) => {
    if (host.style[name] === lent[name]) return;
    before.set(name, host.style[name]);
    host.style[name] = lent[name];
  };
  return {
    canvas,
    /**
     * `opacity` is a CSS value. The picture has the edge of the shape already. The lowest level keeps
     * content with a negative level visible.
     */
    show(css: CSSStyleDeclaration, opacity: string) {
      const outside = (side: string) =>
        `${-(parseFloat(css.getPropertyValue(`border-${side}-width`)) || 0)}px`;
      const [top, right, bottom, left] = ['top', 'right', 'bottom', 'left'].map(outside);
      canvas.style.cssText =
        `position:absolute;z-index:-2147483648;pointer-events:none;margin:0;padding:0;border:0;max-width:none;` +
        `top:${top};left:${left};width:calc(100% - ${left} - ${right});height:calc(100% - ${top} - ${bottom});` +
        `opacity:${opacity}`;
      if (css.position === 'static') lend('position');
      if (css.isolation !== lent.isolation) lend('isolation');
      if (canvas.parentNode === host) return;
      host.append(canvas);
      keeper.observe(host, { childList: true });
    },
    /** While something else shows the glass. */
    hide(hidden: boolean) {
      canvas.style.visibility = hidden ? 'hidden' : '';
    },
    draw(picture: HTMLCanvasElement) {
      if (canvas.width !== picture.width) canvas.width = picture.width;
      if (canvas.height !== picture.height) canvas.height = picture.height;
      context.globalCompositeOperation = 'copy';
      context.drawImage(picture, 0, 0);
    },
    remove() {
      keeper.disconnect();
      canvas.remove();
      for (const [name, value] of before)
        if (host.style[name] === lent[name]) host.style[name] = value;
      before.clear();
    },
  };
}
