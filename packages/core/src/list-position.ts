/**
 * Items of a list by position. An index that is not a whole number inside the list names no item.
 * The GPUI and Flutter supports hold the same operations.
 */
const holds = (values: readonly unknown[], index: number): boolean =>
  Number.isInteger(index) && index >= 0 && index < values.length;

export const listAt = <T>(values: readonly T[], index: number, fallback: T): T =>
  holds(values, index) ? values[index]! : fallback;

export const listWith = <T>(values: readonly T[], index: number, value: T): T[] =>
  values.map((item, at) => (at === index ? value : item));

export const listWithoutAt = <T>(values: readonly T[], index: number): T[] =>
  values.filter((_, at) => at !== index);

/** The sum of the first `end` items, added from the first on. */
export function listSum(values: readonly number[], end: number): number {
  let sum = 0;
  for (let at = 0; at < values.length && at + 1 <= end; at++) sum += values[at]!;
  return sum;
}
