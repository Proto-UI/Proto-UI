// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

async function buildBundle() {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
      loader: 'ts',
      contents: `import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
      import { registerWebPortalDestination } from '@proto.ui/adapter-base';
      import { createCanvasBackdropLease, createWebMaterialSink, createWebMaterialPreferences } from '@proto.ui/adapter-base/web-material';
      import { inspectGlassProgram } from '../../../adapters/base/src/material/glass-program';
      import popoverRoot, { popoverTrigger, popoverContent, popoverTitle, popoverDescription } from './popover';
      import { THEME } from './theme';
      (window as any).__mountPopoverScene = (scene: HTMLElement, canvas: HTMLCanvasElement, overlay: HTMLElement) => {
        registerWebPortalDestination(scene, overlay);
        const source = createCanvasBackdropLease(scene, canvas);
        const draw = () => source.draw((ctx, w, h) => {
          const grad = ctx.createLinearGradient(0, 0, w, h);
          grad.addColorStop(0, '#5ba4e6');
          grad.addColorStop(0.5, '#d58fd6');
          grad.addColorStop(1, '#f4b97c');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#1d3557';
          ctx.fillRect(w * 0.25, h * 0.2, w * 0.5, h * 0.6);
        });
        draw();
        const opts = {
          createVisualSink: (host: HTMLElement, effects: any) => createWebMaterialSink(host, effects, {
            source,
            preferences: createWebMaterialPreferences(window),
            palette: { current: () => ({ revision: 1, scheme: 'light', colors: THEME.light }), subscribe: () => () => {} },
          }),
        };
        if (!customElements.get('liquid-glass-popover-root')) AdaptToWebComponent(popoverRoot, opts);
        if (!customElements.get('liquid-glass-popover-trigger')) AdaptToWebComponent(popoverTrigger, opts);
        if (!customElements.get('liquid-glass-popover-content')) AdaptToWebComponent(popoverContent, opts);
        if (!customElements.get('liquid-glass-popover-title')) AdaptToWebComponent(popoverTitle, opts);
        if (!customElements.get('liquid-glass-popover-description')) AdaptToWebComponent(popoverDescription, opts);
        (window as any).__inspectGlass = () => inspectGlassProgram(document);
        (window as any).__redraw = draw;
      };`,
    },
    bundle: true,
    write: false,
    target: 'es2022',
  });
  return outputFiles[0]!.text;
}

