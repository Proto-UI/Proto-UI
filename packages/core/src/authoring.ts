type HandleRegistry = { readonly version?: unknown; is?(value: unknown): boolean };

// Same-realm handle identity ABI owned by `./handle`. Reading it here keeps this
// entry free of imports. Before any Core handle exists the registry is absent,
// so no value is a registered handle.
const HANDLE_IDENTITY = Symbol.for('@proto.ui/core/handle-identity/v1');
let registry: HandleRegistry | undefined;

function isCoreHandle(value: object): boolean {
  if (!registry) {
    const found = Object.getOwnPropertyDescriptor(globalThis, HANDLE_IDENTITY)?.value as
      | HandleRegistry
      | undefined;
    if (found === undefined) return false;
    if (found.version !== 1 || typeof found.is !== 'function')
      throw new TypeError('[Core] incompatible same-realm handle identity ABI; expected v1');
    registry = found;
  }
  return registry.is!(value);
}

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
