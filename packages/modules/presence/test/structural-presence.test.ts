import { describe, expect, it, vi } from 'vitest';
import {
  StructuralPresence,
  type PresenceGeometryHost,
  type PresenceLayoutFrame,
  type PresencePhase,
} from '../src/web/index';

class TestGeometry implements PresenceGeometryHost {
  private frame: PresenceLayoutFrame = Object.freeze({ generation: 1, revision: 0 });
  private held = false;
  private readonly listeners = new Set<(frame: PresenceLayoutFrame) => void>();

  current(): PresenceLayoutFrame | undefined {
    return this.held ? undefined : this.frame;
  }

  listen(signal: AbortSignal, listener: (frame: PresenceLayoutFrame) => void): void {
    if (signal.aborted) return;
    this.listeners.add(listener);
    signal.addEventListener('abort', () => this.listeners.delete(listener), { once: true });
  }

  publish(revision: number): void {
    this.frame = Object.freeze({ generation: 1, revision });
    this.notify();
  }

  hold(): void {
    this.held = true;
  }

  release(): void {
    this.held = false;
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener(this.frame);
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('StructuralPresence wait interrupt', () => {
  it('publishes the active phase before draining the queued target during mounting and unmounting', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    let input = { present: true, duration: 20, interrupt: 'wait' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );

    geometry.publish(1);
    expect(phases).toEqual(['mounting']);
    input = { present: false, duration: 20, interrupt: 'wait' };
    geometry.publish(2);
    expect(phases).toEqual(['mounting']);
    await wait(60);
    expect(phases).toEqual(['mounting', 'present', 'unmounting', 'absent']);

    input = { present: true, duration: 20, interrupt: 'wait' };
    geometry.publish(3);
    await wait(60);
    expect(phases.at(-1)).toBe('present');
    input = { present: false, duration: 20, interrupt: 'wait' };
    geometry.publish(4);
    expect(phases.at(-1)).toBe('unmounting');
    input = { present: true, duration: 20, interrupt: 'wait' };
    geometry.publish(5);
    await wait(60);
    expect(phases.slice(-4)).toEqual(['unmounting', 'absent', 'mounting', 'present']);
    controller.abort();
  });

  it('drains the queued target when the completion waits for a matching geometry generation', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    let input = { present: true, duration: 20, interrupt: 'wait' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );
    geometry.publish(1);
    geometry.hold();
    input = { present: false, duration: 20, interrupt: 'wait' };
    geometry.publish(2);
    await wait(50);
    expect(phases).toEqual(['mounting']);
    geometry.release();
    expect(phases).toEqual(['mounting', 'present', 'unmounting']);
    await wait(50);
    expect(phases).toEqual(['mounting', 'present', 'unmounting', 'absent']);
    controller.abort();
  });

  it('completes the active entry before draining a queued leave', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    let input = { present: true, duration: 20, interrupt: 'wait' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );
    geometry.publish(1);
    expect(phases).toEqual(['mounting']);
    input = { present: false, duration: 20, interrupt: 'wait' };
    geometry.publish(2);
    presence.complete();
    expect(phases).toEqual(['mounting', 'present', 'unmounting']);
    await wait(60);
    expect(phases).toEqual(['mounting', 'present', 'unmounting', 'absent']);
    controller.abort();
  });

  it('completes the active exit before draining a queued enter', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    let input = { present: true, duration: 20, interrupt: 'wait' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );
    geometry.publish(1);
    await wait(50);
    expect(phases).toEqual(['mounting', 'present']);
    input = { present: false, duration: 20, interrupt: 'wait' };
    geometry.publish(2);
    expect(phases.at(-1)).toBe('unmounting');
    input = { present: true, duration: 20, interrupt: 'wait' };
    geometry.publish(3);
    presence.complete();
    expect(phases.slice(-3)).toEqual(['unmounting', 'absent', 'mounting']);
    await wait(60);
    expect(phases).toEqual(['mounting', 'present', 'unmounting', 'absent', 'mounting', 'present']);
    controller.abort();
  });
});

