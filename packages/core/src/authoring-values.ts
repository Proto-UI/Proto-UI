import { isCoreHandle } from './handle.ts';
import { isOpenRecord } from './dynamic-values.ts';
import { equalValues } from './internal/value-equality.ts';

/**
 * Plain data is an object that Core did not allocate as a handle, whose
 * prototype is `Object.prototype` or `null`, and which has no own symbol-keyed
 * property. Everything else is an identity value. String data fields, including
 * `__brand`, never decide identity: `createContextKey` and `createAnatomyFamily`
 * results are registered handles (see `./handle`), while a record that merely
 * carries the same fields stays ordinary data.
 */
function isOpaqueIdentity(value: object): boolean {
  if (isCoreHandle(value)) return true;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return true;
  return Object.getOwnPropertySymbols(value).length > 0;
}
/**
 * Structural equality for Proto composite values (records, lists, Presence, Result)
 * and IEEE language equality for scalars; handles compare by identity.
 *
 * Parity with compiled targets (C-COMPILER-FOUNDATION-0001-EQUALITY):
 * - `+0` and `-0` compare equal; `NaN` compares unequal to every number including itself,
 *   even when the same record or array reference is passed on both sides.
 * - Plain records and lists compare own structure and values recursively.
 * - Non-plain or symbol-keyed handles compare by explicit reference identity; compiled
 *   records only have string-named fields, so every compiled record is plain data here.
 */
export function equals<Value>(left: Value, right: Value): boolean {
  return equalValues(left, right, (a, b) => !isOpaqueIdentity(a) && !isOpaqueIdentity(b));
}

// 只有经过递归校验和复制的数组才能跨发布边界复用。外部冻结的数组仍可能含有可变子项。
const capturedLists = new WeakSet<readonly unknown[]>();

/** Only ordinary Proto values cross an instance boundary. Never freeze caller-owned data. */
export function snapshot(value: unknown): unknown {
  if (value === undefined || typeof value === 'function')
    throw new TypeError('[Authoring] expected data');
  if (value === null) return null;
  if (typeof value === 'string' && /[\uD800-\uDFFF]/u.test(value))
    throw new TypeError('[Authoring] invalid Unicode');
  if (typeof value !== 'object' || isCoreHandle(value) || isOpenRecord(value)) return value;
  if (Array.isArray(value)) {
    if (capturedLists.has(value)) return value;
    const copy = new Array<unknown>(value.length);
    for (let i = 0; i < copy.length; i++) if (i in value) copy[i] = snapshot(value[i]);
    Object.freeze(copy);
    capturedLists.add(copy);
    return copy;
  }
  if (isOpaqueIdentity(value)) throw new TypeError('[Authoring] expected a plain record');
  return Object.freeze(
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, snapshot(item)]))
  );
}

export function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string' && !/[\uD800-\uDFFF]/u.test(item))
  );
}

export function isNumberArray(value: unknown): value is readonly number[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'number');
}

export function defaultMatchesFieldType(
  type: string,
  d: unknown,
  options?: readonly string[]
): boolean {
  switch (type) {
    case 'enum':
      return typeof d === 'string' && !/[\uD800-\uDFFF]/u.test(d) && Boolean(options?.includes(d));
    case 'string':
      return typeof d === 'string' && !/[\uD800-\uDFFF]/u.test(d);
    case 'number':
      return typeof d === 'number' && Number.isFinite(d);
    case 'boolean':
      return typeof d === 'boolean';
    case 'string-list':
      return isStringArray(d);
    default:
      return isNumberArray(d) && d.every((item) => Number.isFinite(item));
  }
}
