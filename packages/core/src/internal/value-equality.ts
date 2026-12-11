/** Shared value comparison; each caller recognizes compatible records in its own realm. */
export function equalValues(
  left: unknown,
  right: unknown,
  canCompareRecords: (left: object, right: object) => boolean
): boolean {
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return left === right;
  }
  const leftIsArray = Array.isArray(left);
  const rightIsArray = Array.isArray(right);
  if (leftIsArray || rightIsArray) {
    if (!leftIsArray || !rightIsArray) return false;
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (!equalValues(left[index], right[index], canCompareRecords)) return false;
    }
    return true;
  }
  if (canCompareRecords(left, right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    for (let index = 0; index < leftKeys.length; index += 1) {
      const key = leftKeys[index]!;
      if (!Object.prototype.hasOwnProperty.call(right, key)) return false;
      if (
        !equalValues(
          (left as Record<string, unknown>)[key],
          (right as Record<string, unknown>)[key],
          canCompareRecords
        )
      )
        return false;
    }
    return true;
  }
  return left === right;
}
