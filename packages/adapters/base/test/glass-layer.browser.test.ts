// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

it('keeps the layer under all content, at the outside of the border and through new content', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-layer.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><style>
      #part { position: relative; isolation: isolate; width: 120px; height: 60px; border: 3px solid transparent; border-left-width: 9px; border-bottom-width: 0 }
      #part i { position: absolute; z-index: -1; left: 0; top: 0; width: 20px; height: 20px; background: rgb(0 0 255) }
      .scroll { overflow: auto; height: 40px } .scroll p { height: 90px }
    </style><div id=part><i></i></div><div class=scroll><p></p></div><div class=scroll style="border:1px solid"></div>
    <div class=scroll id=fits></div><input>`);
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const seen = await page.evaluate(async () => {
      const { canHoldGlassLayer, createGlassLayer, isGlassLayer } = (window as any).glass;
      const part = document.querySelector<HTMLElement>('#part')!;
      const layer = createGlassLayer(part);
      const red = document.createElement('canvas');
      [red.width, red.height] = [120, 60];
      const context = red.getContext('2d')!;
      context.fillStyle = 'rgb(255 0 0)';
      context.fillRect(0, 0, 120, 60);
      layer.draw(red);
      layer.show(getComputedStyle(part), '1');
      const [own, shown] = [part, layer.canvas].map((node) =>
        node.getBoundingClientRect().toJSON()
      );
      // As a framework that sets a label does.
      part.textContent = 'New label';
      const gone = !layer.canvas.isConnected;
      await Promise.resolve();
      const back = layer.canvas.parentNode === part;
      part.innerHTML = '<i></i>';
      await Promise.resolve();
      const can = [...document.querySelectorAll<HTMLElement>('.scroll, input')].map((host) =>
        canHoldGlassLayer(host, getComputedStyle(host))
      );
      // What the author wrote stays; what the layer lent goes.
      const given = document.createElement('div');
      given.style.cssText = 'position: relative; width: 9px; height: 9px';
      document.body.append(given);
      const other = createGlassLayer(given);
      other.show(getComputedStyle(given), '1');
      const lent = given.style.cssText;
      other.canvas.remove();
      other.remove();
      const after = [lent.includes('isolate'), given.style.position, given.style.isolation];
      const kind = (style: string, shadow?: string) => {
        const host = document.createElement('div');
        host.style.cssText = style;
        if (shadow !== undefined) host.attachShadow({ mode: 'open' }).innerHTML = shadow;
        document.body.append(host);
        return host;
      };
      const kinds = [
        kind('border: 2px solid red'),
        kind('border: 2px solid transparent'),
        kind('', '<b></b>'),
        kind('', '<slot></slot>'),
      ].map((host) => canHoldGlassLayer(host, getComputedStyle(host)));
      return { kinds, after, own, shown, gone, back, can, mine: isGlassLayer(layer.canvas) };
    });
    expect(seen.shown).toEqual(seen.own);
    expect(seen.after).toEqual([true, 'relative', '']);
    expect([seen.gone, seen.back, seen.mine]).toEqual([true, true, true]);
    // Draws a border, shows no children, shows them.
    expect(seen.kinds).toEqual([false, true, false, true]);
    // Scrolls now, cuts inside its border, only could scroll, takes no children.
    expect(seen.can).toEqual([false, false, true, false]);
    const shot = (await page.locator('#part').screenshot()).toString('base64');
    const pixels = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = document.createElement('canvas').getContext('2d')!;
      context.drawImage(image, 0, 0);
      return [1, 10, 60].map((x) => [...context.getImageData(x, 10, 1, 1).data.slice(0, 3)]);
    }, shot);
    expect(pixels).toEqual([
      [255, 0, 0],
      [0, 0, 255],
      [255, 0, 0],
    ]);
  } finally {
    await browser.close();
  }
}, 120_000);
