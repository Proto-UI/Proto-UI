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
    }
  } finally {
    await browser.close();
  }
}, 120_000);
