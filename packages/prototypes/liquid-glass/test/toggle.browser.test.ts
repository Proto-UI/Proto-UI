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
            image: string;
            light: boolean;
            filled: boolean;
            quality: string | null;
          }[] = [];
          const deadline = performance.now() + 5000;
          let seenLight = false;
          do {
            const css = getComputedStyle(root);
            frames.push({
              active: root.getAttribute('aria-pressed') === 'true',
              color: css.color,
              image: css.backgroundImage,
              light: root.hasAttribute('data-touch-light'),
              filled: getComputedStyle(root, '::after').backgroundImage.includes('linear-gradient'),
              quality: root.getAttribute('data-material-reason'),
            });
            if (root.hasAttribute('data-touch-light')) seenLight = true;
            else if (seenLight) break;
            await new Promise(requestAnimationFrame);
          } while (performance.now() < deadline);
          // Decode after sampling so that image decoding cannot skip a frame of the fade.
          const ctx = document.createElement('canvas').getContext('2d')!;
          // Only the selected glass is blue on this neutral backdrop. Inspect the actual
          // optical image, independent of aria-pressed and the authored style tokens.
          const tints = new Map<string, boolean>();
          for (const image of new Set(frames.map((frame) => frame.image))) {
            const picture = new Image();
            picture.src = /url\("(.*?)"\)/.exec(image)?.[1] ?? '';
            await picture.decode();
            ctx.drawImage(
              picture,
              Math.floor(picture.width / 2),
              Math.floor(picture.height / 2),
              1,
              1,
              0,
              0,
              1,
              1
            );
            const [r, , b] = ctx.getImageData(0, 0, 1, 1).data;
            tints.set(image, b! - r! > 100);
          }
          return frames.map(({ image, color, ...frame }) => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
            return {
              ...frame,
              tinted: tints.get(image),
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
