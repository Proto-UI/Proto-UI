import { advanceSpring, isAtRest, type Spring, type SpringState } from '@proto.ui/core';

/** Shares of the available extent and of the own box, as the layout binding gives them. */
export type LayoutShares = Readonly<{ fraction: number; displacement: number }>;

/** Half a device pixel of a dense screen in a box of about 1000 px, and 4 px per second. */
const AT_REST: SpringState = { position: 0.00015, velocity: 0.004 };
/** How far back the speed of a hand is taken, in ms. A hand that rests longer has none. */
const MEMORY = 80;
const axes = ['fraction', 'displacement'] as const;

/**
 * Leads the two shares of a layout. A direct value is there at once. A value that settles is reached
 * on its spring, from what is drawn now and with the speed that the direct values had last.
 */
export function createLayoutSettle(
  view: () => (Window & typeof globalThis) | null,
  draw: (shares: LayoutShares) => void
) {
  let target: LayoutShares | null = null;
  let spring: Spring | null = null;
  let state = {} as Record<(typeof axes)[number], SpringState>;
  let trace: { at: number; shares: LayoutShares }[] = [];
  let frame: number | null = null;
  let time = 0;

  const stop = () => {
    if (frame !== null) view()?.cancelAnimationFrame(frame);
    frame = null;
  };
  const shown = (): LayoutShares => ({
    // A thrown sheet may pass its size, but never leaves its edge.
    fraction: Math.max(0, state.fraction.position),
    displacement: Math.max(0, state.displacement.position),
  });
  const rest = (next: LayoutShares) => {
    stop();
    for (const axis of axes) state[axis] = { position: next[axis], velocity: 0 };
  };
  const moves = () => {
    const win = view();
    return (
      typeof win?.requestAnimationFrame === 'function' &&
      win.document.visibilityState !== 'hidden' &&
      win.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true
    );
  };
  function run() {
    frame = view()!.requestAnimationFrame((now) => {
      frame = null;
      if (!target || !spring) return;
      const seconds = Math.max(0, now - time) / 1000;
      time = Math.max(time, now);
      for (const axis of axes)
        state[axis] = advanceSpring(state[axis], target[axis], spring, seconds);
      // Behind its edge there is nothing to see of a swing, and it must not come back from there.
      if (state.displacement.position >= 1) state.displacement = { position: 1, velocity: 0 };
      if (!moves() || axes.every((axis) => isAtRest(state[axis], target![axis], AT_REST)))
        rest(target);
      else run();
      draw(shown());
    });
  }

  return {
    /** The shares to draw now. */
    aim(next: LayoutShares, by: Spring | null): LayoutShares {
      const now = view()?.performance.now() ?? 0;
      const changed = !target || axes.some((axis) => target![axis] !== next[axis]);
      const first = target === null;
      target = next;
      if (!by) {
        rest(next);
        spring = null;
        if (changed || !trace.length) {
          if (trace.at(-1)?.at === now) trace.pop();
          trace.push({ at: now, shares: next });
          if (trace.length > 24) trace.shift();
        }
        return next;
      }
      if (first || !moves()) {
        rest(next);
        trace = [];
      } else if (changed || trace.length) {
        const last = trace.at(-1);
        const from = trace.find((sample) => now - sample.at <= MEMORY);
        if (last && from && last.at > from.at)
          for (const axis of axes)
            state[axis] = {
              position: state[axis].position,
              velocity: ((last.shares[axis] - from.shares[axis]) / (last.at - from.at)) * 1000,
            };
        trace = [];
        if (frame === null) {
          time = now;
          run();
        }
      }
      spring = by;
      return shown();
    },
    /** What is drawn, while it is on its way. */
    running: () => (frame === null ? null : shown()),
    reset() {
      stop();
      target = null;
      trace = [];
    },
  };
}
