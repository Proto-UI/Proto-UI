// SearchContext stays serializable. The root publishes a new ordered list for
// each snapshot, and its Item/Chip subscribers share one membership index.
const memberships = new WeakMap<readonly string[], ReadonlySet<string>>();

export function indexedSearchList(values: string[]): string[] {
  if (values.length > 1) memberships.set(Object.freeze(values), new Set(values));
  return values;
}

export function searchIncludes(values: readonly string[], value: string): boolean {
  // A custom provider may supply mutable lists. Never cache those by identity.
  return memberships.get(values)?.has(value) ?? values.includes(value);
}