it('draws Popover glass at most once per frame while the panel grows and keeps translucency when overflowing canvas edges', async () => {
  const script = await buildBundle();
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({
      viewport: { width: 960, height: 700 },
      reducedMotion: 'no-preference',
    });
    const page = await context.newPage();
    await page.setContent(`<!doctype html><html data-control-profile="coarse"><style>
      body { margin: 0; background: #fff }
      main { position: relative; margin: 140px auto 0; width: 460px; height: 340px; padding: 28px; box-sizing: border-box; display: flex; justify-content: center; align-items: flex-start }
      canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 0 }
      #overlay { position: relative; z-index: 2; height: 0 }
      liquid-glass-popover-trigger { position: relative; z-index: 1; display: inline-flex; align-items: center; justify-content: center; width: 132px; height: 48px; border-radius: 24px; background: white; color: black }
      liquid-glass-popover-content { box-sizing: border-box; width: 300px; height: 220px; border-radius: 34px; padding: 16px; background: white; color: black; transform-origin: var(--proto-ui-transform-origin) }
    </style><main><canvas></canvas><liquid-glass-popover-root><liquid-glass-popover-trigger>Open</liquid-glass-popover-trigger><liquid-glass-popover-content><liquid-glass-popover-title>Dimensions</liquid-glass-popover-title><liquid-glass-popover-description>Translucent glass content</liquid-glass-popover-description></liquid-glass-popover-content></liquid-glass-popover-root><div id="overlay"></div></main>`);
    await page.addScriptTag({ content: script });
    await page.evaluate(() =>
      (window as any).__mountPopoverScene(
        document.querySelector('main'),
        document.querySelector('canvas'),
        document.querySelector('#overlay')
      )
    );
    await page.waitForFunction(
      () =>
        document
          .querySelector('liquid-glass-popover-trigger')
          ?.getAttribute('data-material-reason') === 'rendered'
    );

    const readGlass = () =>
      page.evaluate(() => {
        const host = document.querySelector<HTMLElement>('liquid-glass-popover-content')!;
        const c = host.querySelector<HTMLCanvasElement>(':scope > [data-pui-glass-layer]');
        if (!c?.width) return { painted: 0, distinctColors: 0 };
        const ctx = c.getContext('2d')!;
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        const colors = new Set<string>();
        let painted = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3]! > 0) {
            painted++;
            colors.add(`${data[i] >> 2},${data[i + 1] >> 2},${data[i + 2] >> 2}`);
          }
        }
        return { painted, distinctColors: colors.size };
      });

    // 首次挂载可能直接显示目标尺寸。先完成一次开合，再验证实际弹簧经过的缩放值。
    const trigger = page.locator('liquid-glass-popover-trigger');
    const content = page.locator('liquid-glass-popover-content');
    await trigger.click();
    await content.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await content.waitFor({ state: 'hidden' });
    const beforeOpen = await page.evaluate(() => (window as any).__inspectGlass().paints as number);
    const scales = await page.evaluateHandle(() => {
      const values = new Set<number>();
      (window as any).__frames = 0;
      const count = () => {
        (window as any).__frames++;
        requestAnimationFrame(count);
      };
      count();
      const sample = () => {
        const panel = document.querySelector('liquid-glass-popover-content');
        const scale = panel ? Number(getComputedStyle(panel).scale) : 0;
        if (scale > 0 && scale !== 1) values.add(scale);
        if (values.size < 3) requestAnimationFrame(sample);
      };
      sample();
      return values;
    });
    await trigger.click();
    await page.waitForFunction((values) => values.size >= 3, scales);
    await page.waitForFunction(() => {
      const panel = document.querySelector('liquid-glass-popover-content');
      return panel && ['none', '1'].includes(getComputedStyle(panel).scale);
    });
    const afterOpen = await page.evaluate(() => {
      const host = document.querySelector<HTMLElement>('liquid-glass-popover-content')!;
      return {
        paints: (window as any).__inspectGlass().paints as number,
        frames: (window as any).__frames as number,
        quality: host.dataset.materialQuality,
        reason: host.dataset.materialReason,
        arrow: {
          border: host.style.borderTopWidth,
          margin: host.style.marginTop,
          parts: host.querySelectorAll('[data-pui-arrow]').length,
          shadow:
            getComputedStyle(host).boxShadow.replace(
              /rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(, )?/g,
              ''
            ) || 'none',
        },
      };
    });
    expect(afterOpen.quality).toBe('self-optical');
    expect(afterOpen.reason).toBe('rendered');
    // The glass reaches to the tip of the arrow, and no second element draws one.
    expect(afterOpen.arrow).toEqual({ border: '13px', margin: '-13px', parts: 0, shadow: 'none' });
    // 面板的高度随弹簧增长，所以每帧最多画一次，另外允许首次定位和材质变更触发重绘。
    expect(afterOpen.paints - beforeOpen).toBeLessThanOrEqual(afterOpen.frames + 4);
    // 停下之后不再重绘。
    await page.waitForTimeout(300);
    const atRest = await page.evaluate(() => (window as any).__inspectGlass().paints as number);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as any).__inspectGlass().paints)).toBe(atRest);
    const decoded = await readGlass();
    expect(decoded.painted).toBeGreaterThan(1000);
    expect(decoded.distinctColors).toBeGreaterThan(12);

    // 收起时同样每帧最多画一次。
    const beforeClose = atRest;
    await page.evaluate(() => ((window as any).__frames = 0));
    await page.keyboard.press('Escape');
    await content.waitFor({ state: 'hidden' });
    const afterClose = await page.evaluate(() => ({
      paints: (window as any).__inspectGlass().paints as number,
      frames: (window as any).__frames as number,
    }));
    expect(afterClose.paints - beforeClose).toBeLessThanOrEqual(afterClose.frames + 2);

    // 完整画布边缘的左右对齐和上方翻转都继续使用自绘玻璃。
    for (const scenario of [
      { name: 'left', justifyContent: 'flex-start', marginTop: '140px' },
      { name: 'right', justifyContent: 'flex-end', marginTop: '140px' },
      { name: 'top-flip', justifyContent: 'center', marginTop: '540px' },
    ]) {
      await page.evaluate(({ justifyContent, marginTop }) => {
        Object.assign(document.querySelector<HTMLElement>('main')!.style, {
          justifyContent,
          marginTop,
        });
        (window as any).__redraw();
      }, scenario);
      await trigger.click();
      await page.waitForTimeout(450);
      const state = await page.evaluate(() => {
        const host = document.querySelector<HTMLElement>('liquid-glass-popover-content')!;
        const rect = host.getBoundingClientRect();
        const canvas = document.querySelector('canvas')!.getBoundingClientRect();
        return {
          quality: host.dataset.materialQuality,
          reason: host.dataset.materialReason,
          extendsLeft: canvas.left - rect.left,
          extendsRight: rect.right - canvas.right,
          extendsTop: canvas.top - rect.top,
        };
      });
      if (scenario.name === 'left') expect(state.extendsLeft).toBeGreaterThan(20);
      if (scenario.name === 'right') expect(state.extendsRight).toBeGreaterThan(20);
      if (scenario.name === 'top-flip') expect(state.extendsTop).toBeGreaterThan(20);
      expect(state.quality, scenario.name).toBe('self-optical');
      expect(state.reason, scenario.name).toBe('rendered');
      const overflowPixels = await readGlass();
      expect(overflowPixels.painted, scenario.name).toBeGreaterThan(1000);
      expect(overflowPixels.distinctColors, scenario.name).toBeGreaterThan(12);

      // 画布没有覆盖场景时改由浏览器取实景，恢复后回到画布。
      if (scenario.name === 'left') {
        await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('canvas')!;
          canvas.style.height = '120px';
          (window as any).__redraw();
        });
        await page.waitForFunction(
          () =>
            document
              .querySelector('liquid-glass-popover-content')
              ?.getAttribute('data-material-source') === 'source-bounds-unavailable'
        );
        await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('canvas')!;
          canvas.style.height = '100%';
          (window as any).__redraw();
        });
        await page.waitForFunction(
          () =>
            document
              .querySelector('liquid-glass-popover-content')
              ?.getAttribute('data-material-source') === 'visible-app-canvas'
        );
      }

      await page.keyboard.press('Escape');
      await content.waitFor({ state: 'hidden' });
    }
    await context.close();
  } finally {
    await browser.close();
  }
}, 45000);
