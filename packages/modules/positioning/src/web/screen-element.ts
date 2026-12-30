/**
 * The element that is the screen for fixed boxes below `target`: the nearest ancestor with paint
 * containment. The browser places them in its padding box and cuts them at its edge, so the window
 * says nothing about their room. Null means that the window is the screen.
 */
export function screenElement(target: Element): HTMLElement | null {
  const view = target.ownerDocument.defaultView;
  for (let node = parentOf(target); view && node; node = parentOf(node))
    if (/paint|strict|content/.test(view.getComputedStyle(node).getPropertyValue('contain')))
      return node as HTMLElement;
  return null;
}

/** Where the padding box of the screen starts in the window, and how much larger it is shown. */
export function screenOrigin(target: Element): { x: number; y: number; scale: number } {
  const screen = screenElement(target);
  if (!screen) return { x: 0, y: 0, scale: 1 };
  const box = screen.getBoundingClientRect();
  const scale = screen.offsetWidth > 0 && box.width > 0 ? box.width / screen.offsetWidth : 1;
  return {
    x: box.left + screen.clientLeft * scale,
    y: box.top + screen.clientTop * scale,
    scale,
  };
}

/** The parent as the reader sees it, through slots and shadow roots. */
export function parentOf(element: Element): Element | null {
  const root = element.getRootNode();
  return (
    element.assignedSlot ??
    element.parentElement ??
    ('host' in root ? (root as ShadowRoot).host : null)
  );
}
