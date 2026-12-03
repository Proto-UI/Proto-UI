/** A required Context found no provider in the logical tree. */
export class MissingProviderError extends Error {
  readonly code = 'missing-provider';
  readonly key: { readonly debugName: string };
  readonly debugName: string;
  readonly origin: string;

  constructor(key: { readonly debugName: string }, origin: string) {
    super(`${origin}: required Context ${JSON.stringify(key.debugName)} has no matching provider.`);
    this.name = 'MissingProviderError';
    this.key = key;
    this.debugName = key.debugName;
    this.origin = origin;
  }
}

/** What the nearest provider handed down. A host whose own lookup returns
 * `undefined` without a provider fails here, as the contract requires. */
export function requireProvider<Source>(
  source: Source | undefined,
  debugName: string,
  origin: string
): Source {
  if (source === undefined) throw new MissingProviderError({ debugName }, origin);
  return source;
}
