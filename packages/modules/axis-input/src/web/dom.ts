export const isDomNode = (value: unknown): value is Node =>
  !!value && typeof (value as Node).nodeType === 'number';

export const isHtmlElement = (value: unknown): value is HTMLElement =>
  isDomNode(value) &&
  value.nodeType === 1 &&
  (value as Element).namespaceURI === 'http://www.w3.org/1999/xhtml';

export const isShadowRoot = (value: unknown): value is ShadowRoot =>
  isDomNode(value) && value.nodeType === 11 && 'host' in value;

export function observeDomDetach(
  targets: readonly HTMLElement[],
  onMutation: () => void
): MutationObserver | null {
  if (typeof MutationObserver !== 'function') return null;
  const roots = new Set<Node>();
  for (const target of targets) {
    const docEl = target.ownerDocument?.documentElement;
    if (docEl) roots.add(docEl);
    for (let cur: Node | null = target; cur; ) {
      const root = cur.getRootNode();
      if (!isShadowRoot(root)) break;
      roots.add(root);
      cur = root.host;
    }
  }
  if (!roots.size) return null;
  const observer = new MutationObserver(onMutation);
  for (const root of roots) observer.observe(root, { childList: true, subtree: true });
  return observer;
}
