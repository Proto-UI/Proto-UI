// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

it.each([0, 1])(
  'keeps both glass shadows while dragging button %i across its neighbour',
  async (from) => {
    const { outputFiles } = await build({
      stdin: {
        resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
        loader: 'ts',
        contents: `import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
        import { createCanvasBackdropLease, createWebMaterialSink, createWebMaterialPreferences } from '@proto.ui/adapter-base/web-material';
        import button from './button';
        import { THEME } from './theme';
        const source = createCanvasBackdropLease(document.querySelector('main'), document.querySelector('canvas'));
        source.draw((ctx,w,h) => { ctx.fillStyle = '#ddd'; ctx.fillRect(0,0,w,h); });
        AdaptToWebComponent(button, {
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
      await page.setContent(`<!doctype html><style>
      main { position:relative; display:flex; align-items:center; justify-content:center; width:520px; height:240px; gap:10px }
      canvas { position:absolute; inset:0; width:100%; height:100% }
      liquid-glass-button { position:relative; display:grid; place-items:center; width:128px; height:54px; border-radius:27px; background:white }
    </style><main><canvas></canvas><liquid-glass-button>A</liquid-glass-button><liquid-glass-button>B</liquid-glass-button></main>`);
      await page.addScriptTag({ content: outputFiles[0]!.text });
      const buttons = page.locator('liquid-glass-button');
      await page.waitForFunction(
        () => document.querySelectorAll('[data-material-reason="rendered"]').length === 2
      );
      const trace = await page.evaluateHandle((index) => {
        const parts = Array.from(document.querySelectorAll('liquid-glass-button'));
        const origin = parts[index]!;
        const clicks = [0, 0];
        parts.forEach((p, i) =>
          p.addEventListener('click', (e) => {
            if (e instanceof CustomEvent) clicks[i] = clicks[i]! + 1;
          })
        );
        const missing: string[] = [];
        const release: number[] = [];
        let releasing = false;
        window.addEventListener(
          'pointerup',
          () => {
            releasing = true;
          },
          { once: true }
        );
        const sample = () => {
          for (const part of parts) {
            const css = getComputedStyle(part);
            if (
              part.getAttribute('data-material-quality') !== 'self-optical' ||
              css.boxShadow === 'none' ||
              css.backgroundImage === 'none'
            )
              missing.push(`${part.textContent} ${part.getAttribute('data-material-reason')}`);
          }
          if (releasing) release.push(origin.getBoundingClientRect().width);
          requestAnimationFrame(sample);
        };
        sample();
        return { clicks, missing, release };
      }, from);
      const start = buttons.nth(from);
      await start.hover();
      await page.mouse.down();
      await page.waitForFunction(
        () =>
          (document.querySelector('[data-touch-light]')?.getBoundingClientRect().width ?? 0) > 140
      );
      const target = (await buttons.nth(1 - from).boundingBox())!;
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
        steps: 12,
      });
      // 停留超过材质暂存上一帧的时间，确保没有用短暂的旧图掩盖回退。
      await page.waitForTimeout(450);
      expect(
        await buttons.evaluateAll((parts, i) => {
          const [a, b] = parts.map((p) => p.getBoundingClientRect());
          return [
            a!.right > b!.left,
            parts[i]!.hasAttribute('data-touch-light'),
            parts[1 - i]!.hasAttribute('data-touch-light'),
            getComputedStyle(parts[i]!).translate !== 'none',
          ];
        }, from)
      ).toEqual([true, true, false, true]);
      await page.mouse.up();
      const settled = () =>
        page.waitForFunction(
          () =>
            !document.querySelector('[data-touch-light]') &&
            Array.from(document.querySelectorAll('liquid-glass-button')).every(
              (part) =>
                getComputedStyle(part).scale === 'none' &&
                getComputedStyle(part).translate === 'none'
            )
        );
      await settled();
      const result = await trace.jsonValue();
      expect(result.missing).toEqual([]);
      expect(result.release.some((width) => width > 128 && width < 144)).toBe(true);
      expect(result.clicks).toEqual([0, 0]);
      await start.hover();
      await page.mouse.down();
      await page.mouse.move(30, 30, { steps: 10 });
      await page.mouse.up();
      await settled();
      expect(await trace.jsonValue()).toMatchObject({ clicks: [0, 0], missing: [] });
      await start.click();
      expect((await trace.jsonValue()).clicks).toEqual(from === 0 ? [1, 0] : [0, 1]);
      await settled();
      // 即使触点仍在，布局本身造成的重叠仍须走遮挡保护。
      await start.hover();
      await page.mouse.down();
      await page.waitForSelector('[data-touch-light]');
      await buttons.last().evaluate((part) => {
        (part as HTMLElement).style.marginLeft = '-16px';
      });
      await page.waitForSelector('[data-material-reason="source-overlapping-content"]');
      await page.mouse.up();
    } finally {
      await browser.close();
    }
  },
  30000
);
