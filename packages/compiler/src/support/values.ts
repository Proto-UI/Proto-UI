export class HostValueError extends TypeError {
  readonly code = 'invalid-host-value';
  readonly origin: string;

  constructor(expected: string, origin: string) {
    super(`${origin} requires ${expected}.`);
    this.name = 'HostValueError';
    this.origin = origin;
  }
}

// In Unicode mode a valid surrogate pair matches a single astral code point.
const loneSurrogate = /[\uD800-\uDFFF]/u;
const invalidTokenCharacter = /[\t\n\f\r \uD800-\uDFFF]/u;

export function missingInput(origin: string): never {
  throw new HostValueError('an explicitly supplied input', origin);
}

export function readObject(value: unknown, origin: string): Readonly<Record<string, unknown>> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new HostValueError('a record', origin);
  return value as Readonly<Record<string, unknown>>;
}

export function ownMember(
  value: Readonly<Record<string, unknown>>,
  name: string,
  origin: string
): unknown {
  if (!Object.hasOwn(value, name))
    throw new HostValueError(`an own field ${JSON.stringify(name)}`, origin);
  return value[name];
}

export function readText(value: unknown, origin: string): string {
  if (typeof value !== 'string' || loneSurrogate.test(value)) {
    throw new HostValueError('well-formed Unicode text', origin);
  }
  return value;
}

export function readEnum<const Key extends string>(
  value: unknown,
  options: readonly Key[],
  origin: string
): Key {
  if (typeof value !== 'string' || !options.includes(value as Key))
    throw new HostValueError('one of its declared text options', origin);
  return value as Key;
}

export function readBool(value: unknown, origin: string): boolean {
  if (typeof value !== 'boolean') throw new HostValueError('a boolean', origin);
  return value;
}

export function readNumber(value: unknown, origin: string): number {
  if (typeof value !== 'number') throw new HostValueError('a binary64 number', origin);
  return value;
}

export function readUnit(value: unknown, origin: string): undefined {
  if (value !== undefined) throw new HostValueError('undefined', origin);
  return undefined;
}

export function readTextList(value: unknown, origin: string): readonly string[] {
  if (!Array.isArray(value)) throw new HostValueError('an ordered list of text', origin);
  const snapshot: string[] = [];
  const length = value.length;
  for (let i = 0; i < length; i++) snapshot.push(readText(value[i], `${origin}[${i}]`));
  return Object.freeze(snapshot);
}

export function readTokens(value: unknown, origin: string): readonly string[] {
  if (!Array.isArray(value)) throw new HostValueError('an ordered list of style tokens', origin);
  const length = value.length;
  const snapshot: string[] = [];
  for (let index = 0; index < length; index++) {
    const token: unknown = value[index];
    if (typeof token !== 'string' || !token || invalidTokenCharacter.test(token)) {
      throw new HostValueError(
        'a nonempty Unicode token without ASCII whitespace',
        `${origin}[${index}]`
      );
    }
    snapshot.push(token);
  }
  return Object.freeze(snapshot);
}

export function sameTokens(left: readonly string[], right: readonly string[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index++) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

export function readCallback<T extends (...args: never[]) => unknown>(
  callback: T | undefined,
  origin: string
): T | undefined {
  if (callback !== undefined && typeof callback !== 'function') {
    throw new HostValueError('a callback or undefined', origin);
  }
  return callback;
}

/** Only used at module initialization for NaNs with a noncanonical bit pattern. */
export function numberFromBits(high: number, low: number): number {
  const bits = new DataView(new ArrayBuffer(8));
  bits.setUint32(0, high);
  bits.setUint32(4, low);
  return bits.getFloat64(0);
}

export type InputPresence<T> =
  | { readonly kind: 'omitted' }
  | { readonly kind: 'present'; readonly value: T };
export const omittedInput = Object.freeze({ kind: 'omitted' } as const);
export function presentInput<T>(value: T) {
  return Object.freeze({ kind: 'present' as const, value });
}

/**
 * Inputs as last accepted. While a fixed input is violated the previous inputs
 * stay in force, and each distinct violation is reported once.
 */
export function acceptedInputs<Inputs>(
  read: () => Inputs,
  check: (before: Inputs, after: Inputs) => void,
  report: (error: HostValueError) => void = (error) => console.error(error)
): () => Inputs {
  let accepted: { inputs: Inputs } | undefined;
  let reported: HostValueError | undefined;
  return () => {
    const next = read();
    if (accepted) {
      try {
        check(accepted.inputs, next);
      } catch (error) {
        if (!(error instanceof HostValueError)) throw error;
        if (!reported || reported.origin !== error.origin || reported.message !== error.message) {
          reported = error;
          report(error);
        }
        return accepted.inputs;
      }
    }
    reported = undefined;
    accepted = { inputs: next };
    return next;
  };
}
