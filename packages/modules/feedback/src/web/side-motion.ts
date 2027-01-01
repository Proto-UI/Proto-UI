import { advanceSpring, isAtRest, type Spring, type SpringState } from '@proto.ui/core';

const AT_REST: SpringState = { position: 1e-4, velocity: 2e-3 };

/** The painted size of one side, as a factor of its layout size. */
export function createSide() {
  let state: SpringState = { position: 1, velocity: 0 };
  let target = 1;
  /** The size that is kept for that many seconds more, before the spring leads to the new one. */
  let waiting: { size: number; seconds: number } | null = null;
  return {
    aim(next: number, delay: number): void {
      const size = Number.isFinite(next) && next >= 0 ? next : 1;
      if (size === target) return;
      waiting =
        Number.isFinite(delay) && delay > 0
          ? { size: waiting?.size ?? target, seconds: delay }
          : null;
      target = size;
    },
    advance(spring: Spring, seconds: number): void {
      const held = waiting ? Math.min(waiting.seconds, seconds) : 0;
      if (waiting) {
        state = advanceSpring(state, waiting.size, spring, held);
        waiting.seconds -= held;
        if (waiting.seconds <= 0) waiting = null;
      }
      state = advanceSpring(state, target, spring, seconds - held);
    },
    rests: () => !waiting && isAtRest(state, target, AT_REST),
    settle(): void {
      waiting = null;
      state = { position: target, velocity: 0 };
    },
    get target() {
      return target;
    },
    get size() {
      return Math.max(0, state.position);
    },
  };
}
