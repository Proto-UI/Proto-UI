import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { drawerContent, drawerHandle, drawerRoot } from '../src/drawer';

const Drawer = AdaptToWebComponent(drawerRoot);
const Sheet = AdaptToWebComponent(drawerContent);
const Handle = AdaptToWebComponent(drawerHandle);

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((done) => requestAnimationFrame(done));
};
const point = (target: Element, type: string) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, composed: true, isPrimary: true, pointerId: 1 })
  );

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('an open sheet grows while a finger is on it, and is not lit', async () => {
  vi.stubGlobal('matchMedia', (media: string) =>
    Object.assign(new EventTarget(), { media, matches: media.includes('no-preference') })
  );
  const [root, sheet] = [new Drawer(), new Sheet()];
  setElementProps(root, { defaultOpen: true });
  root.append(sheet);
  document.body.append(root);
  await settle();
  const size = () => sheet.style.getPropertyValue('scale');
  expect(size()).toBe('');
  point(sheet, 'pointerdown');
  await vi.waitFor(() => expect(Number(size())).toBeGreaterThan(1.008));
  expect(sheet.hasAttribute('data-touch-light')).toBe(false);
  point(sheet, 'pointerup');
  await vi.waitFor(() => expect(Number(size())).toBeLessThan(1.001));
});

it('holding the sheet grabber handle also swells the sheet without lighting it', async () => {
  vi.stubGlobal('matchMedia', (media: string) =>
    Object.assign(new EventTarget(), { media, matches: media.includes('no-preference') })
  );
  const [root, sheet, handle] = [new Drawer(), new Sheet(), new Handle()];
  setElementProps(root, { defaultOpen: true });
  sheet.append(handle);
  root.append(sheet);
  document.body.append(root);
  await settle();
  const size = () => sheet.style.getPropertyValue('scale');
  point(handle, 'pointerdown');
  await vi.waitFor(() => expect(Number(size())).toBeGreaterThan(1.008));
  expect(sheet.hasAttribute('data-touch-light')).toBe(false);
  point(handle, 'pointerup');
  await vi.waitFor(() => expect(Number(size())).toBeLessThan(1.001));

  // Window blur cancels an active grabber press via press.cancel.
  point(handle, 'pointerdown');
  await vi.waitFor(() => expect(Number(size())).toBeGreaterThan(1.008));
  window.dispatchEvent(new Event('blur'));
  await vi.waitFor(() => expect(Number(size())).toBeLessThan(1.001));

  // Removing a held grabber handle while the sheet survives releases immediately.
  point(handle, 'pointerdown');
  await vi.waitFor(() => expect(Number(size())).toBeGreaterThan(1.008));
  handle.remove();
  await vi.waitFor(() => expect(Number(size())).toBeLessThan(1.001));
});
