// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';
import { difference, reference } from './fixtures/glass-reference.mjs';

const scale = 2;
const area = { width: 320, height: 200 };
const shapes = [
  { width: 120, height: 56, radius: 28, scheme: 'dark' },
  { width: 240, height: 120, radius: 24, scheme: 'light' },
  { width: 240, height: 120, radius: 13, frosted: true, scheme: 'dark' },
] as const;

it('shows the optical model over text and boxes that no script can read', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/live-filter.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: area, deviceScaleFactor: scale });
    await page.setContent(`<!doctype html><style>
      body { margin: 0; font: 700 20px/25px sans-serif; color: #c21 }
      p { margin: 0; height: 25px; white-space: nowrap; overflow: hidden }
      p:nth-child(3n) { background: #fc2 } p:nth-child(4n) { background: #15d; color: white }
      #glass { position: absolute; inset: 0; margin: auto }
    </style><body></body>`);
    await page.addScriptTag({ content: outputFiles[0]!.text });
    await page.evaluate(() => {
      for (let row = 0; row < 8; row++)
        document.body.append(
          Object.assign(document.createElement('p'), { textContent: 'Backdrop '.repeat(6) })
        );
      document.body.append(Object.assign(document.createElement('div'), { id: 'glass' }));
    });
    const pixels = async () => {
      const png = (await page.screenshot()).toString('base64');
      const text = await page.evaluate(async (png) => {
        const picture = new Image();
        picture.src = `data:image/png;base64,${png}`;
        await picture.decode();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [picture.width, picture.height];
        const context = canvas.getContext('2d')!;
        context.drawImage(picture, 0, 0);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let text = '';
        for (let i = 0; i < data.length; i += 8192)
          text += String.fromCharCode(...data.subarray(i, i + 8192));
        return btoa(text);
      }, png);
      return new Uint8Array(Buffer.from(text, 'base64'));
    };
    const scene = {
      width: area.width * scale,
      height: area.height * scale,
      pixels: await pixels(),
    };
    for (const shape of shapes) {
      await page.evaluate(
        ({ shape, scale }) => {
          const glass = document.querySelector<HTMLElement>('#glass')!;
          glass.style.width = `${shape.width}px`;
          glass.style.height = `${shape.height}px`;
          glass.style.borderRadius = `${shape.radius}px`;
          glass.style.backdropFilter = (window as any).glass.createLiveGlassFilter(document, {
            ...shape,
            dpr: scale,
            plate: '#f0f',
          });
        },
        { shape, scale }
      );
      const seen = await pixels();
      const [x, y] = [(area.width - shape.width) / 2, (area.height - shape.height) / 2];
      const [columns, rows] = [shape.width * scale, shape.height * scale];
      const image = new Uint8Array(4 * columns * rows);
      for (let row = 0; row < rows; row++) {
        const from = 4 * ((row + y * scale) * scene.width + x * scale);
        image.set(seen.subarray(from, from + 4 * columns), 4 * row * columns);
      }
      const variant = 'frosted' in shape && shape.frosted ? 'frosted' : 'regular';
      const found = difference(image, reference({ ...shape, x, y, variant, scene, scale }));
      console.info('[live glass]', shape.width, variant, shape.scheme, found);
      // The browser cuts the backdrop at the box, so a wide blur differs near the edge.
      expect(found.inside.rms).toBeLessThan(8);
      expect(found.rim.rms).toBeLessThan(17);
      // The same check has to notice glass of the other kind.
      const other = variant === 'frosted' ? 'regular' : 'frosted';
      const wrong = reference({ ...shape, x, y, variant: other, scene, scale });
      const { inside, rim } = difference(image, wrong);
      expect(Math.max(inside.rms - 8, rim.rms - 17)).toBeGreaterThan(2);
    }
  } finally {
    await browser.close();
  }
}, 120_000);

