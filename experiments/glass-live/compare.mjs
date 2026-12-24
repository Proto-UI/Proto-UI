// Draws the scene of experiments/apple-glass-reference with our own glass and compares it with a
// frame of the simulator: node compare.mjs FRAMES_DIRECTORY OUTPUT_DIRECTORY
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { launch } from '../glass-backdrop/lib.mjs';
const require = createRequire(new URL('../../packages/compiler/package.json', import.meta.url));
const { build } = require('esbuild');
const [frames, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const { outputFiles } = await build({
  entryPoints: [
    new URL('../../packages/adapters/base/src/material/live-glass-filter.ts', import.meta.url)
      .pathname,
  ],
  bundle: true,
  write: false,
  globalName: 'glass',
  logLevel: 'error',
});
const shapes = [
  [75, 120, 240, 56, 28],
  [75, 220, 240, 120, 24],
  [75, 390, 56, 56, 28],
];
const browser = await launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 600 },
  deviceScaleFactor: 3,
});
const page = await context.newPage();
for (const scheme of ['light', 'dark'])
  for (const glass of [false, true]) {
    await page.setContent(
      '<!doctype html><style>body{margin:0}i{position:absolute}</style><div id="scene" style="position:absolute;inset:0;overflow:hidden"></div>'
    );
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate(
      ({ shapes, scheme, on }) => {
        const scene = document.getElementById('scene');
        const box = (x, y, w, h, c) => {
          const e = document.createElement('i');
          e.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${c}`;
          scene.append(e);
        };
        const colours = ['rgb(230,41,56)', 'rgb(250,199,26)', 'rgb(26,158,92)', 'rgb(26,92,235)'];
        for (let r = 0; r < 30; r++)
          for (let c = 0; c < 20; c++)
            box(c * 20, r * 20, 20, 20, (r + c) % 2 ? colours[c % 4] : '#fff');
        for (let y = 0; y < 600; y += 40) box(0, y, 390, 1, '#000');
        if (on)
          for (const [x, y, width, height, radius] of shapes) {
            const made = glass.createLiveGlassFilter(document, {
              width,
              height,
              radius,
              scale: 3,
              scheme,
              fallback: scheme === 'light' ? [1, 1, 1] : [0.1, 0.1, 0.1],
            });
            const e = document.createElement('div');
            e.style.cssText = `position:absolute;left:${x - made.outset}px;top:${y - made.outset}px;width:${width + 2 * made.outset}px;height:${height + 2 * made.outset}px`;
            e.style.backdropFilter = made.filter;
            document.body.append(e);
          }
      },
      { shapes, scheme, on: glass }
    );
    await page.waitForTimeout(1500);
    const ours = await page.screenshot();
    const name = glass ? `regular-${scheme}-0` : 'scene';
    writeFileSync(join(out, `${name}-ours.png`), ours);
    const theirs = readFileSync(join(frames, `${name}.png`));
    const result = await page.evaluate(
      async ({ a, b, shapes }) => {
        const read = async (d) => {
          const i = new Image();
          i.src = 'data:image/png;base64,' + d;
          await i.decode();
          const c = document.createElement('canvas');
          c.width = 1170;
          c.height = 1800;
          const g = c.getContext('2d');
          g.drawImage(i, 0, 0);
          return g.getImageData(0, 0, 1170, 1800).data;
        };
        const [p, q] = [await read(a), await read(b)];
        const rms = (x0, y0, x1, y1) => {
          let s = 0,
            n = 0;
          for (let y = y0 * 3; y < y1 * 3; y++)
            for (let x = x0 * 3; x < x1 * 3; x++)
              for (let k = 0; k < 3; k++) {
                s += (p[4 * (y * 1170 + x) + k] - q[4 * (y * 1170 + x) + k]) ** 2;
                n++;
              }
          return +Math.sqrt(s / n).toFixed(1);
        };
        return {
          all: rms(0, 0, 390, 600),
          ...Object.fromEntries(
            shapes.map(([x, y, w, h]) => {
              const e = Math.min(20, h / 4);
              return [
                `${w}x${h}`,
                { box: rms(x, y, x + w, y + h), interior: rms(x + e, y + e, x + w - e, y + h - e) },
              ];
            })
          ),
        };
      },
      { a: ours.toString('base64'), b: theirs.toString('base64'), shapes }
    );
    console.log(name, JSON.stringify(result));
  }
await browser.close();
