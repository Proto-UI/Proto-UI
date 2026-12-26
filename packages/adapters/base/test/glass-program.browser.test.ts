// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';
import { difference, reference } from './fixtures/glass-reference.mjs';

const scale = 2;
const scene = { width: 640, height: 400, pixels: new Uint8Array(640 * 400 * 4) };
const colours = [
  [230, 41, 56],
  [250, 199, 26],
  [26, 158, 92],
  [26, 92, 235],
];
for (let row = 0; row < scene.height; row++)
  for (let column = 0; column < scene.width; column++) {
    const [r, c] = [Math.floor(row / 40), Math.floor(column / 40)];
    const colour = (r + c) % 2 ? colours[c % 4]! : [255, 255, 255];
    scene.pixels.set([...colour, 255], 4 * (row * scene.width + column));
  }

const shapes = [
  { x: 40, y: 60, width: 56, height: 56, radius: 28, variant: 'regular' },
  { x: 40, y: 60, width: 240, height: 56, radius: 28, variant: 'regular' },
  { x: 40, y: 40, width: 240, height: 120, radius: 24, variant: 'regular' },
  { x: 40, y: 40, width: 240, height: 120, radius: 24, variant: 'clear' },
  { x: 60, y: 60, width: 58, height: 37, radius: 18.5, variant: 'lens' },
  { x: 60, y: 60, width: 37, height: 58, radius: 18.5, variant: 'lens', view: [1.1, 1.4] },
  { x: 40, y: 60, width: 91, height: 50, radius: 25, variant: 'regular', tint: [0, 0.533, 1] },
  {
    x: 40,
    y: 60,
    width: 91,
    height: 50,
    radius: 25,
    variant: 'regular',
    tint: [0.204, 0.78, 0.349],
  },
] as const;

it('draws the pixels of the optical model and computes a blur once', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-program.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><body></body>');
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const frames = shapes.flatMap((shape) =>
      (['light', 'dark'] as const).map((scheme) => ({ ...shape, scheme }))
    );
    const drawn = await page.evaluate(
      async ({ scene, bytes, frames, scale }) => {
        const program = (window as any).glass.acquireGlassProgram(document, () => {});
        const pixels = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0));
        const source = { ...scene, pixels, revision: 1 };
        const images: string[] = [];
        const colors: string[] = [];
        const read = WebGL2RenderingContext.prototype.readPixels;
        let reads = 0;
        WebGL2RenderingContext.prototype.readPixels = function (
          this: WebGL2RenderingContext,
          ...args: Parameters<typeof read>
        ) {
          reads++;
          return read.apply(this, args);
        } as typeof read;
        for (const { x, y, ...shape } of [...frames, ...frames]) {
          const { image, color } = program.render({
            ...shape,
            source,
            dpr: scale,
            bounds: [
              (x * scale) / scene.width,
              (y * scale) / scene.height,
              (shape.width * scale) / scene.width,
              (shape.height * scale) / scene.height,
            ],
          });
          if (images.length === frames.length) continue;
          colors.push(color);
          const picture = new Image();
          picture.src = image;
          await picture.decode();
          const canvas = document.createElement('canvas');
          [canvas.width, canvas.height] = [picture.width, picture.height];
          const context = canvas.getContext('2d')!;
          context.drawImage(picture, 0, 0);
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          let text = '';
          for (let i = 0; i < data.length; i += 8192)
            text += String.fromCharCode(...data.subarray(i, i + 8192));
          images.push(btoa(text));
        }
        return {
          images,
          colors,
          reads,
          counts: (window as any).glass.inspectGlassProgram(document),
        };
      },
      {
        scene: { width: scene.width, height: scene.height },
        bytes: Buffer.from(scene.pixels).toString('base64'),
        frames,
        scale,
      }
    );
    // Small, large and clear glass and the lens need a blur each, and large regular glass a wide one.
    expect(drawn.counts).toMatchObject({ blurs: 5, paints: 2 * frames.length });
    expect(drawn.reads).toBeLessThanOrEqual(2 * drawn.counts.paints);
    frames.forEach((frame, index) => {
      const image = Buffer.from(drawn.images[index]!, 'base64');
      // The nine fallback samples are in WebGL coordinates, from the bottom.
      const width = frame.width * scale,
        height = frame.height * scale;
      const sum = [0, 0, 0];
      for (const x of [0.3, 0.5, 0.7])
        for (const y of [0.3, 0.5, 0.7]) {
          const at = 4 * ((height - 1 - Math.floor(height * y)) * width + Math.floor(width * x));
          for (let c = 0; c < 3; c++) sum[c]! += image[at + c]! / 9;
        }
      expect(drawn.colors[index]).toBe(`rgb(${sum.map(Math.round).join(', ')})`);
      const expected = reference({ ...frame, scene, scale });
      const found = difference(image, expected);
      console.info(
        '[glass]',
        frame.width,
        frame.height,
        frame.variant,
        frame.scheme,
        'tint' in frame,
        found
      );
      expect(found.inside.rms).toBeLessThan(1);
      expect(found.rim.rms).toBeLessThan(1.5);
    });
    // The same check has to notice a lens that points straight inward, as small glass has it.
    const wrong = reference({ ...frames[4]!, scene, scale, variant: 'clear' });
    expect(difference(Buffer.from(drawn.images[4]!, 'base64'), wrong).inside.rms).toBeGreaterThan(
      5
    );
  } finally {
    await browser.close();
  }
}, 120_000);

it('shares a regional blur across parts without sampling a stale scene or crop', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-program.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const seen = await page.evaluate(() => {
      const glass = (window as any).glass;
      const program = glass.acquireGlassProgram(document, () => {});
      const width = 480,
        height = 96;
      const pixels = new Uint8Array(width * height * 4);
      for (let i = 0; i < pixels.length; i += 4) {
        pixels[i + ((i / 4) % width < width / 2 ? 0 : 1)] = 255;
        pixels[i + 3] = 255;
      }
      const scene = { width, height, pixels };
      const crop = { ...scene, composed: true, pixels: new Uint8Array(pixels.length).fill(255) };
      function draw(source: typeof scene, x = 32) {
        return program.render({
          source,
          bounds: [x / width, 0.25, 79 / width, 0.5],
          width: 79,
          height: 48,
          radius: 20,
          dpr: 1,
          variant: 'regular',
          scheme: 'light',
        });
      }
      const left = draw(scene);
      const white = draw(crop);
      const right = draw(scene, 360);
      const again = draw({ ...crop, pixels: crop.pixels.slice() });
      const first = glass.inspectGlassProgram(document);
      const changed = draw({ ...crop, pixels });
      const original = draw(scene);
      const fresh = draw({ ...scene, pixels: crop.pixels });
      const last = glass.inspectGlassProgram(document);
      program.release();
      return {
        left,
        white,
        right,
        again,
        first,
        changed,
        original,
        fresh,
        last,
        released: glass.inspectGlassProgram(document).parts,
      };
    });
    expect(seen.first).toMatchObject({ paints: 4, blurs: 2, extensions: 1 });
    expect(seen.last).toMatchObject({ paints: 7, blurs: 4, extensions: 1 });
    expect(seen.released).toBe(0);
    expect(seen.right.image).not.toBe(seen.left.image);
    expect(seen.again).toEqual(seen.white);
    expect(seen.original).toEqual(seen.left);
    expect(seen.changed).toEqual(seen.left);
    expect(seen.fresh).toEqual(seen.white);
  } finally {
    await browser.close();
  }
}, 120_000);
