import { createWebMaterialPreferences } from '../src/material/preferences';
import type { MaterialCandidate } from '@proto.ui/core';
import type { VisualFeedbackFrame } from '@proto.ui/module-feedback';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GlassFrame } from '../src/material/glass-program';
import { createWebMaterialSink } from '../src/material/sink';
import type { CanvasBackdropFrame, CanvasBackdropLease } from '../src/material/source';
import type { MaterialPaletteSnapshot } from '@proto.ui/module-feedback/internal/style';

const program = vi.hoisted(() => ({ ready: true, render: vi.fn(), release: vi.fn() }));
vi.mock('../src/material/glass-program', () => ({
  acquireGlassProgram: () => program,
  glassReach: () => 0,
}));

const rect = (x: number, y: number, width: number, height: number) =>
  ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height }) as DOMRect;
const colors = {
  background: '#ffffff',
  foreground: '#171717',
  primary: '#0088ff',
  'primary-foreground': '#ffffff',
};
const plain = ['bg-background', 'text-foreground', 'border-border'];
const primary = ['bg-primary', 'text-primary-foreground'];

function part({ scheme }: Partial<MaterialPaletteSnapshot> = { scheme: 'light' }, density = 1) {
  vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(density);
  const [width, height] = [400 * density, 240 * density];
  const [scope, canvas, host] = ['div', 'canvas', 'button'].map((tag) =>
    document.createElement(tag)
  ) as [HTMLElement, HTMLCanvasElement, HTMLButtonElement];
  scope.append(canvas, host);
  document.body.append(scope);
  [canvas.width, canvas.height] = [width, height];
  host.style.borderRadius = '20px';
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 400, 240));
  const place = vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(rect(40, 30, 100, 40));
  const listeners = new Set<() => void>();
  const listen = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  let source: CanvasBackdropFrame = {
    revision: 1,
    width,
    height,
    canvas,
    scope,
    pixels: new Uint8Array(4 * width * height).fill(255),
  };
  let palette: MaterialPaletteSnapshot = { revision: 1, scheme, colors };
  let reducedTransparency: 'no-preference' | 'reduce' = 'no-preference';
  let tokens: string[] = [];
  const { level } = createWebMaterialPreferences(window);
  const sink = createWebMaterialSink(
    host,
    {
      queueStyle: (style) => void (tokens = style.tokens),
      requestFlush: () => {
        host.setAttribute('data-pui-style', tokens.join(' '));
        host.style.color = tokens.includes('text-foreground') ? '#171717' : '#ffffff';
      },
    },
    {
      source: { current: () => source, subscribe: listen } as CanvasBackdropLease,
      palette: { current: () => palette, subscribe: listen },
      preferences: {
        current: () => ({
          reducedMotion: 'no-preference',
          reducedTransparency,
          contrast: 'no-preference',
          forcedColors: 'none',
        }),
        level,
        subscribe: listen,
      },
    }
  );
  let revision = 0;
  return {
    host,
    commit(tokens: string[], extra: Partial<MaterialCandidate> | null = {}) {
      const frame: VisualFeedbackFrame = {
        view: 1,
        revision: ++revision,
        style: { kind: 'tw', tokens },
        material: {
          slot: {
            version: 2,
            shape: { kind: 'rounded-rect', geometry: 'style' },
            source: { kind: 'in-app-backdrop' },
            fallback: { fill: 'style', foreground: 'style' },
          },
          candidates: extra ? [{ intent: 'liquid-glass', ...extra } as MaterialCandidate] : [],
        },
      };
      sink.commit(frame);
    },
    release: () => sink.release(1),
    move(x: number) {
      place.mockReturnValue(rect(x, 30, 100, 40));
      listeners.forEach((listener) => listener());
    },
    reduceTransparency() {
      reducedTransparency = 'reduce';
      listeners.forEach((listener) => listener());
    },
    redraw() {
      source = { ...source, revision: source.revision + 1 };
      listeners.forEach((listener) => listener());
    },
  };
}

let decoded: Array<{ done: () => void; fail: () => void }>;
const decode = async (outcome: 'done' | 'fail' = 'done') => {
  decoded.splice(0).forEach((picture) => picture[outcome]());
  await Promise.resolve();
  await Promise.resolve();
};
beforeEach(() => {
  decoded = [];
  program.ready = true;
  let picture = 0;
  program.render.mockReset().mockImplementation(() => ({
    image: `data:image/png;base64,${++picture}`,
    shadow: { shape: '0 8px 24px 10px', color: [0, 0, 0] as const, alpha: 0.08 },
    color: 'rgb(200, 210, 220)',
  }));
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value: () => new Promise<void>((done, fail) => decoded.push({ done, fail })),
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  delete (HTMLImageElement.prototype as Partial<HTMLImageElement>).decode;
});
const frames = () => program.render.mock.calls.map(([frame]) => frame as GlassFrame);

