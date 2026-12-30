// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

const pageContent = `<!doctype html><style>
  main { position:relative; width:360px; height:160px; overflow:hidden }
  canvas { position:absolute; width:100%; height:100% }
  liquid-glass-toggle { position:relative; display:inline-grid; place-items:center;
    width:100px; height:48px; border-radius:24px; margin:50px 30px; font:18px sans-serif }
  [data-pui-style~="bg-secondary"] { background:white }
  [data-pui-style~="text-secondary-foreground"] { color:black }
  [data-pui-style~="bg-primary"] { background:#0088ff }
  [data-pui-style~="text-primary-foreground"] { color:white }
</style><main><canvas></canvas><liquid-glass-toggle>Bold</liquid-glass-toggle><liquid-glass-toggle>Italic</liquid-glass-toggle></main>`;

it.each([
  ['Bold', 120],
  ['Italic', 120],
  ['Bold', 0],
  ['Italic', 0],
] as const)(
  'keeps the %s label, glass and touch light together through a %i ms click',
  async (name, delay) => {
    const { outputFiles } = await build({
      stdin: {
        resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
        loader: 'ts',
        contents: `import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
        import { createCanvasBackdropLease, createWebMaterialSink, createWebMaterialPreferences } from '@proto.ui/adapter-base/web-material';
        import toggle from './toggle';
        import { THEME } from './theme';
        const source = createCanvasBackdropLease(document.querySelector('main'), document.querySelector('canvas'));
        source.draw((ctx,w,h) => { ctx.fillStyle = '#ddd'; ctx.fillRect(0,0,w,h); });
        AdaptToWebComponent(toggle, {
          getProps: el => ({ defaultActive: el.textContent === 'Italic' }),
          createVisualSink: (host,effects) => createWebMaterialSink(host,effects,{
            source, preferences: createWebMaterialPreferences(window),
            palette: { current: () => ({ revision:1, scheme:'light', colors:THEME.light }), subscribe: () => () => {} }
          })
        });`,
      },
      bundle: true,
      write: false,
      target: 'es2022',
    });
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage();
      const errors: Error[] = [];
      page.on('pageerror', (error) => errors.push(error));
      await page.setContent(pageContent);
      await page.addScriptTag({ content: outputFiles[0]!.text });
      const button = page.getByText(name, { exact: true });
      await button.hover();
      const [frames] = await Promise.all([
        button.evaluate(async (root) => {
          const frames: {
            active: boolean;
            color: string;
            light: boolean;
            filled: boolean;
            quality: string | null;
          }[] = [];
          const deadline = performance.now() + 5000;
          let seenLight = false;
          // Only the selected glass is blue on this neutral backdrop. Keep the middle pixel of the
          // glass itself, independent of aria-pressed and the authored style tokens, and read
          // the pixels only after the sampling, so that no frame of the fade is skipped.
          const glass = document.createElement('canvas');
          glass.width = 1000;
          glass.height = 1;
          const middle = glass.getContext('2d')!;
          do {
            const css = getComputedStyle(root);
            const layer = root.querySelector<HTMLCanvasElement>(':scope > [data-pui-glass-layer]')!;
            const [x, y] = [layer.width >> 1, layer.height >> 1];
            middle.drawImage(layer, x, y, 1, 1, frames.length, 0, 1, 1);
            frames.push({
              active: root.getAttribute('aria-pressed') === 'true',
              color: css.color,
              light: root.hasAttribute('data-touch-light'),
              filled: getComputedStyle(root, '::after').backgroundImage.includes('linear-gradient'),
              quality: root.getAttribute('data-material-reason'),
            });
            if (root.hasAttribute('data-touch-light')) seenLight = true;
            else if (seenLight) break;
            await new Promise(requestAnimationFrame);
          } while (performance.now() < deadline && frames.length < glass.width);
          const ctx = document.createElement('canvas').getContext('2d')!;
          return frames.map(({ color, ...frame }, at) => {
            const [r, , b] = middle.getImageData(at, 0, 1, 1).data;
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
            return {
              ...frame,
              tinted: b! - r! > 100,
              white: ctx.getImageData(0, 0, 1, 1).data[0]! > 128,
            };
          });
        }),
        button.click({ delay }),
      ]);
      expect(errors).toEqual([]);
      const on = name === 'Bold';
      const wrong = frames.filter(
        (f) => f.white !== f.tinted || f.active !== f.tinted || (f.light && f.filled !== f.tinted)
      );
      console.info(
        name,
        frames.length,
        'frames, first changed frame (zero-based)',
        (['active', 'tinted', 'white'] as const).map((key) =>
          frames.findIndex((f) => f[key] === on)
        ),
        'mismatches',
        wrong.length,
        'wrong label',
        frames.filter((f) => f.white !== f.tinted).length,
        'wrong light',
        frames.filter((f) => f.light && f.filled !== f.tinted).length
      );
      expect(frames[0]!.active).toBe(!on);
      expect(frames.at(-1)).toMatchObject({ active: on, light: false });
      if (delay) expect(frames.some((f) => f.light && f.active !== on)).toBe(true);
      expect(frames.some((f) => f.light && f.active === on)).toBe(true);
      expect(new Set(frames.map((f) => f.quality))).toEqual(new Set(['rendered']));
      expect(wrong[0]).toBeUndefined();
    } finally {
      await browser.close();
    }
  },
  30000
);
