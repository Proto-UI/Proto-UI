import { isScalarText, isStyleToken } from '@proto.ui/core/value-equality';
export { admitData } from '@proto.ui/core/data-admission';
export { listAncestors, listChildren, listPreorder } from '@proto.ui/core/list-hierarchy';
export { isEmptyPlain, plainTextLength } from '@proto.ui/core/data-admission';
export { canFormatNumber, formatNumber, parseNumber } from '@proto.ui/core/number-format';
export { listAt, listSum, listWith, listWithoutAt } from '@proto.ui/core/list-position';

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
export const readObject = (
  v: unknown,
  o: string,
  fields?: readonly string[]
): Readonly<Record<string, unknown>> => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return fail('a record', o);
  if (fields && Object.keys(v).some((key) => !fields.includes(key)))
    return fail('only declared record fields', o);
  return v as Readonly<Record<string, unknown>>;
};
export const ownMember = (
  v: Readonly<Record<string, unknown>>,
  name: string,
  o: string
): unknown => (Object.hasOwn(v, name) ? v[name] : fail(`an own field ${JSON.stringify(name)}`, o));
export const readText = (v: unknown, o: string): string =>
  isScalarText(v) ? v : fail('well-formed Unicode text', o);
export const readEnum = <const K extends string>(v: unknown, opts: readonly K[], o: string): K =>
  isScalarText(v) && opts.includes(v as K) ? (v as K) : fail('one of its declared text options', o);
export const readBool = (v: unknown, o: string): boolean =>
  typeof v === 'boolean' ? v : fail('a boolean', o);
export const readNumber = (v: unknown, o: string): number =>
  typeof v === 'number' ? v : fail('a binary64 number', o);

export const prevProp = (prev: unknown, key: string): unknown =>
  prev !== null && typeof prev === 'object' ? (prev as Record<string, unknown>)[key] : undefined;

/** The compiler's private frozen publication record has no observable identity.
 * Keep its existing wrapper only when its complete own-key set and field identities
 * are unchanged. This must not be used to suppress authored actions or effects. */
export function reusePublicationCell<T extends object>(before: T, after: T): T {
  if (before === after) return before;
  const keys = Reflect.ownKeys(after) as (keyof T)[];
  return keys.length === Reflect.ownKeys(before).length &&
    keys.every((key) => Object.hasOwn(before, key) && Object.is(before[key], after[key]))
    ? before
    : after;
}

// Vue 2 assigns normalized props one by one, then replaces propsData. In a
// slotless child, removing an explicit undefined can leave every prop equal.
// Queue the same watcher for that patch and publish only the final record.
export function vue2Inputs<
  V extends {
    readonly $props: Record<string, unknown>;
    readonly $options: { propsData?: object };
    readonly $parent?: {
      $on(event: string, callback: () => void): void;
      $off(event: string, callback: () => void): void;
    };
    $on(event: string, callback: () => void): void;
    $watch<T>(read: () => T, publish: (next: T, prev: T) => void): void;
  },
  K extends keyof V & string,
>(Vue: { observable<T extends object>(value: T): T }, vm: V, ...keys: K[]) {
  const read = () => Object.freeze({ ...vm.$props }) as Readonly<Pick<V, K>>;
  let raw = vm.$options.propsData ?? {};
  const has = (key: K) => Object.hasOwn(raw, key);
  const frame = Vue.observable({ value: read(), patch: 0, has });
  const parent = vm.$parent;
  const queue = () => frame.patch++;
  parent?.$on('hook:beforeUpdate', queue);
  vm.$on('hook:beforeDestroy', () => parent?.$off('hook:beforeUpdate', queue));
  vm.$watch(
    () => (frame.patch, read()),
    (next, prev) => {
      const props = vm.$options.propsData ?? {};
      if (keys.some((k) => !Object.is(prev[k], next[k]) || has(k) !== Object.hasOwn(props, k))) {
        raw = props;
        frame.value = next;
      }
    }
  );
  return frame;
}

export const hasVueProp = (raw: unknown, ...keys: string[]): boolean =>
  raw !== null && typeof raw === 'object' && keys.some((key) => Object.hasOwn(raw, key));

export const readFallbackBool = <F extends boolean | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F
): boolean | F =>
  !present
    ? fallback
    : typeof raw === 'boolean'
      ? raw
      : prev === undefined
        ? fallback
        : (prev as boolean);

