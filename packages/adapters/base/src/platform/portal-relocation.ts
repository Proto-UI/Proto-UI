/** Exact synchronous DOM transport authority, shared by Runtime and compiled WC hosts. */
type Transfer = {
  document: Document;
  path: readonly Node[];
  previous?: Transfer;
  claimed?: boolean;
  revoked?: boolean;
};
const transfers = new WeakMap<Node, Transfer>();
const parentOf = (node: Node): Node | null =>
  node.parentNode ?? (node.nodeType === 11 && 'host' in node ? (node as ShadowRoot).host : null);
export const webPortalRelocationPath = (node: Node): Node[] => {
  const path: Node[] = [];
  for (let next: Node | null = node; next; next = parentOf(next)) path.push(next);
  return path;
};
export function isWebOwnedRelocating(node: Node): boolean {
  const transfer = transfers.get(node);
  if (!transfer || transfer.revoked || node.ownerDocument !== transfer.document) return false;
  const path = webPortalRelocationPath(node);
  return path.length === transfer.path.length && path.every((part, i) => part === transfer.path[i]);
}
/** A compiled lifecycle skips only a still-connected owned transport. */
export function isWebPortalRelocating(node: Node): boolean {
  return node.isConnected && isWebOwnedRelocating(node);
}
export function wasWebPortalRelocationRevoked(node: Node): boolean {
  return Boolean(transfers.get(node)?.revoked);
}
export function claimWebPortalRelocation(node: Node): (() => boolean) | null {
  const transfer = transfers.get(node);
  if (!transfer) return null;
  if (transfer.claimed || !isWebOwnedRelocating(node)) {
    transfer.revoked = true;
    return null;
  }
  transfer.claimed = true;
  return () => {
    if (transfers.get(node) !== transfer) return false;
    if (!isWebOwnedRelocating(node)) transfer.revoked = true;
    return !transfer.revoked;
  };
}
export function withWebPortalRelocation<T>(
  roots: readonly Node[],
  destination: Node,
  move: () => T,
  stagingRoot?: Node
): T {
  const acquired: Array<[Node, Transfer]> = [];
  const seen = new Set<Node>();
  const visit = (node: Node, path: readonly Node[]) => {
    if (seen.has(node)) return;
    seen.add(node);
    if (!node.ownerDocument || node.ownerDocument !== destination.ownerDocument) return;
    const transfer = { document: node.ownerDocument, path, previous: transfers.get(node) };
    transfers.set(node, transfer);
    acquired.push([node, transfer]);
    for (const child of node.childNodes) visit(child, [child, ...path]);
    const shadow = (node as Element).shadowRoot;
    if (shadow) visit(shadow, [shadow, ...path]);
  };
  try {
    const parentPath = webPortalRelocationPath(destination);
    for (const root of roots) {
      if (stagingRoot) {
        const path = webPortalRelocationPath(root),
          index = path.indexOf(stagingRoot);
        if (index < 1) continue;
        visit(root, [...path.slice(0, index), ...parentPath]);
      } else visit(root, [root, ...parentPath]);
    }
    return move();
  } finally {
    for (const [node, transfer] of acquired) {
      if (transfers.get(node) !== transfer) continue;
      if (transfer.previous) transfers.set(node, transfer.previous);
      else transfers.delete(node);
    }
  }
}
