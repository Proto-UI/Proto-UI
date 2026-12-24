// A Card puts `flex` and `gap` on its root, so the root has to be the parent of its children. The
// runtime Adapters and the compiled components must lay the same Card out alike.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const resolveDir = path.join(repoRoot, 'packages/compiler');
const emitters = { react: emitReact, vue: emitVue3, wc: emitWebComponents };

async function measure(browser, library) {
  const fileName = path.join(repoRoot, `packages/prototypes/${library}/src/card/root.proto.ts`);
  const project = path.join(repoRoot, 'tsconfig.json');
  const program = createProtoProgram({ rootNames: [fileName], project });
  const { component } = produceComponentIR(program, { fileName, publicName: 'Card' });
  const bundle = await build({
    absWorkingDir: repoRoot,
    tsconfig: project,
    stdin: {
      contents: `
        import * as React from 'react';
        import { createRoot } from 'react-dom/client';
        import * as Vue from 'vue';
        import { createReactAdapter } from './packages/adapters/react/src/index.ts';
        import { createVueAdapter } from './packages/adapters/vue/src/index.ts';
        import { AdaptToWebComponent } from './packages/adapters/web-component/src/index.ts';
        import proto from ${JSON.stringify(fileName)};
        import { Card as ReactCard } from 'compiled:react';
        import { Card as VueCard } from 'compiled:vue';
        import { Card as WcCard } from 'compiled:wc';
        const mountReact = (Card) => (at) =>
          createRoot(at).render(
            React.createElement(Card, null, React.createElement('p'), React.createElement('p'))
          );
        const mountVue = (Card) => (at) =>
          Vue.createApp(() => Vue.h(Card, null, () => [Vue.h('p'), Vue.h('p')])).mount(at);
        const mountTag = (tag) => (at) => {
          at.innerHTML = '<' + tag + '><p></p><p></p></' + tag + '>';
        };
        AdaptToWebComponent(proto);
        customElements.define('compiled-card', WcCard);
        Object.assign(window, {
          mounts: {
            'runtime react': mountReact(createReactAdapter(React)(proto)),
            'runtime vue': mountVue(createVueAdapter(Vue)(proto)),
            'runtime wc': mountTag(proto.name),
            'compiled react': mountReact(ReactCard),
            'compiled vue': mountVue(VueCard),
            'compiled wc': mountTag('compiled-card'),
          },
        });`,
      resolveDir: repoRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    plugins: [
      {
        name: 'card',
        setup(builder) {
          builder.onResolve({ filter: /^compiled:/ }, ({ path: id }) => ({
            path: id.slice('compiled:'.length),
            namespace: 'compiled',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'compiled' }, ({ path: target }) => ({
            contents: emitters[target](component),
            loader: 'ts',
            resolveDir,
          }));
          builder.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, ({ path: id }) => ({
            path: require.resolve(id),
          }));
          builder.onResolve({ filter: /^vue$/ }, () => ({
            path: path.join(
              path.dirname(require.resolve('vue/package.json')),
              'dist/vue.runtime.esm-bundler.js'
            ),
          }));
        },
      },
    ],
  });
  const page = await browser.newPage();
  try {
    await page.setContent(`<style>
      :is(.flex, [data-pui-style~='flex']) { display: flex }
      :is(.flex-col, [data-pui-style~='flex-col']) { flex-direction: column }
      :is(.gap-6, [data-pui-style~='gap-6']) { gap: 24px }
      p { margin: 0; height: 20px }
    </style>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    return await page.evaluate(async () => {
      const layout = {};
      for (const [name, mount] of Object.entries(window.mounts)) {
        const at = document.body.appendChild(document.createElement('section'));
        mount(at);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const [first, second] = [...at.querySelectorAll('p')].map((p) => p.getBoundingClientRect());
        layout[name] = {
          gap: second.top - first.bottom,
          fills: first.width === at.getBoundingClientRect().width,
        };
      }
      return layout;
    });
  } finally {
    await page.close();
  }
}

test('Chromium lays a Card out alike on the runtime Adapters and in compiled components', async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PUI_CHROMIUM_EXECUTABLE,
    args: ['--no-sandbox'],
  });
  try {
    for (const library of ['brutalist', 'shadcn'])
      assert.deepEqual(
        await measure(browser, library),
        Object.fromEntries(
          ['runtime', 'compiled'].flatMap((kind) =>
            ['react', 'vue', 'wc'].map((host) => [`${kind} ${host}`, { gap: 24, fills: true }])
          )
        ),
        library
      );
  } finally {
    await browser.close();
  }
});
