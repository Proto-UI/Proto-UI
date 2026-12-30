const layers = new WeakSet<Node>();

/** A canvas that shows the glass of its parent. It is no content of the part, for nobody. */
export const isGlassLayer = (node: Node): boolean => layers.has(node);

/** Elements that show no children. */
const LEAVES = 'input, textarea, select, img, video, audio, canvas, iframe, object, embed, hr, br';

/** Whether a layer in this part would show the whole of its glass and stay where the part is. */
export function canHoldGlassLayer(host: HTMLElement, css: CSSStyleDeclaration): boolean {
  if (host.matches(LEAVES) || ['inline', 'contents', 'none'].includes(css.display)) return false;
  const cut = [css.overflowX, css.overflowY].some((value) => value && value !== 'visible');
  if (!cut) return true;
  // The part cuts at the inner side of its border, and what scrolls takes the layer along.
  return (
    ['Top', 'Right', 'Bottom', 'Left'].every(
      (side) => !parseFloat(css.getPropertyValue(`border-${side.toLowerCase()}-width`))
    ) &&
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
  return {
    canvas,
    /** `opacity` is a CSS value. */
    show(css: CSSStyleDeclaration, opacity: string) {
      const outside = (side: string) =>
        `${-(parseFloat(css.getPropertyValue(`border-${side}-width`)) || 0)}px`;
      const [top, left] = [outside('top'), outside('left')];
      canvas.style.cssText =
        `position:absolute;z-index:-1;pointer-events:none;margin:0;padding:0;border:0;max-width:none;` +
        `top:${top};left:${left};width:calc(100% - 2 * ${left});height:calc(100% - 2 * ${top});` +
        `border-radius:inherit;opacity:${opacity}`;
      if (canvas.parentNode === host) return;
      host.append(canvas);
      keeper.observe(host, { childList: true });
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
    },
  };
}
