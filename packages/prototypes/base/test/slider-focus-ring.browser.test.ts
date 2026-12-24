// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

let browser: Awaited<ReturnType<typeof launchBrowser>>;
let bundle: string;
beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `
        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import * as slider from '../src/slider';
        for (const part of Object.values(slider)) if (part?.setup) AdaptToWebComponent(part);
        window.mount = (prefix, props) => {
          const make = (role, value = {}) => {
            const element = document.createElement('base-slider-' + prefix + role);
            setElementProps(element, value);
            return element;
          };
          const root = make('root', props), track = make('track'), thumb = make('thumb');
          track.append(thumb);
          root.append(track);
          document.body.append(root);
          window.thumb = thumb;
        };`,
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  bundle = result.outputFiles[0].text;
  browser = await launchBrowser();
}, 60_000);
afterAll(async () => browser?.close());

it.each([
  ['', { defaultValue: 50 }],
  ['values-', { defaultValue: [50] }],
])('slider-%s a first pointer press gives no focus ring, Tab gives one', async (prefix, props) => {
  const page = await browser.newPage();
  await page.setContent(`<button id=before>before</button><style>
    [data-pui-prototype], body > :not(button, style) { display: block; }
    body > :not(button, style) { width: 300px; } body > :not(button, style) > * { display: block; position: relative; height: 20px; }
    body > :not(button, style) > * > * { display: block; position: absolute; left: 140px; width: 20px; height: 20px; }
  </style>`);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([name, value]) => (window as any).mount(name, value), [prefix, props]);
  const facts = () =>
    page.evaluate(() => {
      const { focused, focusVisible } = (window as any).thumb.getExposes();
      return {
        active: document.activeElement === (window as any).thumb,
        visible: focusVisible.get(),
        focused: focused?.get(),
      };
    });
  const box = (await (await page.evaluateHandle(() => (window as any).thumb))
    .asElement()!
    .boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  expect(await facts()).toMatchObject({ active: true, visible: false });
  await page.mouse.up();
  expect(await facts()).toMatchObject({ active: true, visible: false });
  await page.evaluate(() => document.getElementById('before')!.focus());
  await page.keyboard.press('Tab');
  expect(await facts()).toMatchObject({ active: true, visible: true });
  await page.close();
});