it('draws fewer pixels or no glass at the level that the document sets', async () => {
  const { host, commit } = part(undefined, 3);
  const levels = [undefined, 'light', 'off'] as const;
  for (const level of levels) {
    if (level) document.documentElement.dataset.glassLevel = level;
    commit(plain);
    await decode();
  }
  delete document.documentElement.dataset.glassLevel;
  expect(frames().map((frame) => frame.dpr)).toEqual([3, 1]);
  expect(host.dataset.materialReason).toBe('glass-level-off');
});

it('fits the box of a continuous corner into a low part before it takes the radius from it', async () => {
  // jsdom does not know corner-shape. The part is 100 x 40, so its corner box is at most 20.
  const read = CSSStyleDeclaration.prototype.getPropertyValue;
  vi.spyOn(CSSStyleDeclaration.prototype, 'getPropertyValue').mockImplementation(function (
    this: CSSStyleDeclaration,
    name: string
  ) {
    return name === 'corner-top-left-shape' ? 'superellipse(1.55)' : read.call(this, name);
  });
  const { host, commit } = part();
  host.style.borderRadius = '43.84px';
  commit(plain);
  await decode();
  expect(frames()[0]).toMatchObject({ continuous: true });
  expect(frames()[0]!.radius).toBeCloseTo(20 / 1.37, 5);
});

it('shows the colour of the glass until the picture is decoded, and gives everything back', async () => {
  const { host, commit, release } = part();
  commit(plain);
  expect(host.dataset.materialQuality).toBe('self-optical');
  expect(host.style.backgroundColor).toBe('rgb(200, 210, 220)');
  await decode();
  expect(host.style.backgroundColor).toBe('transparent');
  expect(host.dataset.materialQuality).toBe('self-optical');
  expect(host.style.backgroundImage).toContain('base64,1');
  expect(host.style.boxShadow).toMatch(/--pui-ring-shadow.*24px 10px/);
  expect(host.style.borderColor).toBe('transparent');
  release();
  expect(host.style.backgroundImage).toBe('');
  expect(host.style.boxShadow).toBe('');
  expect(host.dataset.materialQuality).toBeUndefined();
});

it('keeps the last glass while the part moves, is pressed or gets a new backdrop', async () => {
  const { host, commit, move, redraw } = part();
  commit(plain);
  await decode();
  move(60);
  expect(host.style.backgroundImage).toContain('base64,1');
  await decode();
  expect(host.style.backgroundImage).toContain('base64,2');
  redraw();
  commit(plain, { deformation: { kind: 'press', phase: 'pressed' } });
  expect(host.style.backgroundImage).toContain('base64,2');
  await decode();
  expect(host.dataset.materialNotes).toBe('press-held');
  expect(host.dataset.materialQuality).toBe('self-optical');
  const drawn = program.render.mock.calls.length;
  commit(plain);
  expect(program.render).toHaveBeenCalledTimes(drawn);
});

it('fades the fill away from decoded glass and back over glass that nobody asks for', async () => {
  let now = 0;
  let frame: FrameRequestCallback | null = null;
  vi.spyOn(window.performance, 'now').mockImplementation(() => now);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
    frame = run;
    return 1;
  });
  const run = (ms: number) => {
    now += ms;
    const next = frame;
    frame = null;
    next?.(now);
  };
  const { host, commit } = part();
  const cover = () => Number(host.style.getPropertyValue('--pui-glass-cover'));
  const fade = { in: { response: 0.26, damping: 0.6 }, out: { response: 0.5, damping: 0.7 } };
  host.style.setProperty('--pui-shadow', '0 1px 2px rgb(0 0 0 / 0.13)');
  commit(plain, { fade });
  expect([cover(), frame]).toEqual([1, null]);
  // The shadow of the glass comes as that of the style goes.
  expect(host.style.boxShadow).toContain('/ calc(0.0800 * (1 - var(--pui-glass-cover)))');
  expect(host.style.boxShadow).toMatch(
    /0 1px 2px color-mix\(in srgb, rgb\(0 0 0 \/ 0\.13\) calc\(100% \* var\(--pui-glass-cover\)\), transparent\)$/
  );
  await decode();
  run(40);
  const first = cover();
  expect(first).toBeGreaterThan(0.3);
  expect(first).toBeLessThan(0.9);
  // Let go at once: it turns round from where it is, and stays glass until the fill is back.
  commit(plain, null);
  run(1);
  expect(Math.abs(cover() - first)).toBeLessThan(0.05);
  expect(host.dataset.materialQuality).toBe('self-optical');
  for (let i = 0; i < 60; i++) run(16);
  expect(host.dataset.materialReason).toBe('no-active-material-candidate');
  expect(host.style.getPropertyValue('--pui-glass-cover')).toBe('');
  expect(frame).toBe(null);
});