describe('StructuralPresence lifecycle refresh', () => {
  it('refreshes only when setPresent changes the lifecycle value and keeps the phase', () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    const refresh = vi.fn();
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'immediate',
      () => ({ present: true, duration: 0 }),
      refresh,
      (sample) => phases.push(sample.phase)
    );
    geometry.publish(1);
    expect(phases).toEqual(['present']);
    refresh.mockClear();

    presence.setPresent(false);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(phases).toEqual(['present']);
    presence.setPresent(false);
    expect(refresh).toHaveBeenCalledTimes(1);
    presence.setPresent(true);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(phases).toEqual(['present']);

    controller.abort();
    refresh.mockClear();
    presence.setPresent(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does not let an older attachment abort clear a newer attachment refresh', () => {
    const geometry = new TestGeometry();
    const first = new AbortController();
    const second = new AbortController();
    const oldRefresh = vi.fn();
    const newRefresh = vi.fn();
    const presence = new StructuralPresence();
    const input = { present: true, duration: 0 };
    presence.attach(geometry, first.signal, 'immediate', () => input, oldRefresh);
    geometry.publish(1);
    oldRefresh.mockClear();

    presence.attach(geometry, second.signal, 'immediate', () => input, newRefresh);
    geometry.publish(2);
    newRefresh.mockClear();
    presence.setPresent(false);
    expect(newRefresh).toHaveBeenCalledTimes(1);
    expect(oldRefresh).not.toHaveBeenCalled();

    first.abort();
    presence.setPresent(true);
    expect(newRefresh).toHaveBeenCalledTimes(2);

    second.abort();
    presence.setPresent(false);
    expect(newRefresh).toHaveBeenCalledTimes(2);
  });
});

describe('StructuralPresence initial transition', () => {
  it('keeps the initial mounting transition when interrupt is immediate', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    const input = { present: true, duration: 20, interrupt: 'immediate' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );
    geometry.publish(1);
    expect(phases).toEqual(['mounting']);
    await wait(60);
    expect(phases).toEqual(['mounting', 'present']);
    controller.abort();
  });
});

describe('StructuralPresence imperative interruption policy', () => {
  it('waits for the active phase before draining an imperative target while mounting and unmounting', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    const input = { present: false, duration: 15, interrupt: 'wait' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );
    geometry.publish(1);
    expect(phases).toEqual(['absent']);
    presence.enter();
    expect(phases).toEqual(['absent', 'mounting']);
    presence.leave();
    expect(phases).toEqual(['absent', 'mounting']);
    await wait(80);
    expect(phases).toEqual(['absent', 'mounting', 'present', 'unmounting', 'absent']);
    controller.abort();

    const geometry2 = new TestGeometry();
    const controller2 = new AbortController();
    const presence2 = new StructuralPresence();
    const input2 = { present: true, duration: 15, interrupt: 'wait' as const };
    const phases2: PresencePhase[] = [];
    presence2.attach(
      geometry2,
      controller2.signal,
      'transition',
      () => input2,
      () => {},
      (sample) => phases2.push(sample.phase)
    );
    geometry2.publish(1);
    expect(phases2).toEqual(['mounting']);
    await wait(40);
    expect(phases2).toEqual(['mounting', 'present']);
    presence2.leave();
    expect(phases2.at(-1)).toBe('unmounting');
    presence2.enter();
    expect(phases2.at(-1)).toBe('unmounting');
    await wait(80);
    expect(phases2).toEqual(['mounting', 'present', 'unmounting', 'absent', 'mounting', 'present']);
    controller2.abort();
  });

  it('publishes the imperative target immediately in both transition directions', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    const input = { present: true, duration: 30, interrupt: 'reverse' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );
    geometry.publish(1);
    expect(phases).toEqual(['mounting']);
    presence.interrupt('immediate');
    presence.leave();
    expect(phases).toEqual(['mounting', 'absent']);
    await wait(50);
    expect(phases).toEqual(['mounting', 'absent']);

    presence.enter();
    expect(phases).toEqual(['mounting', 'absent', 'present']);
    presence.interrupt('reverse');
    presence.leave();
    expect(phases.at(-1)).toBe('unmounting');
    presence.interrupt('immediate');
    presence.enter();
    expect(phases.at(-1)).toBe('present');
    await wait(50);
    expect(phases.at(-1)).toBe('present');
    controller.abort();
  });

  it('replaces the active phase for imperative targets under reverse interrupt', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    const input = { present: true, duration: 15, interrupt: 'reverse' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );
    geometry.publish(1);
    presence.leave();
    presence.enter();
    await wait(50);
    expect(phases).toEqual(['mounting', 'unmounting', 'mounting', 'present']);
    controller.abort();
  });
});

