/**
 * A hierarchy as two lists: `parents[i]` is the parent of `keys[i]`, or '' at the top level.
 * The GPUI and Flutter supports hold the same operations.
 */

/** The parent of `key`, then its parent, up to the top level. A cycle ends at its first repeat. */
export function listAncestors(
  keys: readonly string[],
  parents: readonly string[],
  key: string
): string[] {
  const found: string[] = [];
  for (let at = keys.indexOf(key); at >= 0; ) {
    const parent = parents[at] ?? '';
    if (parent === '' || found.includes(parent)) break;
    found.push(parent);
    at = keys.indexOf(parent);
  }
  return found;
}

/** The keys directly below `parent`, in list order. */
export function listChildren(
  keys: readonly string[],
  parents: readonly string[],
  parent: string
): string[] {
  return keys.filter((_, index) => (parents[index] ?? '') === parent);
}

/**
 * Parents before their children, and only below `expanded` parents. Empty when a key is empty or
 * repeated, a parent is missing, or the parents form a cycle.
 */
export function listPreorder(
  keys: readonly string[],
  parents: readonly string[],
  expanded: readonly string[]
): string[] {
  const below = new Map<string, string[]>(keys.map((key) => [key, []]));
  if (below.size !== keys.length || below.has('')) return [];
  const top: string[] = [];
  for (const [index, key] of keys.entries()) {
    const parent = parents[index] ?? '';
    const siblings = parent === '' ? top : below.get(parent);
    if (!siblings) return [];
    siblings.push(key);
  }
  const open = new Set(expanded);
  const shown: string[] = [];
  let reached = 0;
  const pending = top.reverse().map((key) => ({ key, visible: true }));
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { key, visible } = next;
    reached++;
    if (visible) shown.push(key);
    for (const child of below.get(key)!.reverse())
      pending.push({ key: child, visible: visible && open.has(key) });
  }
  return reached === keys.length ? shown : [];
}
