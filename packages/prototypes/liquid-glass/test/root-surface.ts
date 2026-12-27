/** Resolve only this instance's explicit carrier, never a descendant component's surface. */
export function rootSurface(element: HTMLElement): HTMLElement {
  if (element.hasAttribute('data-pui-root-layout')) return element;
  const root = element.shadowRoot ?? element;
  const surface = Array.from(root.children).find((child) => child.matches('[part~="surface"]'));
  if (!(surface instanceof HTMLElement)) {
    throw new Error(`Missing Root Surface for ${element.localName}`);
  }
  return surface;
}
