// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../apps/www/test/helpers/browser-harness';

let browser: Awaited<ReturnType<typeof launchBrowser>>;
let bundle: string;
beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `
        import * as React from 'react';
        import { createRoot } from 'react-dom/client';
        import { createReactAdapter } from '@proto.ui/adapter-react';
        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import * as slider from '@proto.ui/prototypes-base/slider';
        const adaptReact = createReactAdapter(React);
        const react = {};
        for (const part of Object.values(slider)) if (part?.setup) {
          AdaptToWebComponent(part);
          react[part.name] = adaptReact(part);
        }
        window.mount = async (host, prefix, props) => {
          const name = (role) => 'base-slider-' + prefix + role;
          if (host === 'react') {
            const container = document.createElement('main');
            document.body.append(container);
            const thumb = React.createRef();
            createRoot(container).render(
              React.createElement(react[name('root')], props,
                React.createElement(react[name('track')], null,
                  React.createElement(react[name('thumb')], { ref: thumb })))
            );
            while (!thumb.current?.getExposes().focusVisible) await new Promise(requestAnimationFrame);
            window.exposes = () => thumb.current.getExposes();
          } else {
            const make = (role, value = {}) => {
              const element = document.createElement(name(role));
              setElementProps(element, value);
              return element;
            };
            const root = make('root', props), track = make('track'), thumb = make('thumb');
            track.append(thumb);
            root.append(track);
            document.body.append(document.createElement('main'));
            document.querySelector('main').append(root);
            window.exposes = () => thumb.getExposes();
          }
          window.thumb = document.querySelector('[role=slider]');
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
  ['web component', '', { defaultValue: 50 }],
  ['web component', 'values-', { defaultValue: [50] }],
  ['react', '', { defaultValue: 50 }],
  ['react', 'values-', { defaultValue: [50] }],
])('%s slider-%s a first pointer press gives no focus ring, Tab gives one', async (...mounted) => {
  const page = await browser.newPage();
  await page.setContent(`<button id=before>before</button><style>
    main, main * { display: block; }
    main > * { width: 300px; } main > * > * { position: relative; height: 20px; }
    [role=slider] { position: absolute; left: 140px; width: 20px; height: 20px; }
  </style>`);
  await page.addScriptTag({ content: bundle });
  await page.evaluate((args) => (window as any).mount(...args), mounted);
  const facts = () =>
    page.evaluate(() => {
      const { focused, focusVisible } = (window as any).exposes();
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
