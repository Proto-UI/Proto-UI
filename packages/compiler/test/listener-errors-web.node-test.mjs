import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(new URL('./fixtures/listener-errors.proto.ts', import.meta.url));
const source = `import { definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'listener-errors', setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const first = def.expose.event<number>('first'), second = def.expose.event<number>('second');
    const increment = def.action('increment', (run, amount: number) => {
      run.set(count, run.get(count) + amount);
      return run.get(count);
    });
    const announce = def.action('announce', (run, amount: number) => {
      const before = run.get(count);
      run.set(count, before + amount);
      run.emit(first, before);
      run.emit(second, run.get(count));
      return run.get(count);
    });
    def.expose.state('current', count);
    def.expose.action('increment', increment); def.expose.action('announce', announce);
    return view => view.el('span', {}, []);
  } });`;

const mount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(onFirst, onSecond, hostErrors) {
      const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host);
      flushSync(() => root.render(createElement(ListenerErrors, { ref, onFirst, onSecond })));
      return { handle: ref.current, dispose() { flushSync(() => root.unmount()); host.remove(); } };
    }`,
  vue3: `import { createApp, h, ref } from 'vue';
    function mount(onFirst, onSecond, hostErrors) {
      const host = document.body.appendChild(document.createElement('main')), handle = ref();
      const app = createApp({ render: () => h(ListenerErrors, { ref: handle, onFirst, onSecond }) });
      app.config.errorHandler = error => {
        if (error.message !== 'listener exploded') throw error;
        hostErrors.push(error.message);
      };
      app.mount(host);
      return { handle: handle.value, dispose() { app.unmount(); host.remove(); } };
    }`,
  vue2: `import Vue from 'vue';
    function mount(onFirst, onSecond, hostErrors) {
      const previous = Vue.config.errorHandler;
      Vue.config.errorHandler = error => {
        if (error.message !== 'listener exploded') throw error;
        hostErrors.push(error.message);
      };
      const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ render: h => h(ListenerErrors, { ref: 'probe', on: { first: onFirst, second: onSecond } }) }).$mount();
      host.append(vm.$el);
      return { handle: vm.$refs.probe.handle, dispose() {
        vm.$destroy(); host.remove(); Vue.config.errorHandler = previous;
      } };
    }`,
  'web-components': `customElements.define('listener-errors-probe', ListenerErrors);
    function mount(onFirst, onSecond, hostErrors) {
      const element = new ListenerErrors();
      const onError = event => {
        if (event.error?.message === 'listener exploded') {
          hostErrors.push(event.error.message); event.preventDefault();
        }
      };
      window.addEventListener('error', onError);
      element.addEventListener('first', event => onFirst(event.detail));
      element.addEventListener('second', event => onSecond(event.detail));
      document.body.append(element);
      return { handle: element, dispose() {
        element.remove(); window.removeEventListener('error', onError);
      } };
    }`,
};

const client = `import { ListenerErrors } from 'generated:ListenerErrors';
  window.exerciseListenerErrors = async () => {
    const events = [], hostErrors = []; let queued, throwing = true;
    const instance = mount(value => {
      events.push({ signal: 'first', value, current: instance.handle.current });
      if (throwing) {
        queued = instance.handle.increment(10);
        throw new Error('listener exploded');
      }
    }, value => {
      events.push({ signal: 'second', value, current: instance.handle.current });
    }, hostErrors);
    try {
      const outcome = instance.handle.announce(3);
      if (queued?.status !== 'queued') throw new Error('Listener reentry did not queue.');
      const completed = await queued.completion, afterFailure = instance.handle.current;
      throwing = false;
      const next = instance.handle.announce(2), final = instance.handle.current;
      return {
        outcome: { status: outcome.status, value: outcome.value, errors: outcome.errors?.map(error => error.message) ?? [] },
        completed, afterFailure, next, final, events, hostErrors,
      };
    } finally { instance.dispose(); }
  };
`;

test('public listener exceptions follow the host dispatch boundary without undoing commit or later delivery', async (t) => {
  const produced = produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      sourceOverrides: { [entry]: source },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    }),
    { fileName: entry, publicName: 'ListenerErrors' }
  );
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries({
    react: emitReact,
    vue2: emitVue2,
    vue3: emitVue3,
    'web-components': emitWebComponents,
  })) {
    await t.test(target, async () => {
      const generated = emit(produced.component);
      const bundle = await build({
        stdin: { contents: mount[target] + client, resolveDir: compiler },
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
            name: 'listener-errors-source',
            setup(builder) {
              builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
                path,
                namespace: 'listener-errors',
              }));
              builder.onLoad({ filter: /.*/, namespace: 'listener-errors' }, () => ({
                contents: generated,
                loader: 'ts',
                resolveDir: compiler,
              }));
            },
          },
        ],
      });
      const page = await browser.newPage(),
        pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseListenerErrors()), {
          outcome: {
            status: target === 'react' ? 'effect-failed' : 'committed',
            value: 3,
            errors: target === 'react' ? ['listener exploded'] : [],
          },
          completed: { status: 'committed', value: 13 },
          afterFailure: 13,
          next: { status: 'committed', value: 15 },
          final: 15,
          events: [
            { signal: 'first', value: 0, current: 3 },
            { signal: 'second', value: 3, current: 3 },
            { signal: 'first', value: 13, current: 15 },
            { signal: 'second', value: 15, current: 15 },
          ],
          hostErrors: target === 'react' ? [] : ['listener exploded'],
        });
        assert.deepEqual(pageErrors, []);
      } finally {
        await page.close();
      }
    });
  }
});
