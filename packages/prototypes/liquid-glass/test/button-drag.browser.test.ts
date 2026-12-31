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
      await page.setContent(`<!doctype html><html data-control-profile="coarse"><style>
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
            const glass = part.querySelector<HTMLCanvasElement>(':scope > [data-pui-glass-layer]');
            if (
              part.getAttribute('data-material-quality') !== 'self-optical' ||
              css.boxShadow === 'none' ||
              !glass ||
              glass.style.visibility === 'hidden' ||
              // An empty canvas has a size too.
              !glass.getContext('2d')!.getImageData(glass.width >> 1, glass.height >> 1, 1, 1)
                .data[3]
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
      // 即使触点仍在，布局本身造成的重叠也不能再用画布，改由浏览器取实景。
      await start.hover();
      await page.mouse.down();
      await page.waitForSelector('[data-touch-light]');
      await buttons.last().evaluate((part) => {
        (part as HTMLElement).style.marginLeft = '-16px';
      });
      await page.waitForSelector('[data-material-source="source-overlapping-content"]');
      await page.mouse.up();
    } finally {
      await browser.close();
    }
  },
  30000
);

it('keeps glass shadows intact when dragging across sibling text, SVG icons, opaque buttons, and different wrappers', async () => {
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
      });
      (document.querySelector('#opaqueBtn') as any).setProps({ material: 'opaque', variant: 'prominent' });`,
    },
    bundle: true,
    write: false,
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 480 } });
    await page.setContent(`<!doctype html><html data-control-profile="coarse"><style>
      main { position:relative; display:flex; align-items:center; justify-content:center; width:880px; height:240px }
      canvas { position:absolute; inset:0; width:100%; height:100%; z-index:0 }
      .row { position:relative; z-index:1; display:flex; align-items:center; gap:2px }
      .wrap { display:inline-flex }
      liquid-glass-button { display:inline-flex; align-items:center; justify-content:center; width:96px; height:48px; border-radius:24px; background:white; color:black; padding:0 2px; font:16px sans-serif; user-select:none }
      liquid-glass-button.icon { width:48px; padding:0 }
    </style><main><canvas></canvas><div class="row">
      <liquid-glass-button id="glassA">DragMe</liquid-glass-button>
      <liquid-glass-button id="textPeer">TextAtEdge</liquid-glass-button>
      <liquid-glass-button id="svgPeer" class="icon"><svg width="32" height="32" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg></liquid-glass-button>
      <liquid-glass-button id="opaqueBtn">OpaqueBtn</liquid-glass-button>
      <liquid-glass-button id="glassAfterOpaque">GlassAfter</liquid-glass-button>
      <div class="wrap"><liquid-glass-button id="wrapA">WrapA</liquid-glass-button></div>
      <div class="wrap"><liquid-glass-button id="wrapB">WrapB</liquid-glass-button></div>
    </div></main>`);
    await page.addScriptTag({ content: outputFiles[0]!.text });
    await page.waitForFunction(
      () => document.querySelectorAll('[data-material-reason="rendered"]').length === 6
    );
    const missing = await page.evaluateHandle(() => {
      const glassButtons = Array.from(
        document.querySelectorAll<HTMLElement>('liquid-glass-button:not(#opaqueBtn)')
      );
      const dropped: string[] = [];
      const sample = () => {
        for (const part of glassButtons) {
          const css = getComputedStyle(part);
          const glass = part.querySelector<HTMLCanvasElement>(':scope > [data-pui-glass-layer]');
          if (
            part.getAttribute('data-material-quality') !== 'self-optical' ||
            css.boxShadow === 'none' ||
            !glass ||
            glass.style.visibility === 'hidden' ||
            // An empty canvas has a size too.
            !glass.getContext('2d')!.getImageData(glass.width >> 1, glass.height >> 1, 1, 1).data[3]
          )
            dropped.push(`${part.id}:${part.getAttribute('data-material-reason')}`);
        }
        requestAnimationFrame(sample);
      };
      sample();
      return dropped;
    });

    const settled = () =>
      page.waitForFunction(
        () =>
          !document.querySelector('[data-touch-light]') &&
          Array.from(document.querySelectorAll('liquid-glass-button')).every(
            (part) =>
              getComputedStyle(part).scale === 'none' && getComputedStyle(part).translate === 'none'
          )
      );

    async function dragAcross(srcId: string, dstId: string, dir: 1 | -1) {
      const sb = (await page.locator(`#${srcId}`).boundingBox())!;
      const db = (await page.locator(`#${dstId}`).boundingBox())!;
      await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
      await page.mouse.down();
      await page.waitForFunction(
        (id) => document.querySelector(`#${id}`)?.hasAttribute('data-touch-light'),
        srcId
      );
      await page.mouse.move(db.x + db.width / 2 + dir * 200, db.y + db.height / 2, { steps: 12 });
      // Stay past the 250ms picture-hold window so genuine fallbacks cannot be masked.
      await page.waitForTimeout(420);
      const overlap = await page.evaluate(
        ([s, d]) => {
          const sr = document.querySelector(`#${s}`)!.getBoundingClientRect();
          const dr = document.querySelector(`#${d}`)!.getBoundingClientRect();
          return Math.min(sr.right, dr.right) - Math.max(sr.left, dr.left);
        },
        [srcId, dstId]
      );
      expect(overlap, `${srcId} -> ${dstId} must actually overlap`).toBeGreaterThan(8);
      await page.mouse.up();
      await settled();
    }

    // 1. Overlapping sibling text node
    await dragAcross('glassA', 'textPeer', 1);
    // 2. Overlapping sibling with child SVG icon (both directions)
    await dragAcross('textPeer', 'svgPeer', 1);
    await dragAcross('svgPeer', 'textPeer', -1);
    // 3. Overlapping opaque/prominent sibling button (both directions)
    await dragAcross('svgPeer', 'opaqueBtn', 1);
    await dragAcross('glassAfterOpaque', 'opaqueBtn', -1);
    await dragAcross('opaqueBtn', 'glassAfterOpaque', 1);
    // 4. Overlapping glass buttons inside different parent wrappers (both directions)
    await dragAcross('wrapA', 'wrapB', 1);
    await dragAcross('wrapB', 'wrapA', -1);

    expect(await missing.jsonValue()).toEqual([]);

    // Real layout overlap across wrappers still triggers source-overlapping-content, for the glass
    // that has the other one behind it.
    const wb = (await page.locator('#wrapA').boundingBox())!;
    await page.mouse.move(wb.x + wb.width / 2, wb.y + wb.height / 2);
    await page.mouse.down();
    await page.waitForSelector('#wrapA[data-touch-light]');
    await page.locator('#wrapB').evaluate((el) => {
      (el as HTMLElement).parentElement!.style.marginLeft = '-16px';
    });
    await page.waitForSelector('#wrapB[data-material-source="source-overlapping-content"]');
    expect(await page.locator('#wrapA').getAttribute('data-material-reason')).toBe('rendered');
    await page.mouse.up();
  } finally {
    await browser.close();
  }
}, 45000);
