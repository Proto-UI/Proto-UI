// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceSpring, type SpringState } from '@proto.ui/core';
import { webFolds } from '@proto.ui/module-base';
import { AUTHORING_MOTION_INPUTS } from '@proto.ui/core/internal';
import { MaterialSurface, type MaterialSample } from '../src/web';
import { setGlassFill, showTouchLight } from '../src/web/touch-light';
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
type MotionInputs = Partial<Record<(typeof AUTHORING_MOTION_INPUTS)[number], number>>;
/** As a compiled part does: every input at its place in the shared list. */
const send = (motion: RootMotion, values: MotionInputs) =>
  motion.sync(
    ...(AUTHORING_MOTION_INPUTS.map((name) => values[name]) as Parameters<RootMotion['sync']>)
  );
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

  it('grows each side by its own px, and keeps the shares on the way back', () => {
    const { motion, root } = mount();
    Object.defineProperty(root, 'offsetWidth', { value: 96 });
    Object.defineProperty(root, 'offsetHeight', { value: 28 });
    motion.sync(undefined, 0, 1, 24, undefined, undefined, 1, 14);
    expect(root.style.getPropertyValue('scale')).toBe('1.25 1.5');
    motion.sync(undefined, 1, 1, 0, undefined, undefined, 1, 0);
    frame(100);
    const [across, down] = root.style.getPropertyValue('scale').split(' ').map(Number);
    expect(across).toBeLessThan(1.25);
    expect((down! - 1) / (across! - 1)).toBeCloseTo(2, 2);
  });

  it('gives the growth of the shorter side back later, without a stop of the longer one', () => {
    const { motion, root } = mount();
    Object.defineProperty(root, 'offsetWidth', { value: 100 });
    Object.defineProperty(root, 'offsetHeight', { value: 50 });
    const to = (grow: number, growAcross: number, response = 0.3) =>
      motion.sync(undefined, response, 1, grow, undefined, undefined, 1, growAcross);
    const size = () => root.style.getPropertyValue('scale').split(' ').map(Number);
    to(-50, 5, 0);
    to(0, 5);
    frame(100);
    const [across, down] = size();
    expect(across).toBeGreaterThan(0.5);
    expect(down).toBeCloseTo(1.1);
    to(0, 0);
    frame(50);
    expect(size()[0]).toBeGreaterThan(across!);
    expect(size()[1]).toBeLessThan(1.1);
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

  it('fades with the spring, also with reduced motion, and settles when it is gone', () => {
    for (const still of [false, true]) {
      reduced = still;
      const { root, motion, size, lifetime } = mount();
      const opacity = () => Number(root.style.getPropertyValue('opacity') || 1);
      const settled = vi.fn();
      const show = (shown: number, scale: number) =>
        motion.sync(scale, 0.373, 0.85, 0, undefined, undefined, shown);
      show(0, 0.01);
      motion.settled(settled);
      frame(16);
      frame(84);
      const exact = advanceSpring(
        { position: 1, velocity: 0 },
        0,
        { response: 0.373, damping: 0.85 },
        0.1
      );
      expect(opacity()).toBeCloseTo(exact.position, 3);
      expect(size() === 0.01).toBe(still);
      expect(settled).not.toHaveBeenCalled();
      for (let i = 0; i < 60 && frames.size; i++) frame(16);
      expect(settled).toHaveBeenCalledOnce();
      expect([opacity(), size(), frames.size]).toEqual([0, 0.01, 0]);
      show(1, 1);
      for (let i = 0; i < 200 && frames.size; i++) frame(16);
      expect(root.getAttribute('style') ?? '').toBe('');
      // Somebody who stopped waiting hears nothing, and at rest the answer comes in two frames.
      motion.settled(settled)();
      const rest = vi.fn();
      motion.settled(rest);
      frame(16);
      frame(16);
      expect(settled).toHaveBeenCalledOnce();
      expect(rest).toHaveBeenCalledOnce();
      // A part that is taken away on the way has not come to rest.
      const gone = vi.fn();
      show(0, 0.01);
      motion.settled(gone);
      lifetime.abort();
      expect(gone).not.toHaveBeenCalled();
    }
  });

  it('leads the place in px and own sizes, and carries on with the speed of a hand', () => {
    const { root, motion } = mount();
    Object.defineProperty(root, 'offsetWidth', { value: 300 });
    Object.defineProperty(root, 'offsetHeight', { value: 60 });
    const spring = { response: 0.4, damping: 1 };
    const move = (place: MotionInputs) => send(motion, { scale: 1, ...spring, ...place });
    const translate = () => root.style.getPropertyValue('translate');
    const at = (index: number) =>
      Number([...translate().matchAll(/([+-]?[\d.]+)px\)/g)][index]?.[1] ?? 0);
    const settle = () => {
      for (let i = 0; i < 300 && frames.size; i++) frame(16);
    };
    move({ offsetY: -12, slideY: 1 });
    frame(100);
    const way = advanceSpring({ position: 0, velocity: 0 }, 1, spring, 0.1).position;
    expect(at(1)).toBeCloseTo(48 * way, 2);
    settle();
    expect(at(1)).toBe(48);
    // A hand moves it 10 px in every 10 ms, and it stays under the hand.
    for (let x = 10; x <= 80; x += 10) {
      now += 10;
      move({ offsetX: x, followX: 1 });
      frame(0);
      expect(at(0)).toBe(x);
    }
    move({ offsetX: 0 });
    frame(20);
    const flung = advanceSpring({ position: 80, velocity: 1000 }, 0, spring, 0.02).position;
    expect(at(0)).toBeCloseTo(flung, 2);
    expect(flung).toBeGreaterThan(80);
    settle();
    expect(translate()).toBe('');
    // A hand that rests before it lets go has no speed.
    for (const x of [30, 60]) {
      now += 10;
      move({ offsetX: x, followX: 1 });
    }
    now += 200;
    move({ offsetX: 0 });
    frame(20);
    expect(at(0)).toBeCloseTo(
      advanceSpring({ position: 60, velocity: 0 }, 0, spring, 0.02).position,
      2
    );
    // With reduced motion only the hand moves it.
    settle();
    reduced = true;
    move({ offsetX: 40, followX: 1 });
    frame(16);
    expect(at(0)).toBe(40);
    move({ offsetX: 0 });
    frame(16);
    expect(translate()).toBe('');
  });

  it('paints only the way to a place in the layout, on a spring of its own', () => {
    const { root, motion } = mount();
    const [size, go, drop] = [
      { response: 0.3, damping: 0.8 },
      { placeResponse: 0.37, placeDamping: 0.9 },
      { placeResponse: 0.41, placeDamping: 0.88 },
    ];
    const lay = (x: number, spring: MotionInputs = go) =>
      send(motion, { scale: 1, ...size, offsetX: x, laidOut: 1, ...spring });
    const left = () =>
      Number(/([+-]?[\d.]+)px\)/.exec(root.style.getPropertyValue('translate'))?.[1] ?? 0);
    const on = (state: SpringState, to: number, spring: MotionInputs, seconds: number) =>
      advanceSpring(
        state,
        to,
        { response: spring.placeResponse!, damping: spring.placeDamping! },
        seconds
      );
    lay(0);
    // The first place is there at once; the way to the next is painted before any frame.
    lay(80);
    expect(left()).toBe(-80);
    // Half a frame before each new place belongs to the one before it.
    let lens: SpringState = { position: 0, velocity: 0 };
    for (let x = 90; x <= 140; x += 10) {
      now += 8;
      lens = on(lens, x - 10, go, 0.008);
      lay(x);
      expect(left()).toBeCloseTo(lens.position - x, 2);
      frame(8);
      lens = on(lens, x, go, 0.008);
    }
    // The other spring takes the place and the speed over.
    lay(100, drop);
    frame(50);
    expect(left()).toBeCloseTo(on(lens, 100, drop, 0.05).position - 100, 2);
    // A spring that cannot move, and reduced motion, leave it where layout has it.
    lay(20, { placeResponse: 0, placeDamping: 0.9 });
    expect(root.style.getPropertyValue('translate')).toBe('');
    reduced = true;
    lay(60);
    expect(root.style.getPropertyValue('translate')).toBe('');
  });

  it('stretches with the speed of the spring that leads its place, and comes back', () => {
    const { root, motion } = mount();
    Object.defineProperty(root, 'offsetWidth', { value: 94 });
    Object.defineProperty(root, 'offsetHeight', { value: 54 });
    const go = (x: number, stretch: number) =>
      send(motion, {
        scale: 1,
        response: 0.3,
        damping: 0.8,
        offsetX: x,
        laidOut: 1,
        placeResponse: 0.37,
        placeDamping: 0.9,
        stretch,
      });
    const shape = () => {
      const [across = '1', down = across] = root.style.getPropertyValue('scale').split(' ');
      return Number(across || 1) / Number(down || 1);
    };
    const run = (to: number, stretch: number) => {
      go(to, stretch);
      const seen: number[] = [];
      for (let i = 0; i < 300 && frames.size; i++) {
        frame(16);
        seen.push(shape());
      }
      expect(frames.size).toBe(0);
      expect(shape()).toBe(1);
      return seen;
    };
    go(0, 1);
    expect(Math.max(...run(170, 1))).toBeGreaterThan(1.1);
    expect(Math.min(...run(0, 1))).toBeLessThan(0.9);
    expect(run(170, 0).every((value) => value === 1)).toBe(true);
  });

  it.each([
    ['below', '0px', 0],
    ['above', '200px', 1],
    ['beside', '100px', null],
  ] as const)('hides a share of the height %s its anchor, away from it', (_, origin, margin) => {
    const { root, motion } = mount();
    root.style.boxSizing = 'border-box';
    Object.defineProperty(root, 'clientHeight', { value: 200 });
    Object.defineProperty(root, 'offsetHeight', { value: 200 });
    root.style.transformOrigin = `50px ${origin}`;
    const before = root.getAttribute('style');
    const fold = (value: number) =>
      send(motion, { scale: 1, response: 0.3, damping: 1, fold: value });
    fold(0.5);
    frame(16);
    frame(84);
    const hidden =
      100 *
      (1 -
        advanceSpring({ position: 1, velocity: 0 }, 0, { response: 0.3, damping: 1 }, 0.1)
          .position);
    if (margin === null) expect(root.style.height).toBe('');
    else {
      expect(parseFloat(root.style.height)).toBeCloseTo(200 - hidden, 1);
      expect(webFolds.get(root)).toBeCloseTo(hidden, 1);
      expect(parseFloat(root.style.marginTop || '0')).toBeCloseTo(margin * hidden, 1);
    }
    fold(0);
    for (let i = 0; i < 200 && frames.size; i++) frame(16);
    expect(root.getAttribute('style')).toBe(before);
    expect(webFolds.has(root)).toBe(false);
  });

  it('lets the size wait while place and blur are on their way', () => {
    const { root, motion } = mount();
    const spring = { response: 0.6, damping: 0.68 };
    root.style.filter = 'saturate(1.2)';
    const move = (scale: number, offsetY: number, blur: number, sizeDelay: number) =>
      send(motion, { scale, ...spring, offsetY, blur, sizeDelay });
    const css = (name: string) => root.style.getPropertyValue(name);
    const blur = () => Number(/^blur\(([\d.]+)px\)$/.exec(css('filter'))?.[1] ?? 0);
    const share = (seconds: number) =>
      advanceSpring({ position: 1, velocity: 0 }, 0, spring, seconds).position;
    move(0.5, -100, 8, 0);
    for (let i = 0; i < 300 && frames.size; i++) frame(16);
    expect([css('scale'), blur()]).toEqual(['0.5', 8]);
    move(1, 0, 0, 0.09);
    frame(80);
    expect(css('scale')).toBe('0.5');
    expect(blur()).toBeCloseTo(8 * share(0.08), 3);
    // The frame in which the wait ends has the part of the way that belongs to its time.
    frame(50);
    expect(Number(css('scale'))).toBeCloseTo(1 - 0.5 * share(0.04), 4);
    expect(blur()).toBeCloseTo(8 * share(0.13), 3);
    // The same target again, as another state of the part asks for it, does not start the wait anew.
    move(1, 0, 0, 0.09);
    frame(50);
    expect(Number(css('scale'))).toBeCloseTo(1 - 0.5 * share(0.09), 4);
    // Past its place there is no blur, and the filter of the author is there again before the rest.
    frame(200);
    expect(css('translate')).not.toBe('');
    expect(css('filter')).toBe('saturate(1.2)');
    for (let i = 0; i < 300 && frames.size; i++) frame(16);
    reduced = true;
    move(0.5, 0, 8, 0.09);
    frame(16);
    expect(css('scale')).toBe('0.5');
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

describe('the answer to a pointer', () => {
  const touch = (light = 1) => {
    const made = mount();
    Object.defineProperties(made.root, {
      offsetWidth: { value: 80 },
      offsetHeight: { value: 50 },
      getBoundingClientRect: { value: () => ({ x: 0, y: 0, width: 80, height: 50 }) },
    });
    const send = (to: EventTarget, type: string, x: number, more = {}) =>
      to.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          isPrimary: true,
          pointerId: 1,
          clientX: x,
          clientY: 25,
          ...more,
        })
      );
    const hold = (on: boolean) =>
      made.motion.sync(1, RELEASE.response, RELEASE.damping, 0, on ? 1 : 0, on ? light : 0);
    hold(false);
    const drawn = () => made.root.style.getPropertyValue('translate');
    return { ...made, send, hold, drawn };
  };
  const run = (ms: number) => {
    for (let past = 0; past < ms; past += 16) frame(16);
  };

  it('仅在开启悬停光时跟踪主指针，按下接管光强，退出和卸载清除坐标', () => {
    const { root, send, motion, lifetime, size } = touch();
    const paint = () => root.style.getPropertyValue('--proto-ui-touch-light');
    const sync = (light: number, hover = 0.4) =>
      motion.sync(1, 0.26, 0.62, 0, 0, light, 1, undefined, undefined, hover);
    send(root, 'pointermove', 10);
    frame(200);
    expect(paint()).toBe('');
    sync(0);
    send(root, 'pointermove', 10, { pointerType: 'touch' });
    send(root, 'pointermove', 15, { isPrimary: false });
    frame(200);
    expect(paint()).toBe('');
    send(root, 'pointerenter', 12);
    frame(200);
    expect(paint()).toContain('at 12.00px 25.00px');
    expect(size()).toBe(1);
    expect(root.style.color).toBe('');
    send(root, 'pointerleave', 90, { isPrimary: false, pointerId: 2 });
    frame(200);
    expect(paint()).toContain('at 12.00px 25.00px');
    send(root, 'pointermove', 65, { clientY: 12 });
    frame(200);
    expect(paint()).toContain('at 65.00px 12.00px');
    const peak = () => Number(paint().match(/\/ ([\d.]+)\)/)?.[1]);
    const before = peak();
    send(root, 'pointerdown', 65);
    sync(0.7);
    frame(200);
    expect(peak()).toBeGreaterThan(before);
    send(root, 'pointerup', 65);
    sync(0);
    frame(200);
    expect(peak()).toBeCloseTo(before);
    send(root, 'pointerleave', 85);
    frame(200);
    expect(paint()).toBe('');
    send(root, 'pointermove', 10);
    frame(200);
    sync(0, 0);
    frame(200);
    expect(paint()).toBe('');
    sync(0);
    send(root, 'pointermove', 10);
    frame(200);
    expect(paint()).toContain('at 10.00px 25.00px');
    window.dispatchEvent(new Event('blur'));
    frame(200);
    expect(paint()).toBe('');
    send(root, 'pointermove', 25);
    frame(200);
    lifetime.abort();
    expect(paint()).toBe('');
    expect(frames.size).toBe(0);
  });

  function stretching(vertical = false) {
    const { root, motion, lifetime } = mount();
    const [width, height] = vertical ? [24, 37] : [37, 24];
    Object.defineProperties(root, {
      offsetWidth: { value: width },
      offsetHeight: { value: height },
      getBoundingClientRect: { value: () => ({ x: 0, y: 0, width, height }) },
    });
    const send = (type: string, along: number, across = 0, pointerId = 1) =>
      (type === 'pointerdown' ? root : window).dispatchEvent(
        new PointerEvent(type, {
          isPrimary: true,
          button: 0,
          pointerId,
          clientX: vertical ? across : along,
          clientY: vertical ? along : across,
        })
      );
    const hold = (on: boolean) =>
      motion.sync(on ? 1.55 : 1, 0.25, 0.58, 0, undefined, undefined, 1, undefined, on ? 1 : 0);
    hold(false);
    send('pointerdown', 0);
    hold(true);
    run(900);
    const scale = () => {
      const [x = 1, y = x] = root.style.getPropertyValue('scale').split(' ').map(Number);
      expect(root.style.getPropertyValue('translate')).toBe('');
      expect(x * y).toBeCloseTo(1.55 ** 2, 4);
      return vertical ? y : x;
    };
    return { root, send, scale, hold, lifetime };
  }

  it('stretches with axial speed, rebounds on a held stop and sleeps at the exact held size', () => {
    for (const vertical of [false, true]) {
      for (const sign of [-1, 1]) {
        const { send, scale, lifetime } = stretching(vertical);
        send('pointermove', 120, 0, 2);
        send('pointermove', 0, 90);
        frame(16);
        expect(scale()).toBe(1.55);
        const drag = (step: number, from: number) => {
          for (let i = 1; i <= 10; i++) {
            send('pointermove', sign * (from + step * i));
            frame(16);
          }
          return scale();
        };
        const direction = vertical ? -sign : sign;
        const slow = drag(3, 0);
        run(1500);
        const fast = drag(15, 30);
        expect(direction * (fast - slow)).toBeGreaterThan(0.08);
        const stop = Array.from({ length: 45 }, () => {
          frame(16);
          return direction * (scale() - 1.55);
        });
        expect(stop[2]!).toBeGreaterThan(direction * (fast - 1.55));
        expect(stop[17]!).toBeLessThan(-0.12);
        expect(stop[38]!).toBeGreaterThan(0.01);
        run(800);
        expect(scale()).toBe(1.55);
        expect(frames.size).toBe(0);
        expect(direction * (drag(-15, 180) - 1.55)).toBeLessThan(-0.1);
        lifetime.abort();
        expect(frames.size).toBe(0);
      }
    }
  });

  it('clears stretch while reduced or hidden, and ignores a cancelled pointer', () => {
    for (const reduce of [false, true]) {
      const { send, scale, root, hold, lifetime } = stretching();
      send('pointermove', 30);
      frame(32);
      expect(scale()).toBeGreaterThan(1.55);
      reduced = reduce;
      hidden = !reduce;
      frame(16);
      send('pointermove', 70);
      frame(16);
      expect(scale()).toBe(1.55);
      expect(frames.size).toBe(0);
      reduced = hidden = false;
      send('pointercancel', 70);
      hold(false);
      run(900);
      send('pointermove', 200);
      expect(frames.size).toBe(0);
      expect(root.style.getPropertyValue('scale')).toBe('');
      lifetime.abort();
    }
  });

  const materialTouch = (
    onSourceRead?: (target: HTMLElement) => void,
    dispose?: (source: string) => void
  ) => {
    reduced = true; // The fixture reports a light scheme and suppresses the spring.
    const { root, send, hold, lifetime } = touch();
    const style = document.body.appendChild(document.createElement('style'));
    style.textContent = `
      .bg-background { background-color: rgb(255, 255, 255); border-radius: 8px }
      .text-foreground { color: rgb(0, 0, 0) }
      .external { color: rgb(255, 0, 0) }`;
    root.className = 'bg-background text-foreground';
    // happy-dom rejects nested color-mix. Use the first frame's translucent black
    // for the light, leaving the cascade and declaration priorities intact.
    const set = root.style.setProperty.bind(root.style);
    vi.spyOn(root.style, 'setProperty').mockImplementation((name, value, priority) => {
      if (name === 'color' && value?.startsWith('color-mix(')) value = 'rgba(0, 0, 0, 0.75)';
      set(name, value, priority);
    });
    const surface = new MaterialSurface();
    const samples: MaterialSample[] = [];
    const foregrounds: (readonly number[])[] = [];
    let invalidate!: () => void;
    const bounds = new DOMRect(0, 0, 80, 50);
    surface.attach(
      {
        current: () => ({ root, generation: 1, revision: 1, bounds, measurable: true }),
        listen: () => {},
      },
      root,
      lifetime.signal,
      {
        version: 2,
        source: { kind: 'in-app-backdrop' },
        shape: { kind: 'rounded-rect', geometry: 'style' },
        fallback: { fill: 'style', foreground: 'style' },
      },
      () => [{ intent: 'liquid-glass' }],
      (sample) => samples.push(sample),
      {
        get: (key) => {
          if (key === 'preference.forcedColors') return 'none';
          if (key === 'preference.reducedMotion') return 'reduce';
          return 'no-preference';
        },
        subscribe: () => () => dispose?.('preferences'),
      },
      {
        subscribe: () => () => dispose?.('provider'),
        facts: {
          backend: 'self-optical',
          profile: 'glass',
          ready: true,
          sourceKind: 'in-app-backdrop',
          staticSupported: true,
          pressDeformationSupported: false,
          variants: ['regular'],
          tones: [],
          maxSurfacePixels: 1_048_576,
        },
        palette: {
          current: () => ({
            revision: 1,
            scheme: 'light',
            colors: { background: '#fff', foreground: '#000' },
          }),
          subscribe: (notify) => {
            invalidate = notify;
            return () => dispose?.('palette');
          },
        },
        sourceFacts: (_, target) => {
          onSourceRead?.(target);
          return {
            kind: 'in-app-backdrop',
            current: true,
            sameScope: true,
            excludesOwnOutput: true,
          };
        },
        commit: ({ fallback }) => {
          foregrounds.push(fallback.foreground);
          root.style.setProperty('background-image', 'url("/material.png")');
        },
        release: () => {
          root.style.removeProperty('background-image');
          root.style.removeProperty('background-color');
        },
      }
    );
    surface.commitStyle(root.className);
    return { root, style, surface, send, hold, lifetime, invalidate, samples, foregrounds };
  };

  const settle = async () => {
    await Promise.resolve();
    // Vitest installs the happy-dom controller on this suite's window.
    const browser = window as typeof window & { happyDOM: { waitUntilComplete(): Promise<void> } };
    await browser.happyDOM.waitUntilComplete();
  };

  it('preserves host paint and declaration priority when a material provider clears its styles', () => {
    const { root, lifetime, invalidate } = materialTouch();
    invalidate();
    const image = root.style.backgroundImage;
    expect(image).toContain('/material.png');
    root.style.setProperty('background-image', image, 'important');
    root.style.setProperty('background-color', 'rgb(45, 67, 89)', 'important');
    lifetime.abort();
    expect(root.style.backgroundImage).toBe(image);
    expect(root.style.backgroundColor).toBe('rgb(45, 67, 89)');
    expect(root.style.getPropertyPriority('background-image')).toBe('important');
    expect(root.style.getPropertyPriority('background-color')).toBe('important');
  });

  it('replaces every subscription and releases paint before reporting a disposer failure', () => {
    const released: string[] = [];
    const { surface, root, lifetime, invalidate } = materialTouch(undefined, (source) => {
      released.push(source);
      throw new Error(source);
    });
    invalidate();
    expect(root.style.backgroundImage).toContain('/material.png');
    expect(() =>
      surface.update({
        get: () => 'unknown',
        subscribe: () => () => released.push('replacement'),
      })
    ).toThrow('preferences');
    expect(released).toEqual(['preferences', 'provider', 'palette']);
    expect(root.style.backgroundImage).toBe('');
    expect(root.style.backgroundColor).toBe('');
    lifetime.abort();
    expect(released).toEqual(['preferences', 'provider', 'palette', 'replacement']);
  });

  it('follows a connected move into nested shadows and releases paint on removal', async () => {
    const { root, style, lifetime, invalidate } = materialTouch();
    invalidate();
    const host = document.body.appendChild(document.createElement('div'));
    const outer = host.attachShadow({ mode: 'open' });
    const inner = outer.appendChild(document.createElement('div'));
    inner.attachShadow({ mode: 'open' }).append(style, root);
    await settle();
    expect(root.style.backgroundImage).toContain('/material.png');
    inner.remove();
    await settle();
    expect(root.style.backgroundImage).toBe('');
    outer.append(inner);
    await settle();
    expect(root.style.backgroundImage).toContain('/material.png');
    lifetime.abort();
    inner.remove();
    outer.append(inner);
    await settle();
    expect(root.style.backgroundImage).toBe('');
  });

  it('adopts a sheet from the new document when a shadow host moves', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const shadow = host.attachShadow({ mode: 'open' });
    const root = shadow.appendChild(document.createElement('div'));
    showTouchLight(root, 'red');
    const original = shadow.adoptedStyleSheets[0];
    expect(original).toBeDefined();
    const iframe = document.createElement('iframe');
    iframe.srcdoc = '<body></body>';
    const other = document.body.appendChild(iframe).contentDocument!;
    other.body.appendChild(other.adoptNode(host));
    // happy-dom updates only the node passed to adoptNode, leaving shadow descendants behind.
    shadow.appendChild(other.adoptNode(root));
    expect(root.ownerDocument).toBe(other);
    shadow.adoptedStyleSheets = [];
    showTouchLight(root, 'blue');
    expect(shadow.adoptedStyleSheets).toHaveLength(1);
    expect(shadow.adoptedStyleSheets[0]).not.toBe(original);
    expect(root.style.getPropertyValue('--proto-ui-touch-light')).toBe('blue');
  });

  it('keeps host paint reclaimed while sourceFacts reads a suspended surface', () => {
    let reclaim = false;
    const observed: string[] = [];
    const { root, lifetime, invalidate, samples, foregrounds } = materialTouch((target) => {
      if (!reclaim) return;
      observed.push(target.style.backgroundImage);
      target.style.setProperty('background-image', 'url("/host.png")', 'important');
    });
    invalidate();
    expect(root.style.backgroundImage).toContain('/material.png');
    reclaim = true;
    invalidate();
    expect(observed).toEqual(['', expect.stringContaining('/host.png')]);
    expect(foregrounds).toHaveLength(1);
    expect(samples.at(-1)?.diagnostics).toContain('unresolved-owned-opaque-fallback');
    lifetime.abort();
    expect(root.style.backgroundImage).toContain('/host.png');
    expect(root.style.getPropertyPriority('background-image')).toBe('important');
  });

  it('rechecks the foreground beneath a touch light and preserves host paint on release', async () => {
    const { root, send, hold, lifetime, invalidate, samples, foregrounds } = materialTouch();
    send(root, 'pointerdown', 40);
    hold(true);
    frame(0);
    const mix = root.style.color;
    expect(mix).toContain('0.75');
    invalidate();
    expect(samples.at(-1)?.decision).toBe('eligible');
    expect(foregrounds).toEqual([[0, 0, 0, 1]]);
    expect(root.style.color).toBe(mix);
    // Change the cascade before the light's mutation observer can refresh its cached label.
    root.classList.add('external');
    invalidate();
    expect(samples.at(-1)?.diagnostics).toContain('unresolved-owned-opaque-fallback');
    expect(root.style.color).toBe(mix);
    root.classList.remove('external');
    send(window, 'pointerup', 40);
    hold(false);
    frame(16);
    await settle();
    expect(samples.at(-1)?.decision).toBe('eligible');
    const committed = foregrounds.length;
    await settle();
    expect(foregrounds).toHaveLength(committed);
    root.style.setProperty('background-image', 'url("/host.png")', 'important');
    await settle();
    expect(samples.at(-1)?.diagnostics).toContain('unresolved-owned-opaque-fallback');
    expect(root.style.backgroundImage).toContain('/host.png');
    expect(root.style.getPropertyPriority('background-image')).toBe('important');
    root.style.removeProperty('background-image');
    await settle();
    expect(samples.at(-1)?.decision).toBe('eligible');
    root.remove();
    await settle();
    expect(root.style.backgroundImage).toBe('');
    document.body.appendChild(root);
    await settle();
    expect(samples.at(-1)?.decision).toBe('eligible');
    root.style.setProperty('color', mix, 'important');
    await settle();
    expect(samples.at(-1)?.diagnostics).toContain('unresolved-owned-opaque-fallback');
    lifetime.abort();
    expect(root.style.color).toBe(mix);
    expect(root.style.getPropertyPriority('color')).toBe('important');
  });

  it('re-reads inherited ink and the optical fill during a hold and its fade, then stops watching', async () => {
    const { root, send, hold, lifetime } = touch();
    const style = document.body.appendChild(document.createElement('style'));
    style.textContent = `div {color: black} [data-theme=dark] div {color: white} div.selected {color: red}`;
    // happy-dom cannot parse nested color-mix. Inspect the value sent to CSS instead.
    const write = vi.spyOn(root.style, 'setProperty');
    const ink = () => write.mock.calls.filter(([key]) => key === 'color').at(-1)?.[1];
    const light = () => root.style.getPropertyValue('--proto-ui-touch-light');
    send(root, 'pointerdown', 40);
    hold(true);
    run(800);
    expect(ink()).toContain('black');
    expect(frames.size).toBe(0);
    document.body.dataset.theme = 'dark';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ink()).toContain('white, white');
    delete document.body.dataset.theme;
    send(window, 'pointerup', 40);
    hold(false);
    frame(32);
    root.className = 'selected';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ink()).toContain('red');
    root.style.color = 'blue';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ink()).toContain('blue, white');
    const before = light();
    setGlassFill(root, { color: 'rgb(0, 136, 255)', tinted: true });
    expect(light()).toContain('linear-gradient');
    setGlassFill(root, null);
    expect(light()).toBe(before);
    run(1000);
    expect(light()).toBe('');
    expect(root.style.color).toBe('blue');
    write.mockClear();
    root.className = '';
    setGlassFill(root, { color: 'rgb(0, 136, 255)', tinted: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(write).not.toHaveBeenCalled();
    lifetime.abort();
  });

  it('uses the style at first paint even if a click finishes before that frame', async () => {
    const { root, send, hold, lifetime } = touch();
    const write = vi.spyOn(root.style, 'setProperty');
    root.style.color = 'black';
    send(root, 'pointerdown', 40);
    hold(true);
    send(window, 'pointerup', 40);
    hold(false);
    root.style.color = 'white';
    frame(16);
    expect(write).toHaveBeenCalledWith('color', expect.stringContaining('white, white'));
    lifetime.abort();
    expect(root.style.color).toBe('white');
    write.mockClear();
    root.dataset.puiStyle = 'changed';
    setGlassFill(root, { color: 'rgb(0, 136, 255)', tinted: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(write).not.toHaveBeenCalled();
  });

  it('needs both the pointer and the pressed state, and gives everything back', () => {
    const { root, send, hold, drawn } = touch();
    const own = root.getAttribute('style');
    hold(true);
    run(200);
    expect(drawn()).toBe('');
    hold(false);
    send(root, 'pointerdown', 40, { button: 2 });
    hold(true);
    send(window, 'pointermove', 240);
    run(200);
    expect(drawn()).toBe('');
    send(root, 'pointerdown', 40);
    send(window, 'pointermove', 240, { pointerId: 2 });
    run(200);
    expect(drawn()).toBe('');
    root.dispatchEvent(new FocusEvent('blur'));
    send(window, 'pointermove', 240);
    run(800);
    expect(drawn()).not.toBe('');
    const [across, down] = root.style.getPropertyValue('scale').split(' ').map(Number);
    expect(across).toBeGreaterThan(1);
    expect(across! * down!).toBeCloseTo(1, 4);
    send(window, 'pointercancel', 240);
    run(3000);
    expect(frames.size).toBe(0);
    expect(root.getAttribute('style') ?? '').toBe(own ?? '');

    // Window blur ends an active contact and runs deferred release, while element blur does not.
    send(root, 'pointerdown', 40);
    hold(true);
    send(window, 'pointermove', 240);
    run(800);
    expect(drawn()).not.toBe('');
    window.dispatchEvent(new Event('blur'));
    hold(false);
    run(3000);
    expect(frames.size).toBe(0);
    expect(root.getAttribute('style') ?? '').toBe(own ?? '');
  });

  it.each(['pointerup', 'pointercancel', 'blur', 'abort'])(
    'keeps pulling across a synchronous leave until %s',
    (end) => {
      const { root, send, hold, drawn, lifetime } = touch();
      root.addEventListener('pointerleave', () => hold(false));
      const stretch = () => parseFloat(root.style.getPropertyValue('scale'));
      send(root, 'pointerdown', 40);
      hold(true);
      send(window, 'pointermove', 120);
      send(root, 'pointerleave', 120, { bubbles: false });
      run(800);
      const first = drawn();
      const across = stretch();
      expect(first).not.toBe('');
      expect(across).toBeGreaterThan(1);
      expect(root.hasAttribute('data-touch-light')).toBe(true);
      send(window, 'pointermove', 240);
      run(800);
      expect(drawn()).not.toBe(first);
      expect(stretch()).toBeGreaterThan(across);
      expect(RootMotion.isPulled(root)).toBe(true);

      if (end === 'abort') lifetime.abort();
      else if (end === 'blur') window.dispatchEvent(new Event('blur'));
      else send(window, end, 240);
      expect(RootMotion.isPulled(root)).toBe(end !== 'abort');
      run(3000);
      expect(RootMotion.isPulled(root)).toBe(false);
      expect(drawn()).toBe('');
      expect(root.style.getPropertyValue('scale')).toBe('');
      expect(root.hasAttribute('data-touch-light')).toBe(false);
      send(window, 'pointermove', 300);
      expect(frames.size).toBe(0);
      lifetime.abort();
    }
  );

  it('sees a non-composed leave before root capture and forgets the hold on reattachment', () => {
    const { root, motion, send, hold, drawn, lifetime } = touch();
    const host = document.body.appendChild(document.createElement('div'));
    host.attachShadow({ mode: 'open' }).append(root);
    root.addEventListener('pointerleave', () => hold(false), { capture: true, once: true });
    send(root, 'pointerdown', 40);
    hold(true);
    send(root, 'pointerleave', 120, { bubbles: false, composed: false });
    run(800);
    expect(drawn()).not.toBe('');
    lifetime.abort();
    expect(drawn()).toBe('');

    const next = new AbortController();
    motion.attach(root, next.signal);
    send(root, 'pointerdown', 40);
    send(window, 'pointermove', 120);
    run(800);
    expect(drawn()).toBe('');
    expect(root.hasAttribute('data-touch-light')).toBe(false);
    next.abort();
  });

  it('releases inside without hover, even after leaving a child or re-entering the root', () => {
    const { root, send, hold, drawn, lifetime } = touch();
    const child = root.appendChild(document.createElement('span'));
    vi.spyOn(root, 'matches').mockReturnValue(false);
    send(root, 'pointerdown', 40, { pointerType: 'touch' });
    hold(true);
    send(window, 'pointermove', 60);
    run(800);
    expect(drawn()).not.toBe('');
    send(child, 'pointerleave', 60, { bubbles: false });
    hold(false);
    run(3000);
    expect(drawn()).toBe('');

    hold(true);
    send(root, 'pointerleave', 120, { bubbles: false });
    hold(false);
    send(root, 'pointerenter', 60, { bubbles: false });
    hold(false);
    send(window, 'pointermove', 70);
    run(3000);
    expect(drawn()).toBe('');
    send(window, 'pointerup', 70);
    lifetime.abort();
  });

  it('does not pull under reduced motion', () => {
    reduced = true;
    const { root, send, hold, drawn } = touch(0);
    send(root, 'pointerdown', 40);
    hold(true);
    send(window, 'pointermove', 240);
    run(500);
    expect(drawn()).toBe('');
  });

  it('brings a long shape that a finger can pull back with the calmer spring', () => {
    const lowest = [82, 240].map((width) => {
      const { root, motion, size } = mount();
      Object.defineProperty(root, 'offsetWidth', { value: width });
      motion.sync(1, 0.26, 0.62, 16, 1);
      for (let i = 0; i < 200 && frames.size; i++) frame(16);
      motion.sync(1, 0.42, 0.36, 0, 0);
      let least = 1;
      for (let i = 0; i < 200 && frames.size; i++) {
        frame(16);
        least = Math.min(least, size());
      }
      return ((1 - least) * width) / 16;
    });
    // 28 % and 9 % of the growth past the size at rest.
    expect(lowest[0]).toBeCloseTo(0.3, 1);
    expect(lowest[1]).toBeCloseTo(0.09, 1);
  });
});
