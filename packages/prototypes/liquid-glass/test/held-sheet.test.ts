import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { drawerContent, drawerRoot } from '../src/drawer';

const Drawer = AdaptToWebComponent(drawerRoot);
const Sheet = AdaptToWebComponent(drawerContent);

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
