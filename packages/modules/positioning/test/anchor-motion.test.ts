import { afterEach, expect, it, vi } from 'vitest';
import { observeAnchorMotion } from '../src/web/anchor-motion';

function setup() {
  const queue = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    queue.set(++id, cb);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((key) => {
    queue.delete(key);
  });
  const parent = document.createElement('section');
  const anchor = document.createElement('button');
  const floating = document.createElement('div');
  parent.attachShadow({ mode: 'open' }).append(anchor);
  document.body.append(parent, floating);
  const box = { left: 40, top: 110, width: 80, height: 30 };
  anchor.getBoundingClientRect = () => new DOMRect(box.left, box.top, box.width, box.height);
  const position = vi.fn(() => box.left);
  const motion = observeAnchorMotion(anchor, floating, position);
  return {
    parent,
    anchor,
    floating,
    box,
    position,
    motion,
    queue,
    step() {
      const entries = [...queue.values()];
      queue.clear();
      for (const cb of entries) cb((id * 1000) / 120);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it('samples each changed frame at 120 Hz, coalesces wakeups and goes idle after eight stable frames', () => {
  const { motion, parent, anchor, box, position, queue, step } = setup();
  try {
    expect(queue.size).toBe(0);
    parent.dispatchEvent(new Event('transitionrun'));
    anchor.dispatchEvent(new Event('pointerdown'));
    for (let i = 1; i <= 24; i++) {
      box.left += 0.125;
      expect(queue.size).toBe(1);
      step();
      expect(position).toHaveReturnedTimes(i);
      expect(position).toHaveLastReturnedWith(box.left);
    }
    for (let i = 0; i < 8; i++) step();
    expect(position).toHaveBeenCalledTimes(24);
    expect(queue.size).toBe(0);
    motion.invalidate();
    box.height++;
    step();
    expect(position).toHaveBeenCalledTimes(26);
  } finally {
    motion.dispose();
  }
});

it('wakes across shadow boundaries and cancels pending frames, style observation and listeners', async () => {
  const add = vi.spyOn(document, 'addEventListener');
  const remove = vi.spyOn(document, 'removeEventListener');
  const { motion, anchor, parent, box, position, queue } = setup();
  box.top++;
  parent.setAttribute('style', 'scale: 1.05');
  await vi.waitFor(() => expect(position).toHaveBeenCalledTimes(1));
  expect(queue.size).toBe(1);
  const stale = [...queue.values()][0]!;
  motion.dispose();
  expect(queue.size).toBe(0);
  for (const [type, listener, options] of add.mock.calls) {
    if (typeof options === 'object' && options.capture)
      expect(remove).toHaveBeenCalledWith(type, listener, true);
  }
  box.width++;
  parent.setAttribute('style', 'scale: 1.2');
  parent.dispatchEvent(new Event('animationstart'));
  anchor.dispatchEvent(new Event('pointerdown'));
  stale(50);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(position).toHaveBeenCalledTimes(1);
  expect(queue.size).toBe(0);
});

it('ignores unrelated moves and tracks a pressed move and subsequent floating resize', () => {
  const { motion, anchor, floating, step, position, queue } = setup();
  try {
    floating.dispatchEvent(new PointerEvent('pointermove', { buttons: 1 }));
    anchor.dispatchEvent(new PointerEvent('pointermove', { buttons: 0 }));
    expect(queue.size).toBe(0);
    anchor.dispatchEvent(new PointerEvent('pointermove', { buttons: 1 }));
    expect(queue.size).toBe(1);
    step();
    floating.getBoundingClientRect = () => new DOMRect(0, 0, 150, 80);
    step();
    expect(position).toHaveBeenCalledTimes(2);
  } finally {
    motion.dispose();
  }
});
