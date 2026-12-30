/**
 * Seconds of the release speed that a thrown part still travels. It is the way of a scroll view
 * with the normal deceleration of iOS, 0.998 per ms: 0.998 / (1 - 0.998) ms.
 */
const COAST_SECONDS = 0.499;

/** Where a released part would come to rest by itself. `velocity` is in the unit of `value` per second. */
export function coast(
  value: number,
  velocity: number | undefined,
  seconds = COAST_SECONDS
): number {
  return typeof velocity === 'number' && velocity > -Infinity && velocity < Infinity
    ? value + velocity * seconds
    : value;
}
