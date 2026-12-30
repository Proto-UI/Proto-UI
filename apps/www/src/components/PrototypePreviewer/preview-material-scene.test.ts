import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveWebPortalDestination } from '@proto.ui/adapter-base';
import { findPreviewMaterialProvider } from './preview-material-provider';
import { createPreviewMaterialScene } from './preview-material-scene';
import { stageSize } from './preview-stage';
import { paintWallpaper } from './preview-wallpaper';

// jsdom has no layout and no pixels. The browser suites check the pictures.
let frames: FrameRequestCallback[] = [];
let context: Record<string, ReturnType<typeof vi.fn>>;
let box = { width: 400, height: 240 };
beforeEach(() => {
  frames = [];
  box = { width: 400, height: 240 };
  const gradient = { addColorStop: vi.fn() };
  context = Object.fromEntries(
    [
      ...['save', 'restore', 'translate', 'scale', 'fillRect', 'clearRect', 'beginPath', 'moveTo'],
      ...['lineTo', 'bezierCurveTo', 'closePath', 'fill', 'setTransform'],
    ].map((name) => [name, vi.fn()])
  );
  context.createLinearGradient = vi.fn(() => gradient);
  context.getImageData = vi.fn(() => ({ data: new Uint8ClampedArray(4).fill(255) }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, box.width, box.height)
  );
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
});
afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-theme');
  vi.restoreAllMocks();
});

it('gives overlays of the demo a place on the stage and takes it back', () => {
  const scene = createPreviewMaterialScene(document.body);
  scene.scope.style.setProperty('contain', 'paint');
  const [author, panel] = [document.createElement('i'), document.createElement('i')];
  scene.mount.append(author, panel);
  expect(resolveWebPortalDestination(author, panel)).toBe(scene.overlayMount);
  expect(findPreviewMaterialProvider(author)).toBeTruthy();
  scene.dispose();
  expect(document.querySelector('[data-material-scene]')).toBeNull();
  expect(findPreviewMaterialProvider(scene.scope)).toBeFalsy();
});

it('paints again for another size or appearance and for nothing else', async () => {
  const scene = createPreviewMaterialScene(document.body);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    frames.splice(0).forEach((frame) => frame(0));
  };
  await settle();
  const first = context.scale!.mock.calls.length;
  expect(first).toBeGreaterThan(0);
  scene.overlayMount.append(document.createElement('i'));
  await settle();
  expect(context.scale).toHaveBeenCalledTimes(first);
  document.documentElement.dataset.theme = 'dark';
  await settle();
  expect(context.scale!.mock.calls.length).toBeGreaterThan(first);
  expect(scene.scope.style.height + scene.scope.style.minHeight).toBe('');
  scene.dispose();
});

it.each([
  [650, 240],
  [650, 576],
  [342, 576],
])('covers %i x %i with one scale for both axes', (width, height) => {
  paintWallpaper(context as never, width, height, false);
  const [x, y] = context.scale!.mock.calls[0]!;
  expect(x).toBe(y);
  expect(1280 * x).toBeGreaterThanOrEqual(width);
  expect(800 * x).toBeGreaterThanOrEqual(height);
});

it('knows the size of a stage from the name of its demo', () => {
  expect(stageSize('demo-liquid-glass-select-rtl')).toBe('panel');
  expect(stageSize('liquid-glass-dialog-root')).toBe('screen');
  expect(stageSize('liquid-glass-button')).toBe('control');
  expect(stageSize('shadcn-dialog-root')).toBe('control');
});
