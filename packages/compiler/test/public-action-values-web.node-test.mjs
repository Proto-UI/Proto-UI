import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { returnedValues } from './fixtures/public-action-values.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const targets = {
  react: emitReact,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
};

function typecheck(generated, target) {
  const file = fileURLToPath(new URL(`./returned-values-${target}.generated.ts`, import.meta.url));
  const consumer = `
    declare const instance: ${target === 'web-components' ? 'ReturnedValues' : 'ReturnedValuesHandle'};
    const numberResult = instance.increment(1);
    if (numberResult.status === 'committed' || numberResult.status === 'effect-failed') {
      const value: number = numberResult.value;
      // @ts-expect-error numeric outcomes cannot be read as text
      const text: string = numberResult.value;
    }
    if (numberResult.status === 'queued') numberResult.completion.then(result => {
      if (result.status === 'committed') { const value: number = result.value; }
    });
    const snapshotResult = instance.snapshot(true);
    if (snapshotResult.status === 'committed') {
      const total: number = snapshotResult.value.total, label: string = snapshotResult.value.label;
      // @ts-expect-error declared action records remain readonly
      snapshotResult.value.total = 0;
    }
    const textResult = instance.echo('hello');
    if (textResult.status === 'committed') { const value: string = textResult.value; }
  `;
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    ...(target === 'vue2' && { paths: { vue: [require.resolve('vue2/types/index.d.ts')] } }),
  };
  const host = ts.createCompilerHost(options),
    getSourceFile = host.getSourceFile;
  host.getSourceFile = (name, ...args) =>
    name === file
      ? ts.createSourceFile(name, generated + consumer, args[0], true)
      : getSourceFile(name, ...args);
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([file], options, host));
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    []
  );
}

const mount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(onChanged) {
      const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host);
      flushSync(() => root.render(createElement(ReturnedValues, { ref, onChanged })));
      return { handle: ref.current, dispose() { flushSync(() => root.unmount()); host.remove(); } };
    }`,
  vue3: `import { createApp, h, ref } from 'vue';
    function mount(onChanged) {
      const host = document.body.appendChild(document.createElement('main')), handle = ref();
      const app = createApp({ render: () => h(ReturnedValues, { ref: handle, onChanged }) });
      app.mount(host);
      return { handle: handle.value, dispose() { app.unmount(); host.remove(); } };
    }`,
  vue2: `import Vue from 'vue';
    function mount(onChanged) {
      const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ render: h => h(ReturnedValues, { ref: 'probe', on: { changed: onChanged } }) }).$mount();
      host.append(vm.$el);
      return { handle: vm.$refs.probe.handle, dispose() { vm.$destroy(); host.remove(); } };
    }`,
  'web-components': `customElements.define('returned-values-probe', ReturnedValues);
    function mount(onChanged) {
      const element = new ReturnedValues();
      element.addEventListener('changed', event => onChanged(event.detail));
      document.body.append(element);
      return { handle: element, dispose() { element.remove(); } };
    }`,
};

const client = `import { ReturnedValues } from 'generated:ReturnedValues';
  window.exerciseReturnedValues = async () => {
    const events = []; let queued;
    const instance = mount(old => {
      events.push({ old, current: instance.handle.current });
      queued = instance.handle.increment(10);
    });
    const handle = instance.handle;
    try {
      const names = ['e\\u0301', '\\u{1f642}'];
      const item = { ['__proto__']: -0, names };
      const ok = handle.roundTrip({ kind: 'present', value: { kind: 'ok', item } });
      const snapshot = ok.value.value.item;
      names[0] = 'changed';
      const domain = {
        status: ok.status,
        own: Object.hasOwn(snapshot, '__proto__'),
        normal: Object.getPrototypeOf(snapshot) === Object.prototype,
        negative: Object.is(snapshot.__proto__, -0),
        frozen: [ok.value, ok.value.value, snapshot, snapshot.names].every(Object.isFrozen),
        names: snapshot.names,
        omitted: handle.roundTrip({ kind: 'omitted' }),
        error: handle.roundTrip({ kind: 'present', value: { kind: 'err', error: 'refused' } }),
      };
      const initial = handle.increment(1);
      const detailed = handle.snapshot(true), brief = handle.snapshot(false), text = handle.echo('hello');
      const announced = handle.announce(2);
      if (queued?.status !== 'queued') throw new Error('Nested public action did not queue.');
      const completed = await queued.completion;
      const failed = handle.abort(), current = handle.current, idle = handle.idle();
      instance.dispose(); await new Promise(resolve => setTimeout(resolve, 0));
      const retired = handle.increment(1);
      return {
        domain, initial, detailed, brief, text, announced, completed, events, current,
        failed: { status: failed.status, reason: failed.reason, hasValue: Object.hasOwn(failed, 'value') },
        idle: { status: idle.status, hasValue: Object.hasOwn(idle, 'value') },
        retired: { status: retired.status, hasValue: Object.hasOwn(retired, 'value') },
      };
    } finally { instance.dispose(); }
  };
`;

test('public Web actions preserve typed immediate and queued values after commit', async (t) => {
  const ir = returnedValues();
  const { source } = ir;
  const add = (type) => `data:${ir.types.push({ ...type, source }) - 1}`;
  const record = (fields) =>
    add({
      kind: 'record',
      fields: Object.entries(fields).map(([name, type]) => ({ name, type, source })),
    });
  const names = add({ kind: 'text-list' });
  const item = record({ ['__proto__']: 'number', names });
  const result = add({
    kind: 'tagged',
    discriminant: 'kind',
    cases: [
      { tag: 'ok', payload: record({ item }), source },
      { tag: 'err', payload: record({ error: 'text' }), source },
    ],
  });
  const type = add({ kind: 'presence', value: result });
  ir.actions.push({ name: 'roundTrip', fn: 'roundTrip' });
  ir.behaviors.push({
    binding: { id: 'roundTrip', name: 'roundTrip', type, source },
    phase: 'action',
    params: [{ id: 'data', name: 'data', type, source }],
    dependencies: [],
    body: [{ kind: 'return', value: { kind: 'ref', id: 'data' }, source }],
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(targets))
    await t.test(target, async () => {
      const generated = emit(ir);
      typecheck(generated, target);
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
            name: 'returned-values-source',
            setup(builder) {
              builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
                path,
                namespace: 'returned-values',
              }));
              builder.onLoad({ filter: /.*/, namespace: 'returned-values' }, () => ({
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
        assert.deepEqual(await page.evaluate(() => window.exerciseReturnedValues()), {
          domain: {
            status: 'committed',
            own: true,
            normal: true,
            negative: true,
            frozen: true,
            names: ['e\u0301', '\u{1f642}'],
            omitted: { status: 'committed', value: { kind: 'omitted' } },
            error: {
              status: 'committed',
              value: { kind: 'present', value: { kind: 'err', error: 'refused' } },
            },
          },
          initial: { status: 'committed', value: 1 },
          detailed: { status: 'committed', value: { total: 1, label: 'detailed' } },
          brief: { status: 'committed', value: { total: 1, label: 'brief' } },
          text: { status: 'committed', value: 'hello' },
          announced: { status: 'committed', value: 3 },
          completed: { status: 'committed', value: 13 },
          events: [{ old: 1, current: 3 }],
          current: 13,
          failed: { status: 'failed', reason: 'aborted', hasValue: false },
          idle: { status: 'committed', hasValue: false },
          retired: { status: 'disposed', hasValue: false },
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});