export const readFallbackText = <F extends string | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F
): string | F =>
  !present ? fallback : isScalarText(raw) ? raw : prev === undefined ? fallback : (prev as string);

export const readFallbackEnum = <const K extends string, F extends K | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F,
  opts: readonly K[]
): K | F =>
  !present
    ? fallback
    : isScalarText(raw) && opts.includes(raw as K)
      ? (raw as K)
      : prev === undefined
        ? fallback
        : (prev as K);

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const readFallbackFinite = <F extends number | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F
): number | F =>
  !present ? fallback : finite(raw) ? raw : prev === undefined ? fallback : (prev as number);

/** A number, or `null` for none. Anything else keeps the last value, and `undefined` is left out. */
export const readNullableNumber = <F extends number | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F
): number | null | F =>
  !present || raw === undefined
    ? fallback
    : raw === null || finite(raw)
      ? raw
      : prev === undefined
        ? fallback
        : (prev as number | null);

export const readFallbackNumber = <F extends number | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F,
  spec: RuntimeNumberConstraints = {}
): number | F =>
  !present
    ? fallback
    : !numberViolation(raw, spec)
      ? (raw as number)
      : prev === undefined
        ? fallback
        : (prev as number);

function fallbackList<T, F extends readonly T[] | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F,
  valid: (item: unknown) => item is T
): readonly T[] | F {
  if (!present) return fallback;
  const retained = prev !== undefined ? (prev as readonly T[]) : fallback;
  if (!Array.isArray(raw)) return retained;
  const out: T[] = [];
  for (let i = 0, length = raw.length; i < length; i++) {
    const item: unknown = Object.hasOwn(raw, i) ? raw[i] : undefined;
    if (!valid(item)) return retained;
    out.push(item);
  }
  return Object.freeze(out);
}

export const readFallbackFiniteList = <F extends readonly number[] | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F
): readonly number[] | F => fallbackList(present, raw, prev, fallback, finite);

export const readFallbackTextList = <F extends readonly string[] | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F
): readonly string[] | F => fallbackList(present, raw, prev, fallback, isScalarText);

export const readFallbackNumberList = <F extends readonly number[] | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F,
  spec: RuntimeNumberListConstraints = {}
): readonly number[] | F => {
  if (!present) return fallback;
  const out: number[] = [];
  return numberListViolation(raw, spec, out)
    ? prev === undefined
      ? fallback
      : (prev as readonly number[])
    : Object.freeze(out);
};

/** A record that `read` refuses is empty input as well. */
export const readFallbackRecord = <T, F extends T | undefined>(
  present: boolean,
  raw: unknown,
  prev: unknown,
  fallback: F,
  read: (value: unknown) => T
): T | F => {
  if (!present) return fallback;
  try {
    return read(raw);
  } catch (error) {
    if (!(error instanceof HostValueError)) throw error;
    return prev === undefined ? fallback : (prev as T);
  }
};

export type RuntimeNumberConstraints = Readonly<{
  integer?: boolean;
  min?: number;
  max?: number;
  step?: number;
  stepBase?: number;
}>;
export type RuntimeNumberListConstraints = RuntimeNumberConstraints &
  Readonly<{
    sorted?: 'asc' | 'desc';
    unique?: boolean;
    minLength?: number;
    maxLength?: number;
  }>;

function numberViolation(v: unknown, spec: RuntimeNumberConstraints): string | undefined {
  if (!finite(v)) return 'a finite number';
  if (spec.integer && !Number.isInteger(v)) return 'an integer';
  if (spec.min !== undefined && v < spec.min) return `a number >= ${spec.min}`;
  if (spec.max !== undefined && v > spec.max) return `a number <= ${spec.max}`;
  if (spec.step !== undefined) {
    const base = spec.stepBase ?? spec.min ?? 0;
    const nearest = Math.round((v - base) / spec.step);
    const aligned = base + nearest * spec.step;
    const tol = Math.max(
      1e-9 * Math.abs(spec.step),
      1e-12 * Math.max(1, Math.abs(v), Math.abs(base))
    );
    if (Math.abs(v - aligned) > tol) return `a number aligned to step ${spec.step} from ${base}`;
  }
  return undefined;
}

