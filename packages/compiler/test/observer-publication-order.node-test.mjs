import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { flutterTransactionProbe } from './fixtures/flutter-segment-programs.ts';
import { lowerReference } from './reference/lower.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const targets = {
  react: emitReact,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
};
const mounts = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(callbacks) {
      const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host);
      flushSync(() => root.render(createElement(FlutterTransactionProbe, { ref, ...callbacks })));
      return { handle: ref.current, dispose() { flushSync(() => root.unmount()); host.remove(); } };
    }`,
  vue3: `import { createApp, h, ref } from 'vue';
    function mount(callbacks) {
      const host = document.body.appendChild(document.createElement('main')), handle = ref();
      const app = createApp({ render: () => h(FlutterTransactionProbe, { ref: handle, ...callbacks }) });
      app.mount(host);
      return { handle: handle.value, dispose() { app.unmount(); host.remove(); } };
    }`,
  vue2: `import Vue from 'vue';
    function mount(callbacks) {
      const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ render: h => h(FlutterTransactionProbe, {
        ref: 'probe', on: { first: callbacks.onFirst, second: callbacks.onSecond, watched: callbacks.onWatched },
      }) }).$mount();
      host.append(vm.$el);
      return { handle: vm.$refs.probe.handle, dispose() { vm.$destroy(); host.remove(); } };
    }`,
  'web-components': `customElements.define('observer-order-probe', FlutterTransactionProbe);
    function mount(callbacks) {
      const element = new FlutterTransactionProbe();
      for (const name of ['first', 'second', 'watched'])
        element.addEventListener(name, event => callbacks['on' + name[0].toUpperCase() + name.slice(1)](event.detail));
      document.body.append(element);
      return { handle: element, dispose() { element.remove(); } };
    }`,
};

const client = `import { FlutterTransactionProbe } from 'generated:ObserverOrder';
  window.observePublicationOrder = () => {
    const trace = [];
    let handle;
    const instance = mount({
      onFirst(value) {
        trace.push(['first', value, handle.left, handle.right, handle.marker]);
        const invocation = handle.mark();
        if (invocation.status !== 'queued') throw new Error('Signal reentry bypassed the active segment.');
      },
      onSecond(value) { trace.push(['second', value, handle.left, handle.right, handle.marker]); },
      onWatched(value) { trace.push(['watched', value, handle.observed, handle.marker]); },
    });
    handle = instance.handle;
    try {
      const returned = handle.run(1, false);
      return { trace, returned, final: [handle.left, handle.right, handle.observed, handle.marker] };
    } finally { instance.dispose(); }
  };
`;

function referenceOrder() {
  const trace = [];
  let handle;
  const instance = lowerReference(flutterTransactionProbe())({
    listeners: {
      first(value) {
        trace.push(['first', value, handle.left, handle.right, handle.marker]);
        assert.equal(handle.mark().status, 'queued');
      },
      second(value) {
        trace.push(['second', value, handle.left, handle.right, handle.marker]);
      },
      watched(value) {
        trace.push(['watched', value, handle.observed, handle.marker]);
      },
    },
  });
  handle = instance.handle;
  try {
    const returned = handle.run(1, false);
    return { trace, returned, final: [handle.left, handle.right, handle.observed, handle.marker] };
  } finally {
    instance.dispose();
  }
}

test('publication reserves observer order before effect-triggered reentry across Web hosts', async (t) => {
  const reference = referenceOrder();
  assert.deepEqual(reference, {
    trace: [
      ['first', 1, 1, 2, 0],
      ['second', 3, 1, 2, 0],
      ['watched', 3, 1, 0],
    ],
    returned: { status: 'committed', value: 3 },
    final: [1, 2, 1, 7],
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(targets)) {
    await t.test(target, async () => {
      const generated = emit(flutterTransactionProbe());
      const bundle = await build({
        stdin: { contents: mounts[target] + client, resolveDir: compiler },
        bundle: true,
        write: false,
        define: {
          'process.env.NODE_ENV': '"production"',
          __VUE_OPTIONS_API__: 'true',
          __VUE_PROD_DEVTOOLS__: 'false',
        },
        ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
        plugins: [
          {
            name: 'observer-order-source',
            setup(builder) {
              builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
                path,
                namespace: 'observer-order',
              }));
              builder.onLoad({ filter: /.*/, namespace: 'observer-order' }, () => ({
                contents: generated,
                loader: 'ts',
                resolveDir: compiler,
              }));
            },
          },
        ],
      });
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        // TRANSACTIONS reserves observers with the atomic publication. REENTRY delays both
        // that notification and the signal listener's later action until all effects finish.
        assert.deepEqual(await page.evaluate(() => window.observePublicationOrder()), reference);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
  }
});
