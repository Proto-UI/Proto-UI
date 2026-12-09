export type JsonValueRejection = 'illegal-type' | 'circular' | 'non-json';

export function inspectJsonValue(
  value: unknown,
  allowNullProto = false,
  seen = new Set<object>()
): JsonValueRejection | null {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? null : 'non-json';
  if (typeof value !== 'object') return 'illegal-type';

  const isArray = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if (
    isArray
      ? prototype !== Array.prototype
      : prototype !== Object.prototype && (!allowNullProto || prototype !== null)
  ) {
    return 'non-json';
  }
  if (seen.has(value)) return 'circular';
  seen.add(value);
  try {
    const keys = Reflect.ownKeys(value);
    if (isArray && keys.length !== value.length + 1) return 'non-json';
    const count = isArray ? value.length : keys.length;
    for (let i = 0; i < count; i += 1) {
      const key = isArray ? i : keys[i]!;
      if (typeof key === 'symbol') return 'non-json';
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (!desc || !desc.enumerable || !('value' in desc)) return 'non-json';
      const rejected = inspectJsonValue(desc.value, allowNullProto, seen);
      if (rejected) return rejected;
    }
  } finally {
    seen.delete(value);
  }
  return null;
}