/** Capture exactly the values checked, even for an array with accessors or a custom iterator. */
function numberListViolation(
  v: unknown,
  spec: RuntimeNumberListConstraints,
  out: number[]
): { expected: string; index?: number } | undefined {
  if (!Array.isArray(v)) return { expected: 'an ordered list of numbers' };
  const length = v.length;
  if (spec.minLength !== undefined && length < spec.minLength)
    return { expected: `a list of length >= ${spec.minLength}` };
  if (spec.maxLength !== undefined && length > spec.maxLength)
    return { expected: `a list of length <= ${spec.maxLength}` };
  const seen = spec.unique ? new Set<number>() : undefined;
  let prev: number | undefined;
  for (let i = 0; i < length; i++) {
    const item: unknown = Object.hasOwn(v, i) ? v[i] : undefined;
    const err = numberViolation(item, spec);
    if (err) return { expected: err, index: i };
    const num = item as number;
    if (prev !== undefined) {
      if (spec.sorted === 'asc' && prev > num)
        return { expected: 'numbers sorted ascending', index: i };
      if (spec.sorted === 'desc' && prev < num)
        return { expected: 'numbers sorted descending', index: i };
    }
    if (seen) {
      const normalized = num === 0 ? 0 : num;
      if (seen.has(normalized)) return { expected: 'unique numbers', index: i };
      seen.add(normalized);
    }
    out.push(num);
    prev = num;
  }
  return undefined;
}

export const readNumberList = (v: unknown, o: string): readonly number[] => {
  if (!Array.isArray(v)) return fail('an ordered list of numbers', o);
  const out: number[] = [];
  for (let i = 0, length = v.length; i < length; i++) {
    const item: unknown = Object.hasOwn(v, i) ? v[i] : undefined;
    if (typeof item !== 'number') return fail('a binary64 number', `${o}[${i}]`);
    out.push(item);
  }
  return Object.freeze(out);
};

export const readConstrainedNumber = (
  v: unknown,
  spec: RuntimeNumberConstraints,
  o: string
): number => {
  const err = numberViolation(v, spec);
  if (err) return fail(err, o);
  return v as number;
};

export const readConstrainedNumberList = (
  v: unknown,
  spec: RuntimeNumberListConstraints,
  o: string
): readonly number[] => {
  const out: number[] = [];
  const err = numberListViolation(v, spec, out);
  if (err) return fail(err.expected, err.index !== undefined ? `${o}[${err.index}]` : o);
  return Object.freeze(out);
};

export const checkConstrainedNumber = (
  v: number,
  spec: RuntimeNumberConstraints,
  o: string
): number => {
  const err = numberViolation(v, spec);
  if (err) throw new RangeError(`${o} requires ${err}.`);
  return v;
};

export const checkConstrainedNumberList = (
  v: readonly number[],
  spec: RuntimeNumberListConstraints,
  o: string
): readonly number[] => {
  const out: number[] = [];
  const err = numberListViolation(v, spec, out);
  if (err)
    throw new RangeError(
      `${err.index !== undefined ? `${o}[${err.index}]` : o} requires ${err.expected}.`
    );
  return Object.freeze(out);
};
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
export const readPlain = (
  v: unknown,
  o: string
): string | number | boolean | readonly string[] | readonly number[] | null => {
  if (Array.isArray(v)) return typeof v[0] === 'number' ? readNumberList(v, o) : readTextList(v, o);
  return v === null || typeof v === 'number' || typeof v === 'boolean' || isScalarText(v)
    ? v
    : fail('a text, a number, a boolean, a list of texts or numbers, or null', o);
};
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
): T | undefined =>
  cb === undefined || typeof cb === 'function' ? cb : fail('a callback or undefined', o);
export const omittedInput = /* @__PURE__ */ Object.freeze({ kind: 'omitted' } as const);
export const presentInput = <T>(value: T) => Object.freeze({ kind: 'present' as const, value });
/** The value of the last optional input, or undefined when it was omitted. */
export const acceptedInput = (input: unknown): unknown => prevProp(input, 'value');
export const recoveredInput = <T>(value: T | undefined) =>
  value === undefined ? omittedInput : presentInput(value);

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

export function retainInputs<I>(read: (prev?: I) => I): () => I {
  let accepted: I | undefined;
  return () => (accepted = read(accepted));
}

export function fallbackInputs<I>(
  read: (prev?: I) => I,
  check?: (before: I, after: I) => void,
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
      next = read(ok.i);
      if (check) check(ok.i, next);
    } catch (e) {
      if (!check || !(e instanceof HostValueError)) throw e;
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
