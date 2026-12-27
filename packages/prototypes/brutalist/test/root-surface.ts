/** The explicit physical capability owner; the custom-element shell is not a second owner. */
export function rootSurface<T extends Element>(element: T): T {
  return (element.shadowRoot?.querySelector('[part~="surface"]') ??
    Array.from(element.children).find((child) =>
      child.getAttribute('part')?.split(/\s+/).includes('surface')
    ) ??
    element) as T;
}

export function styleContains(element: Element, token: string): boolean {
  return (rootSurface(element).getAttribute('data-pui-style') ?? '').split(/\s+/).includes(token);
}
