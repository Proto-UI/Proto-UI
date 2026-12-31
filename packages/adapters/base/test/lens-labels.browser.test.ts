// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

it('colours a label under the lens and beside it, bends it at the edge, and gives it back', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/lens-labels.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'lens',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 300, height: 100 } });
    // The lens is 100 px high from 40 to 200. The first label crosses its right edge, with a gap from
    // 190 to 230. The second one, below it, has a picture. The third is painted before the lens.
    await page.setContent(`<!doctype html><style>body{margin:0;background:#fff}
      #bar{position:relative;width:300px;height:100px;color:#000}
      #bar>*{position:absolute}
      #lens{left:40px;top:0;width:160px;height:100px;border-radius:50px;z-index:1}
      .label{z-index:2;height:20px;color:#888}
      .label i{position:absolute;top:0;height:20px;background:currentColor}</style>
      <div id=bar><b class=label id=under style="z-index:0;left:90px;top:0;width:20px"></b><div id=lens></div>
      <div class=label id=text style="left:100px;top:40px;width:180px">
        <i style="left:0;width:90px"></i><i style="left:130px;width:50px"></i></div>
      <div class=label id=picture style="left:100px;top:70px;width:60px">
        <img alt="" width=0 height=0><i style="left:0;width:60px"></i></div></div>`);
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const read = async (places: [number, number][]) => {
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
          const names: Record<string, string> = {
            '255,255,255': 'clear',
            '136,136,136': 'own',
            '0,0,255': 'lens',
            '0,0,0': 'parent',
          };
          return places.map(([x, y]) => {
            const colour = [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
            return names[String(colour)] ?? colour;
          });
        },
        { shot, places }
      );
    };
    // Inside, in the gap at the edge, in the gap outside, beside the lens, the one with a picture, and
    // where the label begins to be once it has grown: before its start inside, after the gap outside.
    const places: [number, number][] = [
      [150, 50],
      [196, 50],
      [215, 50],
      [250, 50],
      [130, 80],
      [92, 50],
      [234, 50],
    ];
    const before = ['own', 'clear', 'clear', 'own', 'own', 'clear', 'own'];
    expect(await read(places)).toEqual(before);
    const bend = (share: number, grow = 1) =>
      page.evaluate(
        async ({ share, grow }) => {
          const host = document.querySelector<HTMLElement>('#lens')!;
          const labels = ((window as any).labels ??= (window as any).lens.createLensLabels(
            host,
            (color: string) => (color === 'white' ? [1, 1, 1] : [0, 0, 1])
          ));
          const lens = host.getBoundingClientRect();
          labels.update({
            lens,
            radius: 50,
            full: 100,
            share,
            grow,
            ink: 'rgb(0 0 255)',
            plain: 'rgb(0 0 0)',
            ground: () => 'white',
          });
          await new Promise((done) => setTimeout(done, 300));
          return [...document.querySelectorAll('.label')].map(
            (label) => getComputedStyle(label).filter !== 'none'
          );
        },
        { share, grow }
      );
    expect(await bend(0)).toEqual([false, true, false]);
    expect(await read(places)).toEqual([
      'lens',
      'clear',
      'clear',
      'parent',
      'own',
      'clear',
      'parent',
    ]);
    await bend(1);
    expect(await read(places)).toEqual([
      'lens',
      'lens',
      'clear',
      'parent',
      'own',
      'clear',
      'parent',
    ]);
    await bend(1, 1.2);
    expect((await read(places)).slice(3)).toEqual(['parent', 'own', 'lens', 'parent']);
    expect(await page.evaluate(() => document.elementFromPoint(150, 50)?.localName)).toBe('i');
    await page.evaluate(() => (window as any).labels.clear());
    expect(await read(places)).toEqual(before);
    expect(await page.evaluate(() => document.querySelectorAll('svg').length)).toBe(0);
    // A lens that gets wider keeps the shape of its ends. The gap begins 17 px inside the edge, and 15
    // px inside it the bend is still too small to fill it.
    const lens = (left: number, width: number) =>
      page.evaluate(
        ({ left, width }) => {
          const { style } = document.querySelector<HTMLElement>('#lens')!;
          [style.left, style.width] = [`${left}px`, `${width}px`];
        },
        { left, width }
      );
    await page.evaluate(() => ((window as any).labels = undefined));
    await lens(87, 120);
    await bend(1);
    expect(await read([[192, 50]])).toEqual(['clear']);
    await lens(7, 200);
    await bend(1);
    expect(await read([[192, 50]])).toEqual(['clear']);
  } finally {
    await browser.close();
  }
}, 60_000);
