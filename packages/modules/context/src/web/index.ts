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

export const requireProvider = <S>(src: S | undefined, debugName: string, origin: string): S => {
  if (src === undefined) throw new MissingProviderError({ debugName }, origin);
  return src;
};

export const missingProvider =
  (debugName: string, origin: string): (() => never) =>
  () => {
    throw new MissingProviderError({ debugName }, origin);
  };
