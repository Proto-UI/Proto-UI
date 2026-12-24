/** Damped spring towards a target. Pure: no clock, no host. */
export type Spring = Readonly<{
  /** Seconds of one undamped oscillation. */
  response: number;
  /** Damping ratio; 1 is critical. */
  damping: number;
}>;
/** Position in the caller's unit, velocity in that unit per second. */
export type SpringState = Readonly<{ position: number; velocity: number }>;

/** Exact solution while the target stays the same, so the frame rate does not matter. */
export function advanceSpring(
  state: SpringState,
  target: number,
  spring: Spring,
  seconds: number
): SpringState {
  const { response, damping } = spring;
  if (
    ![state.position, state.velocity, target, response, damping, seconds].every(Number.isFinite) ||
    response <= 0 ||
    damping <= 0 ||
    seconds < 0
  )
    throw new Error('[spring] Invalid input');
  const omega = (2 * Math.PI) / response;
  const decay = damping * omega;
  const x = state.position - target;
  const push = state.velocity + decay * x;
  // The solution is x * c + push * s; dc and ds are the time derivatives.
  let c: number, s: number, dc: number, ds: number;
  if (Math.abs(damping - 1) < 1e-6) {
    // Both general forms divide by almost zero this close to critical damping.
    c = Math.exp(-decay * seconds);
    s = c * seconds;
    dc = -decay * c;
    ds = c - decay * s;
  } else if (damping < 1) {
    const w = omega * Math.sqrt(1 - damping * damping);
    const e = Math.exp(-decay * seconds);
    c = e * Math.cos(w * seconds);
    s = (e * Math.sin(w * seconds)) / w;
    dc = -decay * c - w * w * s;
    ds = c - decay * s;
  } else {
    const w = omega * Math.sqrt(damping * damping - 1);
    // Two decaying exponentials: cosh and sinh would overflow after a late frame.
    const slow = Math.exp((w - decay) * seconds);
    const fast = Math.exp((-w - decay) * seconds);
    c = (slow + fast) / 2;
    s = (slow - fast) / (2 * w);
    dc = -decay * c + w * w * s;
    ds = c - decay * s;
  }
  return Object.freeze({ position: target + x * c + push * s, velocity: x * dc + push * ds });
}

/** `tolerance` holds the largest distance and speed that still count as rest. */
export function isAtRest(state: SpringState, target: number, tolerance: SpringState): boolean {
  return (
    Math.abs(state.position - target) <= tolerance.position &&
    Math.abs(state.velocity) <= tolerance.velocity
  );
}