describe('StructuralPresence content retention with imperative targets', () => {
  it('uses the imperative target for keepsContent during and after a transition', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    presence.attach(
      geometry,
      controller.signal,
      'immediate',
      () => ({ present: true, duration: 20, interrupt: 'reverse' }),
      () => {}
    );
    geometry.publish(1);
    expect(presence.keepsContent(true)).toBe(true);
    presence.leave();
    expect(presence.keepsContent(true)).toBe(false);
    controller.abort();

    const geometry2 = new TestGeometry();
    const controller2 = new AbortController();
    const presence2 = new StructuralPresence();
    presence2.attach(
      geometry2,
      controller2.signal,
      'transition',
      () => ({ present: true, duration: 15, interrupt: 'reverse' }),
      () => {}
    );
    geometry2.publish(1);
    expect(presence2.keepsContent(true)).toBe(true);
    presence2.leave();
    expect(presence2.keepsContent(true)).toBe(true);
    await wait(50);
    expect(presence2.keepsContent(true)).toBe(false);
    controller2.abort();
  });

  it('lets explicit lifecycle presence override an open composite overlay', () => {
    const presence = new StructuralPresence();
    expect(presence.keepsContent(false, true)).toBe(true);
    presence.setPresent(false);
    expect(presence.keepsContent(false, true)).toBe(false);
    presence.setPresent(true);
    expect(presence.keepsContent(false, true)).toBe(true);
    expect(presence.keepsContent(false)).toBe(false);
  });

  it('retains content for a manual enter over a false declaration and clears it on declaration changes', () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    let input = { present: false, duration: 20, interrupt: 'reverse' as const };
    presence.attach(
      geometry,
      controller.signal,
      'immediate',
      () => input,
      () => {}
    );
    geometry.publish(1);
    expect(presence.keepsContent(false)).toBe(false);
    presence.enter();
    expect(presence.keepsContent(false)).toBe(true);
    input = { present: true, duration: 20, interrupt: 'reverse' };
    geometry.publish(2);
    expect(presence.keepsContent(true)).toBe(true);
    input = { present: false, duration: 20, interrupt: 'reverse' };
    geometry.publish(3);
    expect(presence.keepsContent(false)).toBe(false);
    controller.abort();
  });
});

describe('StructuralPresence explicit configuration', () => {
  it('prefers configure and interrupt over declaration inputs', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    let input = { present: false, duration: 120, interrupt: 'reverse' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );

    presence.configure({ duration: 1 });
    input = { ...input, present: true };
    geometry.publish(1);
    expect(phases.at(-1)).toBe('mounting');
    await wait(30);
    expect(phases.at(-1)).toBe('present');

    input = { ...input, present: false };
    geometry.publish(2);
    expect(phases.at(-1)).toBe('unmounting');
    await wait(30);
    expect(phases.at(-1)).toBe('absent');

    presence.interrupt('immediate');
    input = { ...input, present: true };
    geometry.publish(3);
    expect(phases.at(-1)).toBe('present');
    controller.abort();
  });

  it('prefers configure interrupt over a declared interrupt mode', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    let input = { present: true, duration: 20, interrupt: 'reverse' as const };
    const phases: PresencePhase[] = [];
    presence.attach(
      geometry,
      controller.signal,
      'transition',
      () => input,
      () => {},
      (sample) => phases.push(sample.phase)
    );
    presence.configure({ interrupt: 'immediate' });
    geometry.publish(1);
    expect(phases).toEqual(['mounting']);
    await wait(60);
    expect(phases).toEqual(['mounting', 'present']);
    input = { ...input, present: false };
    geometry.publish(2);
    expect(phases).toEqual(['mounting', 'present', 'absent']);
    controller.abort();
  });
});
