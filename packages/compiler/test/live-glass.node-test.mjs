/** One compiled part with the live glass provider, on a page of ordinary elements, on each Web target. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters } from './fixtures/input-consumer.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = path.join(compiler, '../../');
const require = createRequire(import.meta.url);
const provider = path.join(repoRoot, 'packages/adapters/base/src/material/live-glass.ts');

/** `mount(props)` renders the part into `#app`, and again after each change. */
const mounts = {
  react: `import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom'; import { createElement } from 'react';
    let root; window.mount = (props) => { root ??= createRoot(document.getElementById('app')); flushSync(() => root.render(createElement(Part, props))); };
    window.unmount = () => root.unmount();`,
  vue3: `import { createApp, h, reactive, nextTick, shallowReactive } from 'vue';
    let state, app; window.mount = (props) => { if (state) Object.assign(state, props); else { state = shallowReactive({ ...props }); app = createApp({ render: () => h(Part, { ...state }) }); app.mount('#app'); } return nextTick(); };
    window.unmount = () => app.unmount();`,
  vue2: `import Vue from 'vue';
    let vm; window.mount = (props) => { const { onSample, ...rest } = props; if (vm) vm.box = Object.freeze({ props: rest, onSample }); else { vm = new Vue({ data: { box: Object.freeze({ props: rest, onSample }) }, render(h) { return h(Part, { props: this.box.props, on: { sample: this.box.onSample } }); } }); const spot = document.createElement('div'); document.getElementById('app').append(spot); vm.$mount(spot); } return Vue.nextTick(); };
    window.unmount = () => { vm.$destroy(); vm.$el.remove(); };`,
  'web-components': `let part; window.mount = ({ onSample, ...props }) => { if (!part) { part = document.createElement('x-glass'); part.addEventListener('sample', (event) => onSample(event.detail)); } Object.assign(part, props); if (!part.isConnected) document.getElementById('app').append(part); };
    window.unmount = () => part.remove();`,
};

const page = `<!doctype html><html lang="en"><style>
  body { margin: 0; font: 17px/1.5 Georgia, serif; color: #1c1c1e; background: #fff }
  article { width: 420px; padding: 20px } h1 { margin: 0 0 8px; font-size: 30px; color: #b3261e }
  .band { height: 110px; border-radius: 12px; background: linear-gradient(120deg, #0b57d0, #7b2ff7 40%, #ff6d00 75%, #ffd600) }
  #parent { position: absolute; left: 90px; top: 110px }
  .glass-card { display: block; box-sizing: border-box; width: 260px; height: 130px; border-radius: 26px; padding: 50px 0; text-align: center; font: 600 20px/30px system-ui, sans-serif; background-color: rgb(255, 255, 255); color: rgb(0, 0, 0) }
  </style><article><h1>An ordinary page</h1><p>These lines are plain text in the document. The glass above them bends, blurs and colours whatever lies there, and nothing on this page knows about it.</p><div class="band"></div><p>More text follows below the coloured band, so that the lower edge of the glass has something to bend as well.</p></article>
  <div id="parent"><div id="app"></div></div></html>`;

