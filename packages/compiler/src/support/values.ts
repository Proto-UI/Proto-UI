export class HostValueError extends TypeError {
  readonly code = 'invalid-host-value';
  readonly origin: string;
  constructor(expected: string, origin: string) {
    super(`${origin} requires ${expected}.`);
    this.name = 'HostValueError';
    this.origin = origin;
  }
}

const loneSurrogate = /[\uD800-\uDFFF]/u;
const badToken = /[\t\n\f\r \uD800-\uDFFF]/u;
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
  typeof v === 'string' && !loneSurrogate.test(v) ? v : fail('well-formed Unicode text', o);
export const readEnum = <const K extends string>(v: unknown, opts: readonly K[], o: string): K =>
  typeof v === 'string' && opts.includes(v as K)
    ? (v as K)
    : fail('one of its declared text options', o);
export const readBool = (v: unknown, o: string): boolean =>
  typeof v === 'boolean' ? v : fail('a boolean', o);
export const readNumber = (v: unknown, o: string): number =>
  typeof v === 'number' ? v : fail('a binary64 number', o);
export const readUnit = (v: unknown, o: string): undefined =>
  v === undefined ? undefined : fail('undefined', o);
export const readTextList = (v: unknown, o: string): readonly string[] => {
  if (!Array.isArray(v)) return fail('an ordered list of text', o);
  const out: string[] = [];
  for (let i = 0; i < v.length; i++) out.push(readText(v[i], `${o}[${i}]`));
  return Object.freeze(out);
};
export const readTokens = (v: unknown, o: string): readonly string[] => {
  if (!Array.isArray(v)) return fail('an ordered list of style tokens', o);
  const out: string[] = [];
  for (let i = 0; i < v.length; i++) {
    const t: unknown = v[i];
    if (typeof t !== 'string' || !t || badToken.test(t))
      return fail('a nonempty Unicode token without ASCII whitespace', `${o}[${i}]`);
    out.push(t);
  }
  return Object.freeze(out);
};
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