it('keeps glass in every frame while a part leaves its scene, where the browser can draw it', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/index.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'material',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  const run = async (engine: 'chromium' | 'other', variant?: 'frosted') => {
    const context = await browser.newContext(
      engine === 'other'
        ? { userAgent: 'Mozilla/5.0 (X11; Linux) Gecko/20100101 Firefox/140.0' }
        : {}
    );
    const page = await context.newPage();
    if (engine === 'other')
      await page.addInitScript(() =>
        Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined })
      );
    await page.goto('about:blank');
    await page.setContent(`<!doctype html><style>
      body { margin: 0 } .scope { position: relative; isolation: isolate; width: 400px; height: 200px }
      canvas { position: absolute; width: 400px; height: 200px } p { margin: 0; font: 30px sans-serif }
      #host { position: absolute; left: 90px; top: 60px; width: 180px; height: 120px; border-radius: 13px; background: #fff; color: #000 }
    </style><div class=scope><canvas></canvas><div id=host></div></div><p>Text of the page below the scene</p>`);
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const seen = await page.evaluate(async (variant) => {
      const material = (window as any).material;
      const [scope, canvas, host] = ['.scope', 'canvas', '#host'].map(
        (name) => document.querySelector(name)!
      ) as [HTMLElement, HTMLCanvasElement, HTMLElement];
      const source = material.createCanvasBackdropLease(scope, canvas);
      source.draw((context: CanvasRenderingContext2D, width: number, height: number) => {
        context.fillStyle = '#0af';
        context.fillRect(0, 0, width, height);
      });
      let colors = { background: '#ffffff', foreground: '#000000' };
      let [revision, scheme] = [1, 'light'];
      const still = { subscribe: () => () => {} };
      const free = 'no-preference';
      const preferences = {
        reducedMotion: free,
        reducedTransparency: free,
        contrast: free,
        forcedColors: 'none',
      };
      const tokens = ['bg-background', 'text-foreground'];
      const sink = material.createWebMaterialSink(
        host,
        {
          queueStyle() {},
          requestFlush: () => host.setAttribute('data-pui-style', tokens.join(' ')),
        },
        {
          source,
          palette: { ...still, current: () => ({ revision, scheme, colors }) },
          preferences: { ...still, current: () => preferences },
        }
      );
      const slot = {
        version: 2,
        shape: { kind: 'rounded-rect', geometry: 'style' },
        source: { kind: 'in-app-backdrop' },
        fallback: { fill: 'style', foreground: 'style' },
      };
      const candidates = [{ intent: 'liquid-glass', ...(variant && { variant }) }];
      const states: string[] = [];
      let watching = true;
      const watch = () => {
        const { materialQuality, materialBackend } = host.dataset;
        const live = getComputedStyle(host).backdropFilter !== 'none';
        const layer = !!host.querySelector('[data-pui-glass-layer]');
        const state = [materialQuality, materialBackend, live && 'live', layer && 'layer']
          .filter(Boolean)
          .join(' ');
        if (states.at(-1) !== state) states.push(state);
        if (watching) requestAnimationFrame(watch);
      };
      const wait = (time: number) => new Promise((done) => setTimeout(done, time));
      const commit = () =>
        sink.commit({
          view: 1,
          revision,
          style: { kind: 'tw', tokens },
          material: { slot, candidates },
        });
      commit();
      await wait(400);
      watch();
      const go = async (from: number, to: number) => {
        host.style.top = `${to}px`;
        host.animate({ top: [`${from}px`, `${to}px`] }, 500);
        await wait(1200);
      };
      await go(60, 260);
      await go(260, 60);
      watching = false;
      // The ink changes with the theme at once, so the glass must not wait for the end of the way.
      host.animate({ top: ['60px', '260px'] }, 2000);
      await wait(600);
      const before = host.dataset.materialBackend;
      host.style.color = '#fff';
      [revision, scheme, colors] = [2, 'dark', { background: '#1c1c1e', foreground: '#ffffff' }];
      commit();
      await wait(100);
      return { states, theme: [before, host.dataset.materialBackend] };
    }, variant);
    await context.close();
    return seen;
  };
  try {
    const canvas = 'self-optical self-optical layer';
    const live = 'self-optical live-filter live';
    for (const variant of [undefined, 'frosted'] as const)
      expect(await run('chromium', variant)).toEqual({
        states: [canvas, live, canvas],
        theme: ['self-optical', 'live-filter'],
      });
    expect((await run('other')).states).toEqual([canvas, 'opaque-fallback', canvas]);
  } finally {
    await browser.close();
  }
}, 120_000);
