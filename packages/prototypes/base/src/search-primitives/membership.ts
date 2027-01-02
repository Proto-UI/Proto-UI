// SearchContext stays serializable. Unchanged snapshots keep their order and
// identity, and Item/Chip subscribers share one membership index.
const memberships = new WeakMap<readonly string[], ReadonlySet<string>>();

function sameSearchList(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}

// Callers pass fresh, root-owned arrays. Never retain a mutable provider list.
export function indexedSearchList(
  values: string[],
  previous?: readonly string[]
): readonly string[] {
  if (previous !== undefined && Object.isFrozen(previous) && sameSearchList(values, previous))
    return previous;
  return Object.freeze(values);
}

export function searchIncludes(values: readonly string[], value: string): boolean {
  // 在消费者实际收到的快照上按需建索引。自定义提供者的可变列表仍逐次读取。
  let index = memberships.get(values);
  if (!index) {
    if (values.length < 2 || !Object.isFrozen(values)) return values.includes(value);
    index = new Set(values);
    memberships.set(values, index);
  }
  return index.has(value);
}
