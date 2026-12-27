import { styleContains as containsStyle } from '../../test-utils/style';

/** Read physical capability ownership, not a WC logical shell's attributes. */
export function surface(node: HTMLElement): HTMLElement {
  const inner = Array.from(node.shadowRoot?.children ?? node.children).find((child) =>
    child.getAttribute('part')?.split(/\s+/).includes('surface')
  );
  return inner instanceof HTMLElement ? inner : node;
}

export function styleContains(node: HTMLElement, token: string): boolean {
  return containsStyle(surface(node), token);
}