test('a compiled part shows live glass on every Web target', async (t) => {
  const fileName = fileURLToPath(
    new URL('./fixtures/live-glass/card.proto.ts.txt', import.meta.url)
  );
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    project: fileURLToPath(new URL('./fixtures/live-glass/tsconfig.json', import.meta.url)),
  });
  const compiled = produceComponentIR(program, {
    fileName,
    exportName: 'GlassCard',
    publicName: 'GlassCard',
  });
  assert.equal(compiled.status, 'produced', JSON.stringify(compiled.diagnostics));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  for (const [host, emit] of Object.entries(emitters))
    await t.test(host, async () => {
      const register =
        host === 'web-components'
          ? `customElements.get('x-glass') || customElements.define('x-glass', class extends Part {});`
          : '';
      const { outputFiles } = await build({
        stdin: {
          contents: `import * as made from 'made:part'; import { createLiveGlassProvider } from ${JSON.stringify(provider)};
            const Part = made.GlassCard ?? made.default; ${register} window.createLiveGlassProvider = createLiveGlassProvider; ${mounts[host]}`,
          resolveDir: compiler,
        },
        bundle: true,
        write: false,
        jsx: 'automatic',
        alias: host === 'vue2' ? { vue: path.dirname(require.resolve('vue2/package.json')) } : {},
        define: { 'process.env.NODE_ENV': '"production"' },
        plugins: [
          {
            name: 'made',
            setup(on) {
              on.onResolve({ filter: /^made:/ }, () => ({ path: 'part', namespace: 'made' }));
              on.onLoad({ filter: /.*/, namespace: 'made' }, () => ({
                contents: emit(compiled.component),
                loader: 'tsx',
                resolveDir: compiler,
              }));
            },
          },
        ],
      });
      const tab = await browser.newPage({
        viewport: { width: 460, height: 420 },
        deviceScaleFactor: 2,
      });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.stack ?? error.message));
      try {
        await tab.setContent(page);
        await tab.addScriptTag({ content: outputFiles[0].text });
        const show = (props) =>
          tab.evaluate(async (next) => {
            window.samples ??= [];
            window.provider ??= createLiveGlassProvider({
              window,
              scheme: () => window.scheme,
              subscribeScheme(invalidate) {
                window.turn = invalidate;
                return () => {};
              },
            });
            await mount({
              label: 'Glass',
              ...next,
              materialProvider: window.provider,
              onSample: (value) => window.samples.push(value),
            });
          }, props);
        const settle = () => tab.waitForTimeout(400);
        const last = () => tab.evaluate(() => samples.at(-1));
        /** Mean and spread of the pixels left of the label, inside the glass. */
        const inside = async () => {
          const shot = await tab.screenshot();
          return tab.evaluate(async (data) => {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            await image.decode();
            const canvas = document.createElement('canvas');
            [canvas.width, canvas.height] = [image.width, image.height];
            const context = canvas.getContext('2d');
            context.drawImage(image, 0, 0);
            const pixels = context.getImageData(2 * 120, 2 * 130, 60, 160).data;
            const seen = new Set();
            for (let i = 0; i < pixels.length; i += 4) seen.add(pixels.slice(i, i + 3).join());
            return { colours: seen.size, first: [...pixels.slice(0, 3)] };
          }, shot.toString('base64'));
        };

        // Without a scheme the part stays opaque, and the report names what is missing.
        await show({ material: 'glass' });
        await settle();
        assert.deepEqual((await last()).diagnostics, ['scheme-missing']);
        assert.deepEqual(await inside(), { colours: 1, first: [255, 255, 255] });

        await tab.evaluate(() => {
          window.scheme = 'light';
          window.turn();
        });
        await settle();
        const sample = await last();
        assert.equal(sample.decision, 'eligible', JSON.stringify(sample));
        assert.equal(sample.selectedProfile.value, 'live-glass-provisional');
        assert.ok((await inside()).colours > 50, 'the page shows through the glass');
        if (process.env.LIVE_GLASS_SHOTS)
          writeFileSync(
            path.join(process.env.LIVE_GLASS_SHOTS, `page-${host}.png`),
            await tab.screenshot()
          );

        // An ancestor that fades takes the backdrop away: the plate appears, not a hole.
        await tab.evaluate(() => (document.getElementById('parent').style.opacity = '0.99'));
        await settle();
        const faded = await inside();
        assert.ok(
          faded.colours < 8 && faded.first.every((channel) => channel > 240),
          JSON.stringify(faded)
        );
        await tab.evaluate(() => (document.getElementById('parent').style.opacity = ''));

        await show({ material: 'opaque' });
        await settle();
        assert.deepEqual(await inside(), { colours: 1, first: [255, 255, 255] });
        await show({ material: 'glass' });
        await settle();
        assert.ok((await inside()).colours > 50);
        await tab.evaluate(() => unmount());
        assert.equal(await tab.evaluate(() => document.adoptedStyleSheets.length), 0);
        assert.deepEqual(errors, []);
      } finally {
        await tab.close();
      }
    });
});
