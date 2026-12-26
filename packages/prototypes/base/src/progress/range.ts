/** Finite range normalization shared by read-only and editable numerical atoms. */
export function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && isFiniteNumber(value) ? value : fallback;
}
export function range(min: unknown, max: unknown, fallbackMax = 100) {
  const lower = finite(min, 0);
  const candidate = finite(max, fallbackMax);
  const upper = candidate > lower ? candidate : lower;
  return { min: lower, max: upper };
}
export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
/** Plain arithmetic, because an authored action has no `Number` or `Math`. */
export function isFiniteNumber(value: number): boolean {
  return value - value === 0;
}
export function percentage(value: number, min: number, max: number): number {
  if (max === min) return 0;
  const span = max - min;
  // Finite endpoints can still overflow their difference. Scale both axes only
  // in that case, preserving the ordinary/subnormal path and finite State values.
  if (!isFiniteNumber(span)) {
    return clamp(((value / 2 - min / 2) / (max / 2 - min / 2)) * 100, 0, 100);
  }
  return clamp(((value - min) / span) * 100, 0, 100);
}
/** Signed nearest integer, with midpoint ties going up as Math.round does. */
function nearest(value: number): number {
  const below = value - (value % 1);
  const fraction = value - below;
  if (fraction >= 0.5) return below + 1;
  if (fraction < -0.5) return below - 1;
  return below;
}
function isWhole(value: number): boolean {
  const distance = value - nearest(value);
  // Relative so a small step is not taken for zero, capped so a large grid
  // cannot absorb a representable fraction into a rounded integer.
  const relative = (value < 0 ? -value : value) * 1e-12;
  const allowed = relative < 1e-6 ? relative : 1e-6;
  return distance <= allowed && distance >= -allowed;
}
/**
 * `min + index * step` without binary noise: the grid is counted in the smallest power of ten that
 * makes `min` and `step` whole, so three steps of 0.1 are 0.3.
 */
function gridScale(min: number, step: number): number {
  if (isWhole(min) && isWhole(step)) return 1;
  if (isWhole(min * 10) && isWhole(step * 10)) return 10;
  if (isWhole(min * 100) && isWhole(step * 100)) return 100;
  if (isWhole(min * 1000) && isWhole(step * 1000)) return 1000;
  if (isWhole(min * 10000) && isWhole(step * 10000)) return 10000;
  if (isWhole(min * 100000) && isWhole(step * 100000)) return 100000;
  if (isWhole(min * 1000000) && isWhole(step * 1000000)) return 1000000;
  if (isWhole(min * 10000000) && isWhole(step * 10000000)) return 10000000;
  if (isWhole(min * 100000000) && isWhole(step * 100000000)) return 100000000;
  if (isWhole(min * 1000000000) && isWhole(step * 1000000000)) return 1000000000;
  if (isWhole(min * 10000000000) && isWhole(step * 10000000000)) return 10000000000;
  if (isWhole(min * 100000000000) && isWhole(step * 100000000000)) return 100000000000;
  return 1000000000000;
}
function gridValue(min: number, step: number, index: number): number {
  const scale = gridScale(min, step);
  const minScaled = min * scale;
  const stepScaled = step * scale;
  const safe =
    isFiniteNumber(minScaled) &&
    isFiniteNumber(stepScaled) &&
    minScaled < 9e15 &&
    minScaled > -9e15 &&
    stepScaled < 9e15 &&
    stepScaled > -9e15;
  if (safe) {
    const count = nearest(minScaled) + index * nearest(stepScaled);
    // An endless fraction such as 1/3, or a grid beyond exact integers, has no such power.
    if (isWhole(minScaled) && isWhole(stepScaled) && count < 9e15 && count > -9e15)
      return count / scale + 0;
  }
  // Adding zero turns negative zero into zero.
  return min + index * step + 0;
}
export function snapToGrid(bounded: number, min: number, step: number): number {
  if (!(step > 0) || !isFiniteNumber(step)) return bounded;
  const index = nearest((bounded - min) / step);
  const snapped = gridValue(min, step, index);
  if (isFiniteNumber(snapped)) return snapped;
  // Finite endpoints can overflow either the offset, step count, or product.
  // Compare grid phases instead: each positive remainder is within one step,
  // so their difference is finite even when the total grid index is not.
  const minRemainder = min % step;
  const valueRemainder = bounded % step;
  const minPhase = minRemainder < 0 ? minRemainder + step : minRemainder;
  const valuePhase = valueRemainder < 0 ? valueRemainder + step : valueRemainder;
  const phaseDifference = valuePhase - minPhase;
  const remainder = phaseDifference < 0 ? phaseDifference + step : phaseDifference;
  if (remainder === 0) return bounded;
  // Like the nearest grid index, midpoint ties go upward.
  return remainder < step / 2 ? bounded - remainder : bounded + (step - remainder);
}
export function quantize(value: number, min: number, max: number, step: number) {
  return clamp(snapToGrid(clamp(value, min, max), min, step), min, max);
}
/** Finite endpoint midpoint without losing the ordinary/subnormal sum path. */
export function midpoint(min: number, max: number) {
  const sum = min + max;
  return isFiniteNumber(sum) ? sum / 2 : min / 2 + max / 2;
}
