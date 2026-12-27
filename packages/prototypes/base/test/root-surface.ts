/** Read only this instance's carrier, not a nested component's Root Surface.
 * Unmigrated family fixtures deliberately retain the legacy host fallback. */
export function rootSurface(element: Element): HTMLElement {
  if (element.hasAttribute('data-pui-root-layout')) return element as HTMLElement;
  const root = element.shadowRoot ?? element;
  const surface = Array.from(root.children).find((child) => child.matches('[part~="surface"]'));
  return (surface ?? element) as HTMLElement;
}
