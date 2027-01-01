/**
 * Where a released part would come to rest by itself. `velocity` is in the unit of `value` per
 * second. `seconds` is how much of that speed it still travels. 0.499 is the way of a scroll view
 * with the normal deceleration of iOS, 0.998 per ms: 0.998 / (1 - 0.998) ms.
 */
export function coast(value: number, velocity: number, seconds: number = 0.499): number {
  return velocity > -Infinity && velocity < Infinity ? value + velocity * seconds : value;
}
