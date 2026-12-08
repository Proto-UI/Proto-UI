/** Overlay policy owns arbitration; Event contributes only opaque input identity. */
const scopes = new WeakMap<object, Map<object, object>>();
const selections = new WeakMap<object, Map<object, { owner: object | null; delivered: boolean }>>();

export function joinEscapeScope(scope: object, owner: object): () => void {
  let owners = scopes.get(scope);
  if (!owners) scopes.set(scope, (owners = new Map()));
  const token = {};
  owners.delete(owner);
  owners.set(owner, token);
  return () => {
    if (owners.get(owner) === token) owners.delete(owner);
  };
}

export function ownsEscapeSample(scope: object, sample: object, owner: object): boolean {
  let byScope = selections.get(sample);
  if (!byScope) selections.set(sample, (byScope = new Map()));
  let selection = byScope.get(scope);
  if (!selection) {
    let top: object | null = null;
    const owners = scopes.get(scope);
    if (owners) for (top of owners.keys());
    byScope.set(scope, (selection = { owner: top, delivered: false }));
  }
  if (selection.delivered || selection.owner !== owner) return false;
  selection.delivered = true;
  return true;
}
