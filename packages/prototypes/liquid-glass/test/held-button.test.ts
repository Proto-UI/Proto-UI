import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import button from '../src/button';

const Button = AdaptToWebComponent(button);

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps dragging the glass after Button clears pressed on leave, until release outside', async () => {
  let now = 0;
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window.performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (step: FrameRequestCallback) => frames.push(step));
  const run = (ms: number) => {
    for (const end = now + ms; now < end; ) {
      now += 16;
      for (const step of frames.splice(0)) step(now);
    }
  };
  vi.stubGlobal('matchMedia', (media: string) =>
    Object.assign(new EventTarget(), { media, matches: media.includes('no-preference') })
  );
  const root = new Button();
  Object.defineProperties(root, {
    offsetWidth: { value: 80 },
    offsetHeight: { value: 50 },
    getBoundingClientRect: { value: () => new DOMRect(0, 0, 80, 50) },
  });
  const matches = root.matches.bind(root);
  vi.spyOn(root, 'matches').mockImplementation(
    (selector) => selector !== ':hover' && matches(selector)
  );
  document.body.append(root);
  await Promise.resolve();
  const send = (target: EventTarget, type: string, clientX: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: type !== 'pointerleave',
        composed: type !== 'pointerleave',
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX,
        clientY: 25,
      })
    );
  const translation = () => root.style.getPropertyValue('translate');
  const scale = () => root.style.getPropertyValue('scale');
  send(root, 'pointerdown', 40);
  expect(root.getExposes().pressed.get()).toBe(true);
  run(500);
  expect(Number(scale())).toBeGreaterThan(1);
  send(window, 'pointermove', 120);
  send(root, 'pointerleave', 120);
  expect(root.getExposes().pressed.get()).toBe(false);
  run(1000);
  const first = translation();
  const across = parseFloat(scale());
  expect(first).not.toBe('');
  expect(across).toBeGreaterThan(1);
  expect(root.hasAttribute('data-touch-light')).toBe(true);
  send(window, 'pointermove', 240);
  run(1000);
  expect(translation()).not.toBe(first);
  expect(parseFloat(scale())).toBeGreaterThan(across);
  send(window, 'pointerup', 240);
  run(3000);
  expect(translation()).toBe('');
  expect(scale()).toBe('');
  expect(root.hasAttribute('data-touch-light')).toBe(false);
});
