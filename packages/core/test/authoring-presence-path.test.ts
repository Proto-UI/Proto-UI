import { describe, expect, it, vi } from 'vitest';
import { createFallbackPresenceOwner, followPath } from '../src/authoring-presence-runtime';

describe('0.4 view.presence path', () => {
  function setup() {
    const timers: { ms: number; run: () => void; canceled: boolean }[] = [];
    const owner = createFallbackPresenceOwner();
    const path = followPath(owner, (ms, run) => {
      const timer = { ms, run, canceled: false };
      timers.push(timer);
      return { cancel: () => (timer.canceled = true) };
    });
    return { owner, path, timers };
  }

  it('ends a phase when the host presents its last frame, before or after the wait starts', () => {
    const { owner, path, timers } = setup();
    const late = vi.fn();
    path.enter('mounting', 300);
    path.until(late);
    expect(late).not.toHaveBeenCalled();
    owner.settle('finished');
    expect(late).toHaveBeenCalledTimes(1);
    expect(timers).toHaveLength(1);

    const early = vi.fn();
    path.enter('unmounting', 300);
    owner.settle('finished');
    path.until(early);
    expect(early).toHaveBeenCalledTimes(1);
    expect(timers).toHaveLength(1);
  });

  it('does not end a newer phase with the arrival of an older one, and gives up on a silent host', () => {
    const { owner, path, timers } = setup();
    const entered = vi.fn();
    path.enter('mounting', 300);
    const wait = path.until(entered);
    wait.cancel();
    expect(timers[0].canceled).toBe(true);

    const closed = vi.fn();
    path.enter('unmounting', 900);
    path.until(closed);
    expect(closed).not.toHaveBeenCalled();
    expect(timers[1].ms).toBe(1800);
    timers[1].run();
    expect(closed).toHaveBeenCalledTimes(1);
    owner.settle('finished');
    expect(entered).not.toHaveBeenCalled();
  });
});
