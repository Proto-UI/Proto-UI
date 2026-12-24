// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceSpring } from '@proto.ui/core';
import { RootMotion } from '../src/web/root-motion';

const RELEASE = { response: 0.37, damping: 0.34 };
let now = 0;
let frames: Map<number, () => void>;
let reduced = false;
let hidden = false;
/** Delivers the frame that waits, `ms` later. */
const frame = (ms: number) => {
  now += ms;
  const due = [...frames.values()];
  frames.clear();
  for (const callback of due) callback();
};
const mount = () => {
  const root = document.body.appendChild(document.createElement('div'));
  const lifetime = new AbortController();
  const motion = new RootMotion();
  motion.attach(root, lifetime.signal);
  motion.sync(1, RELEASE.response, RELEASE.damping);
  const size = () => Number(root.style.getPropertyValue('scale') || 1);
  return { root, lifetime, motion, size };
};

beforeEach(() => {
  now = 1000;
  reduced = false;
  hidden = false;
  frames = new Map();
  let id = 0;
  vi.spyOn(window.performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (ticket: number) => frames.delete(ticket));
  vi.stubGlobal('matchMedia', () => ({ matches: !reduced }));
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() =>
    hidden ? 'hidden' : 'visible'
  );
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('root motion', () => {
  it('follows the spring by time, whatever the frame rate, and stops at rest', () => {
    const seen = [1, 12].map((steps) => {
      const { motion, size } = mount();
      motion.sync(1.176, RELEASE.response, RELEASE.damping);
      for (let i = 0; i < steps; i++) frame(120 / steps);
      const at = size();
      for (let i = 0; i < 200 && frames.size; i++) frame(16);
      expect(frames.size).toBe(0);
      expect(size()).toBe(1.176);
      return at;
    });
    const exact = advanceSpring({ position: 1, velocity: 0 }, 1.176, RELEASE, 0.12).position;
    expect(seen[0]).toBeCloseTo(exact, 4);
    expect(seen[1]).toBeCloseTo(exact, 4);
  });

  it('keeps size and speed when it is interrupted, also with another spring', () => {
    const { motion, size } = mount();
    motion.sync(1.176, 0.12, 0.62);
    frame(30);
    const held = advanceSpring(
      { position: 1, velocity: 0 },
      1.176,
      { response: 0.12, damping: 0.62 },
      0.03
    );
    expect(size()).toBeCloseTo(held.position, 4);
    expect(held.velocity).toBeGreaterThan(1);
    now += 500; // The release arrives long after the last drawn frame.
    motion.sync(1, RELEASE.response, RELEASE.damping);
    expect(size()).toBeCloseTo(held.position, 4);
    frame(8);
    expect(size()).toBeCloseTo(advanceSpring(held, 1, RELEASE, 0.008).position, 4);
    expect(size()).toBeGreaterThan(held.position);
  });

  it('grows by px of the longer layout side, read when an input changes', () => {
    const { root, motion, size } = mount();
    let width = 80;
    const read = vi.fn(() => width);
    Object.defineProperty(root, 'offsetWidth', { get: read });
    Object.defineProperty(root, 'offsetHeight', { value: 48 });
    const settle = () => {
      for (let i = 0; i < 300 && frames.size; i++) frame(16);
      return size();
    };
    motion.sync(undefined, 0.26, 0.62, 16);
    expect(settle()).toBe(1.2);
    expect(read).toHaveBeenCalledTimes(1);
    width = 160;
    motion.sync(undefined, 0.26, 0.62, 16);
    expect(settle()).toBe(1.2);
    motion.sync(1.5, 0.26, 0.62, 16);
    expect(settle()).toBe(1.65);
    motion.sync(undefined, 0.4, 0.36, 0);
    expect(settle()).toBe(1);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('goes to the target at once without motion, on a hidden page and with an unusable spring', () => {
    for (const block of [
      () => (reduced = true),
      () => (hidden = true),
      () => 'damping 0',
      () => 'response 0',
    ]) {
      [reduced, hidden] = [false, false];
      const { motion, size } = mount();
      const why = block();
      motion.sync(1.176, why === 'response 0' ? 0 : 0.37, why === 'damping 0' ? 0 : 0.34);
      expect(size()).toBe(1.176);
      expect(frames.size).toBe(0);
    }
    const { motion, size } = mount();
    motion.sync(Number.NaN, 0.37, 0.34);
    expect(size()).toBe(1);
  });

  it('gives the property back at size 1, on release and to another writer', () => {
    const { root, motion, lifetime } = mount();
    expect(root.getAttribute('style')).toBeNull();
    motion.sync(1.176, 0.37, 0.34);
    frame(100);
    expect(root.style.getPropertyValue('scale')).not.toBe('');
    lifetime.abort();
    expect(frames.size).toBe(0);
    expect(root.style.getPropertyValue('scale')).toBe('');

    const other = mount();
    other.motion.sync(1.176, 0.37, 0.34);
    frame(100);
    other.root.style.setProperty('scale', '3');
    frame(16);
    expect(other.root.style.getPropertyValue('scale')).toBe('3');
    expect(frames.size).toBe(0);
  });
});
