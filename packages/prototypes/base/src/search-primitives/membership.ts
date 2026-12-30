// SearchContext stays serializable. Unchanged snapshots keep their order and
// identity, and Item/Chip subscribers share one membership index.
const memberships = new WeakMap<readonly string[], ReadonlySet<string>>();

function sameSearchList(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}

// Callers pass fresh, root-owned arrays. Never retain a mutable provider list.
export function searchSnapshot(values: string[], previous?: readonly string[]): readonly string[] {
  if (previous && Object.isFrozen(previous) && sameSearchList(values, previous)) return previous;
  Object.freeze(values);
  return values;
}

export function indexedSearchList(
  values: string[],
  previous?: readonly string[]
): readonly string[] {
  const snapshot = searchSnapshot(values, previous);
  if (snapshot === values && values.length > 1) memberships.set(values, new Set(values));
  return snapshot;
}

export function searchIncludes(values: readonly string[], value: string): boolean {
  // A custom provider may supply mutable lists. Never cache those by identity.
  return memberships.get(values)?.has(value) ?? values.includes(value);
}
