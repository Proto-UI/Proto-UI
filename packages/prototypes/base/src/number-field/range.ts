import { isFiniteNumber, snapToGrid } from '../progress/range';

export function clampToBounds(value: number, min: number | null, max: number | null): number {
  const raised = min !== null && value < min ? min : value;
  return max !== null && raised > max ? max : raised;
}

/** The nearest value inside the bounds and, if asked for, on the grid of the step. */
export function fitNumberFieldValue(
  value: number,
  min: number | null,
  max: number | null,
  step: number,
  snap: boolean
): number {
  const bounded = clampToBounds(value, min, max);
  if (!snap) return bounded;
  // Without a minimum the grid starts at zero, never at an artificial huge negative bound.
  const snapped = clampToBounds(snapToGrid(bounded, min ?? 0, step), min, max);
  return isFiniteNumber(snapped) ? snapped : bounded;
}
