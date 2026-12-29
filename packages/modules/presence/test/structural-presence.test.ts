import { describe, expect, it } from 'vitest';
import {
  StructuralPresence,
  type PresenceGeometryHost,
  type PresenceLayoutFrame,
  type PresencePhase,
} from '../src/web/index';

class TestGeometry implements PresenceGeometryHost {
  private frame: PresenceLayoutFrame = Object.freeze({ generation: 1, revision: 0 });
  private currentFrame: PresenceLayoutFrame | undefined = this.frame;
  private readonly listeners = new Set<(frame: PresenceLayoutFrame) => void>();

  current(): PresenceLayoutFrame | undefined {
    return this.currentFrame;
  }

  listen(signal: AbortSignal, listener: (frame: PresenceLayoutFrame) => void): void {
    if (signal.aborted) return;
    this.listeners.add(listener);
    signal.addEventListener('abort', () => this.listeners.delete(listener), { once: true });
  }

  publish(revision: number): void {
    this.frame = Object.freeze({ generation: 1, revision });
    this.currentFrame = this.frame;
    for (const listener of [...this.listeners]) listener(this.frame);
  }

  hold(): void {
    this.currentFrame = undefined;
  }

  release(): void {
    this.currentFrame = this.frame;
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

  it('clears a stale queued target when complete() ends the phase', async () => {
    const geometry = new TestGeometry();
    const controller = new AbortController();
    const presence = new StructuralPresence();
    let input = { present: true, duration: 10, interrupt: 'wait' as const };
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
    input = { present: false, duration: 20, interrupt: 'wait' };
    geometry.publish(2);
    presence.complete();
    await wait(50);
    expect(phases).toEqual(['mounting', 'absent']);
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
    const input = { present: true, duration: 120, interrupt: 'reverse' as const };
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
    expect(phases).toEqual(['present']);
    controller.abort();
  });
});
