import { isScalarText, isStyleToken } from './value-domain.ts';

export class HostValueError extends TypeError {
  readonly code = 'invalid-host-value';
  readonly origin: string;
  constructor(expected: string, origin: string) {
    super(`${origin} requires ${expected}.`);
    this.name = 'HostValueError';
    this.origin = origin;
  }
}

const fail = (expected: string, origin: string): never => {
  throw new HostValueError(expected, origin);
};

export const missingInput = (origin: string): never => fail('an explicitly supplied input', origin);
export const readObject = (v: unknown, o: string): Readonly<Record<string, unknown>> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)
    ? (v as Readonly<Record<string, unknown>>)
    : fail('a record', o);
export const ownMember = (v: Readonly<Record<string, unknown>>, name: string, o: string): unknown =>
  Object.hasOwn(v, name) ? v[name] : fail(`an own field ${JSON.stringify(name)}`, o);
export const readText = (v: unknown, o: string): string =>
  isScalarText(v) ? v : fail('well-formed Unicode text', o);
export const readEnum = <const K extends string>(v: unknown, opts: readonly K[], o: string): K =>
  isScalarText(v) && opts.includes(v as K)
    ? (v as K)
    : fail('one of its declared text options', o);
export const readBool = (v: unknown, o: string): boolean =>
  typeof v === 'boolean' ? v : fail('a boolean', o);
export const readNumber = (v: unknown, o: string): number =>
  typeof v === 'number' ? v : fail('a binary64 number', o);
export const readUnit = (v: unknown, o: string): undefined =>
  v === undefined ? undefined : fail('undefined', o);
function readList(
  v: unknown,
  o: string,
  valid: (item: unknown) => item is string,
  list: string,
  element: string
): readonly string[] {
  if (!Array.isArray(v)) return fail(list, o);
  const out: string[] = [];
  // A getter may change length or delete a later element. Never fill a hole from the prototype.
  for (let i = 0, length = v.length; i < length; i++) {
    const item: unknown = Object.hasOwn(v, i) ? v[i] : undefined;
    if (!valid(item)) return fail(element, `${o}[${i}]`);
    out.push(item);
  }
  return Object.freeze(out);
}
export const readTextList = (v: unknown, o: string): readonly string[] =>
  readList(v, o, isScalarText, 'an ordered list of text', 'well-formed Unicode text');
export const readTokens = (v: unknown, o: string): readonly string[] =>
  readList(
    v,
    o,
    isStyleToken,
    'an ordered list of style tokens',
    'a nonempty Unicode token without ASCII whitespace'
  );
export const sameTokens = (a: readonly string[], b: readonly string[]): boolean =>
  a === b || (a.length === b.length && a.every((t, i) => t === b[i]));
export const readCallback = <T extends (...args: never[]) => unknown>(
  cb: T | undefined,
  o: string
): T | undefined => (cb === undefined || typeof cb === 'function' ? cb : fail('a callback or undefined', o));
export const numberFromBits = (hi: number, lo: number): number => {
  const b = new DataView(new ArrayBuffer(8));
  b.setUint32(0, hi);
  b.setUint32(4, lo);
  return b.getFloat64(0);
};

export type InputPresence<T> = { readonly kind: 'omitted' } | { readonly kind: 'present'; readonly value: T };
export const omittedInput = Object.freeze({ kind: 'omitted' } as const);
export const presentInput = <T>(value: T) => Object.freeze({ kind: 'present' as const, value });

export function acceptedInputs<I>(
  read: () => I,
  check: (before: I, after: I) => void,
  report: (e: HostValueError) => void = (e) => console.error(e)
): () => I {
  let ok: { i: I } | undefined;
  let seen: HostValueError | undefined;
  return () => {
    if (!ok) {
      const next = read();
      seen = undefined;
      ok = { i: next };
      return next;
    }
    let next: I;
    try {
      next = read();
      check(ok.i, next);
    } catch (e) {
      if (!(e instanceof HostValueError)) throw e;
      if (!seen || seen.origin !== e.origin || seen.message !== e.message) {
        seen = e;
        report(e);
      }
      return ok.i;
    }
    seen = undefined;
    ok = { i: next };
    return next;
  };
}
