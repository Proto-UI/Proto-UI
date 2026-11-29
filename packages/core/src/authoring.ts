/**
 * Plain data is an object whose prototype is `Object.prototype` or `null` and
 * which has no own symbol-keyed property. Everything else is an identity value.
 * String data fields, including `__brand`, never decide identity: Core handles
 * such as `createContextKey` and `createAnatomyFamily` results carry a
 * non-enumerable symbol marker instead (see `./handle`).
 */
function isOpaqueIdentity(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return true;
  return Object.getOwnPropertySymbols(value).length > 0;
}

function isPlainRecord(value: object): value is Record<string, unknown> {
  return !isOpaqueIdentity(value);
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
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return left === right;
  }
  const leftIsArray = Array.isArray(left);
  const rightIsArray = Array.isArray(right);
  if (leftIsArray || rightIsArray) {
    if (!leftIsArray || !rightIsArray) return false;
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (!equals(left[index], right[index])) return false;
    }
    return true;
  }
  if (isPlainRecord(left) && isPlainRecord(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    for (let index = 0; index < leftKeys.length; index += 1) {
      const key = leftKeys[index]!;
      if (!Object.prototype.hasOwnProperty.call(right, key)) return false;
      if (!equals(left[key], right[key])) return false;
    }
    return true;
  }
  return left === right;
}