it('fades out of and back into the see-through fill that the part has without the glass', async () => {
  const { host, commit } = part();
  const mark = ['bg-foreground/9'];
  const fade = { in: { response: 0.26, damping: 0.6 }, out: { response: 0.5, damping: 0.7 } };
  commit(mark, null);
  await Promise.resolve();
  // The style of the glass comes just before the glass itself.
  commit(plain, null);
  const write = vi.spyOn(host.style, 'setProperty');
  commit(plain, { fade });
  // The DOM of the test does not know this gradient, so look at what was asked for.
  const [, image] = write.mock.calls.findLast(([name]) => name === 'background-image')!;
  expect(image).toContain('rgb(23 23 23 / calc(0.09 * var(--pui-glass-cover)))');
  // Nothing may show through it before the first picture.
  expect(host.style.backgroundColor).toBe('transparent');
  await decode();
  // And the style without the glass comes just before the glass goes.
  commit(mark, { fade });
  commit(mark, null);
  expect(host.dataset.materialQuality).toBe('self-optical');
  // A glass that stays needs a style with an opaque fill.
  commit(plain, { fade });
  await decode();
  commit(mark, { fade });
  await Promise.resolve();
  expect(host.dataset.materialReason).toBe('unresolved-owned-opaque-fallback');
});

it('gives tinted glass its fill, and asks less contrast of it and nothing of an inactive label', async () => {
  const { host, commit } = part();
  commit(primary);
  expect(host.dataset.materialReason).toBe('unresolved-owned-opaque-fallback');
  expect(program.render).not.toHaveBeenCalled();
  commit(primary, { tint: 'style-fill' });
  await decode();
  expect(host.dataset.materialQuality).toBe('self-optical');
  expect(frames()[0]!.tint!.map((value) => Math.round(255 * value))).toEqual([0, 136, 255]);
  (host as HTMLButtonElement).disabled = true;
  commit(primary);
  await decode();
  expect(host.dataset.materialQuality).toBe('self-optical');
  expect(frames()[1]!.tint).toBeUndefined();
});

it('is opaque and says why when it cannot draw the glass or should not', async () => {
  const without = part({});
  without.commit(plain);
  expect(without.host.dataset.materialReason).toBe('scheme-missing');
  program.ready = false;
  const blind = part();
  blind.commit(plain);
  expect(blind.host.dataset.materialReason).toBe('webgl2-unavailable');
  program.ready = true;
  const { host, commit, reduceTransparency } = part();
  commit(plain);
  await decode();
  reduceTransparency();
  expect(host.dataset.materialQuality).toBe('opaque-fallback');
  expect(host.style.backgroundColor).toMatch(/255, 255, 255/);
  expect(host.style.boxShadow).toBe('');
});

it('never shows a picture that came too late or did not decode', async () => {
  const { host, commit, reduceTransparency, move, redraw } = part();
  commit(plain);
  reduceTransparency();
  await decode();
  expect(host.style.backgroundImage).toBe('none');
  const other = part();
  other.commit(plain);
  await decode('fail');
  expect(other.host.dataset.materialReason).toBe('optical-image-decode-failed');
  const drawn = program.render.mock.calls.length;
  other.move(40);
  expect(program.render).toHaveBeenCalledTimes(drawn);
  other.redraw();
  await decode();
  expect(other.host.dataset.materialQuality).toBe('self-optical');
  move(60);
  redraw();
  expect(host.dataset.materialQuality).toBe('opaque-fallback');
});

it('leaves the background to an author who writes it, until they clear it', async () => {
  const { host, commit, move } = part();
  commit(plain);
  await decode();
  host.style.backgroundImage = 'linear-gradient(red, blue)';
  move(60);
  expect(host.dataset.materialReason).toBe('external-paint-conflict');
  expect(host.style.backgroundImage).toContain('linear-gradient');
  host.style.backgroundImage = '';
  move(40);
  await decode();
  expect(host.dataset.materialQuality).toBe('self-optical');
});

it('gives up the glass of the old document when the part moves to another one', async () => {
  const { host, commit } = part();
  commit(plain);
  await decode();
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const other = frame.contentDocument!;
  other.body.append(other.adoptNode(host));
  program.release.mockClear();
  commit(plain);
  expect(program.release).toHaveBeenCalledTimes(1);
  expect(host.style.backgroundImage).not.toContain('data:image');
  expect(host.dataset.materialQuality).not.toBe('self-optical');
});
