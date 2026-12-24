import { describe, expect, it } from 'vitest';
import { advanceSpring, isAtRest, type SpringState } from '../src/spring';
import values from './fixtures/spring-values.json';

const start: SpringState = { position: 1.176, velocity: -0.4 };

describe('spring', () => {
  it.each([0.34, 1 - 1e-7, 1, 1.0001, 2.5])(
    'follows its equation and does not depend on the frame rate at damping %s',
    (damping) => {
      const spring = { response: 0.37, damping };
      const whole = advanceSpring(start, 1, spring, 0.12);
      let steps = start;
      for (let i = 0; i < 12; i++) steps = advanceSpring(steps, 1, spring, 0.01);
      expect(steps.position).toBeCloseTo(whole.position, 9);
      expect(steps.velocity).toBeCloseTo(whole.velocity, 8);

      // Small fixed steps of the differential equation itself, as an independent reference.
      const omega = (2 * Math.PI) / spring.response;
      const dt = 1e-6;
      let { position, velocity } = start;
      for (let i = 0; i < 120_000; i++) {
        velocity += (-omega * omega * (position - 1) - 2 * damping * omega * velocity) * dt;
        position += velocity * dt;
      }
      expect(whole.position).toBeCloseTo(position, 4);
      expect(whole.velocity).toBeCloseTo(velocity, 3);
    }
  );

  // Hosts in other languages are tested against the same table.
  it('agrees with the shared table of values', () => {
    for (const { start: from, target, spring, seconds, position, velocity } of values) {
      const state = advanceSpring(from, target, spring, seconds);
      expect(state.position).toBeCloseTo(position, 8);
      expect(state.velocity).toBeCloseTo(velocity, 7);
    }
  });

  it('keeps position and velocity when the target changes', () => {
    const spring = { response: 0.37, damping: 0.34 };
    const now = advanceSpring(start, 1, spring, 0.05);
    const turned = advanceSpring(now, 1.176, spring, 0);
    expect(turned.position).toBeCloseTo(now.position, 12);
    expect(turned.velocity).toBeCloseTo(now.velocity, 12);
  });

  it('rests after a very late frame at any damping and rejects invalid input', () => {
    const tight = { position: 1e-6, velocity: 1e-6 };
    for (const damping of [0.05, 1, 40])
      expect(isAtRest(advanceSpring(start, 1, { response: 0.37, damping }, 3600), 1, tight)).toBe(
        true
      );
    expect(isAtRest(start, 1, { position: 1e-3, velocity: 1 })).toBe(false);
    expect(isAtRest(start, 1.176, { position: 1e-3, velocity: 1e-3 })).toBe(false);
    expect(() => advanceSpring(start, 1, { response: 0, damping: 1 }, 0.1)).toThrow();
    expect(() => advanceSpring(start, Number.NaN, { response: 1, damping: 1 }, 0.1)).toThrow();
  });
});
