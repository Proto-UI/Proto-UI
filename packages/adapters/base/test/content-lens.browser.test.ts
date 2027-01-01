// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

it('shows content from further in where it bends, and leaves the rest and the hits in place', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/content-lens.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'lens',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 200, height: 100 } });
    // Black from 20 to 40 px, on white.
    await page.setContent(`<!doctype html><style>body{margin:0;background:#fff}
      #part{position:relative;width:200px;height:100px}
      #part i{position:absolute;left:20px;top:0;width:20px;height:100px;background:#000}</style>
      <div id=part><i></i></div>`);
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const read = async (places: number[]) => {
      const shot = (await page.screenshot()).toString('base64');
      return page.evaluate(
        async ({ shot, places }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${shot}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          [canvas.width, canvas.height] = [image.width, image.height];
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          return places.map((x) => (context.getImageData(x, 50, 1, 1).data[0]! < 128 ? 1 : 0));
        },
        { shot, places }
      );
    };
    const places = [5, 15, 25, 35, 45, 105, 195];
    const sharp = [0, 0, 1, 1, 0, 0, 0];
    expect(await read(places)).toEqual(sharp);
    const hit = await page.evaluate(() => {
      const part = document.querySelector<HTMLElement>('#part')!;
      const made = (window as any).lens.createContentLens(document);
      document.body.append(made.element);
      const bend = (shift: number) =>
        made.bend({
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          step: 2,
          most: 20,
          from: (x: number, _y: number, to: [number, number]) => {
            to[0] = x < 100 ? shift : 0;
            to[1] = 0;
          },
        });
      part.style.filter = bend(0);
      (window as any).bend = (shift: number) => bend(shift);
      return document.elementFromPoint(25, 50)?.tagName;
    });
    expect(hit).toBe('I');
    expect(await read(places)).toEqual(sharp);
    // The same filter with another map: 20 px further in.
    await page.evaluate(() => (window as any).bend(20));
    expect(await read(places)).toEqual([1, 1, 0, 0, 0, 0, 0]);
    expect(await page.evaluate(() => document.elementFromPoint(25, 50)?.tagName)).toBe('I');
  } finally {
    await browser.close();
  }
}, 60_000);
