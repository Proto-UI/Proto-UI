import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { printFile, sourceFile } from '../src/emit/typescript-ast.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { authoredTransitionSource } from './fixtures/authoring-source.mjs';
import { dynamicSelection } from './fixtures/backend-programs.ts';
import { openVueConsumer } from './fixtures/open-vue-consumer.mjs';
import { lowerReference } from './reference/lower.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

test('a synchronous Vue watcher on the handle sees only committed states', async (t) => {
  for (const runtime of ['vue3', 'vue2']) {
    const { page, errors } = await openVueConsumer(t, runtime, {
      source: authoredTransitionSource(),
      bindings: {
        'fixture.transition-timer': { module: './transition-timer', export: 'waitTransitionTimer' },
      },
      client: 'publication-client.ts',
      files: [
        [`${runtime}/publication-client.ts.in`, 'publication-client.ts'],
        ['react/transition-timer.ts.in', 'transition-timer.ts'],
      ],
    });
    await page.waitForFunction(() => window.publications !== undefined);
    // `enter` and `leave` each write the generation and the phase. A watcher that
    // runs inside a write would see `1:closed` and `2:entering` between them.
    assert.deepEqual(
      await page.evaluate(() => window.publications),
      ['0:closed', '1:entering', '2:leaving'],
      runtime
    );
    assert.deepEqual(errors, [], runtime);
  }
});

function pairedSelection() {
  const ir = dynamicSelection(),
    { source } = ir;
  const text = (id) => ({ id, name: id, type: 'text', source });
  const concat = (left, right) => ({ kind: 'bin', op: 'concat', left, right });
  ir.props = [...ir.props, text('marker')];
  ir.projections = [...ir.projections, { name: 'pair', fn: 'pairValue' }];
  ir.behaviors = [
    ...ir.behaviors,
    {
      binding: text('pairValue'),
      phase: 'pure',
      params: [],
      dependencies: ['marker', 'accepted'],
      body: [
        {
          kind: 'return',
          source,
          value: concat(
            concat(
              { kind: 'prop', id: 'marker' },
              { kind: 'lit', value: { kind: 'text', value: ':' } }
            ),
            { kind: 'state', id: 'accepted' }
          ),
        },
      ],
    },
  ];
  ir.view = { ...ir.view, children: [{ kind: 'text', value: 'pairValue', source }] };
  return ir;
}

function expose(module, name, alias = name) {
  const f = ts.factory;
  return f.createExportDeclaration(
    undefined,
    false,
    f.createNamedExports([f.createExportSpecifier(false, name, alias)]),
    f.createStringLiteral(module)
  );
}

const targets = {
  vue3: emitVue3,
  vue2: emitVue2,
  react: (ir) => emitReact(ir, { minimumReact: '19.2' }),
};

async function bundlePairs(runtime, emit, variants, { dropSelection = false } = {}) {
  const resolveDir = fileURLToPath(new URL('../', import.meta.url));
  const sdk = {
    react: [
      expose('react', 'createElement'),
      expose('react', 'createRef'),
      expose('react', 'useLayoutEffect'),
      expose('react-dom/client', 'createRoot'),
      expose('react-dom', 'flushSync'),
    ],
    vue3: ['createApp', 'h', 'shallowRef', 'nextTick', 'watch'].map((name) => expose('vue', name)),
    vue2: [expose('vue', 'default', 'Vue')],
  }[runtime];
  const modules = new Map();
  for (const [route, ir] of Object.entries(variants)) {
    // The empty React child reads the retained handle before its parent's layout effects.
    const component =
      runtime === 'react'
        ? {
            ...ir,
            view: {
              ...ir.view,
              children: [...ir.view.children, { kind: 'slot', source: ir.source }],
            },
          }
        : ir;
    assert.equal(
      localModuleBlocker(analyzeComponent(component, runtime)) === undefined,
      route !== 'legacy',
      `${runtime} ${route}`
    );
    const generated = emit(component);
    typecheckNativeModule(generated, runtime);
    modules.set(`generated:${route}`, generated);
    sdk.push(expose(`generated:${route}`, component.name, route));
    if (!dropSelection) continue;
    // Keep validation, actual host props, and the initial local intact. Remove
    // only the generated selection of a newly supplied controlled value.
    let count = 0;
    const dropped = generated.replace(
      /([\w$]+\.selection\.kind === "present" &&)/g,
      (condition) => {
        count++;
        return `false && ${condition}`;
      }
    );
    assert.equal(count, 1, `${runtime} ${route} selection`);
    modules.set(`generated:${route}Dropped`, dropped);
    sdk.push(expose(`generated:${route}Dropped`, component.name, `${route}Dropped`));
  }
  const bundle = await build({
    stdin: { contents: printFile(sourceFile(sdk, 'consumer.ts')), resolveDir },
    bundle: true,
    write: false,
    globalName: 'consumer',
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
    },
    ...(runtime === 'vue2' && { alias: { vue: createRequire(import.meta.url).resolve('vue2') } }),
    plugins: [
      {
        name: 'paired-selection',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path,
            namespace: 'paired-selection',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'paired-selection' }, ({ path }) => ({
            contents: modules.get(path),
            loader: 'ts',
            resolveDir,
          }));
        },
      },
    ],
  });
  return bundle.outputFiles[0].text;
}

async function tracePairs({ runtime, inputs, fixedRoute }) {
  const sdk = window.consumer;
  async function run(Component) {
    const host = document.body.appendChild(document.createElement('main'));
    const seen = [],
      rendered = [],
      steps = [];
    const styleProjection = ({ pair }) => {
      rendered.push(pair);
      return {};
    };
    const record = (pair) => seen.push(pair);
    let current, update, dispose, stop, handle;
    if (runtime === 'react') {
      const { createElement, createRef, createRoot, flushSync, useLayoutEffect } = sdk;
      const root = createRoot(host),
        ref = createRef();
      function Probe() {
        useLayoutEffect(() => {
          record(handle.pair);
        });
        return null;
      }
      update = (props) =>
        flushSync(() =>
          root.render(
            createElement(
              Component,
              { ...props, styleProjection, ref },
              handle && createElement(Probe)
            )
          )
        );
      update(inputs[0]);
      current = () => ref.current;
      dispose = () => flushSync(() => root.unmount());
    } else if (runtime === 'vue3') {
      const { createApp, h, shallowRef, nextTick, watch } = sdk;
      const props = shallowRef(inputs[0]),
        ref = shallowRef();
      const app = createApp({
        render: () => h(Component, { ...props.value, styleProjection, ref }),
      });
      app.mount(host);
      current = () => ref.value;
      const retained = current();
      stop = watch(() => retained.pair, record, { flush: 'sync', immediate: true });
      update = (next) => {
        props.value = next;
        return nextTick();
      };
      dispose = () => app.unmount();
    } else {
      const vm = new sdk.Vue({
        data: () => ({ inputs: inputs[0] }),
        render(h) {
          return h(Component, { ref: 'probe', props: { ...this.inputs, styleProjection } });
        },
      }).$mount();
      host.append(vm.$el);
      current = () => vm.$refs.probe.handle;
      const retained = current();
      stop = vm.$watch(() => retained.pair, record, { sync: true, immediate: true });
      update = (next) => {
        vm.inputs = next;
        return vm.$nextTick();
      };
      dispose = () => vm.$destroy();
    }
    handle = current();
    try {
      for (let i = 0; i < inputs.length; i++) {
        if (i) await update(inputs[i]);
        steps.push({
          retained: current() === handle,
          pair: handle.pair,
          ...(fixedRoute && { chosen: handle.choose('candidate') }),
          text: host.textContent,
          seen: seen.splice(0),
          rendered: rendered.splice(0),
        });
      }
      return steps;
    } finally {
      stop?.();
      dispose();
      host.remove();
    }
  }
  if (fixedRoute) return run(sdk[fixedRoute]);
  const traces = {};
  for (const route of ['native', 'press', 'nativeDropped', 'pressDropped'])
    traces[route] = await run(sdk[route]);
  return traces;
}

function assertPublications(runtime, route, steps, expected) {
  assert.deepEqual(
    steps.map(({ pair }) => pair),
    expected,
    route
  );
  for (const [i, step] of steps.entries()) {
    const label = `${route} step ${i}`,
      pair = expected[i],
      changed = pair !== expected[i - 1];
    assert.equal(step.retained, true, label);
    assert.equal(step.text, pair, label);
    if (changed) assert.ok(step.rendered.length, label);
    for (const value of step.rendered) assert.equal(value, pair, `${label} appearance`);
    if (runtime === 'react') {
      if (i) assert.ok(step.seen.length, label);
      for (const value of step.seen) assert.equal(value, pair, `${label} child layout`);
    } else assert.deepEqual(step.seen, changed ? [pair] : [], `${label} sync watch`);
  }
}

test('dynamic selection and ordinary inputs publish atomically on native and legacy hosts', async (t) => {
  const ir = pairedSelection();
  const press = {
    ...ir,
    connections: [{ event: 'press.commit', fn: 'discard', source: ir.source }],
  };
  const legacy = {
    ...press,
    capabilities: [{ kind: 'focus', inputs: [], source: ir.source }],
  };
  const inputs = [
    { selection: 'A', marker: 'X' },
    { selection: 'B', marker: 'Y' },
    { selection: 'B', marker: 'Z' },
    { marker: 'Z' },
    { marker: 'W' },
  ];
  const reference = lowerReference(ir)({ props: inputs[0] });
  const expected = inputs.map((props, i) => {
    if (i) reference.updateProps({ selection: undefined, ...props });
    return reference.handle.pair;
  });
  reference.dispose();
  assert.deepEqual(expected, ['X:A', 'Y:B', 'Z:B', 'Z:B', 'W:B']);

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [runtime, emit] of Object.entries(targets))
    await t.test(runtime, async () => {
      assert.equal(
        localModuleBlocker(analyzeComponent(legacy, runtime)),
        'focus without a publisher',
        `${runtime} legacy`
      );
      assert.throws(
        () => emit(legacy),
        { code: 'host-lowering' },
        `${runtime} legacy fails closed`
      );
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({
          content: await bundlePairs(runtime, emit, { native: ir, press }, { dropSelection: true }),
        });
        const traces = await page.evaluate(tracePairs, { runtime, inputs });
        assert.deepEqual(errors, []);
        for (const route of ['native', 'press']) {
          const steps = traces[route],
            dropped = traces[`${route}Dropped`];
          assert.deepEqual(
            dropped.map(({ pair }) => pair),
            ['X:A', 'Y:A', 'Z:A', 'Z:A', 'W:A'],
            route
          );
          assert.deepEqual(dropped[1].seen, ['Y:A'], `${route} detects stale local`);
          assertPublications(runtime, route, steps, expected);
        }
      } finally {
        await page.close();
      }
    });
});

test('fixed presence rejects the entire native selection update in either prop order', async (t) => {
  const ir = pairedSelection(),
    [selection, marker] = ir.props,
    fixed = { ...selection, id: 'fixed', name: 'fixed', controlMode: 'fixed-instance' };
  const variants = {
    fixedFirst: { ...ir, props: [fixed, marker, selection] },
    fixedLast: { ...ir, props: [selection, marker, fixed] },
  };
  const cases = [];
  for (const [fixedRoute, component] of Object.entries(variants)) {
    const create = lowerReference(component);
    for (const supplied of [true, false]) {
      // Retry the rejected selection so a stale comparison baseline cannot skip recovery.
      const inputs = [
        { selection: 'A', marker: 'X', ...(supplied && { fixed: 'before' }) },
        { selection: 'B', marker: 'Y', ...(!supplied && { fixed: 'invalid' }) },
        { selection: 'B', marker: 'Z', ...(supplied && { fixed: 'after' }) },
      ];
      const reference = create({ props: inputs[0] });
      const expected = ['X:A', 'X:A', 'Z:B'];
      const chosen = inputs.map((props, i) => {
        // Reference updates are patches. Explicitly clear the omitted input in declaration order.
        const patch = Object.fromEntries(component.props.map(({ id }) => [id, props[id]]));
        if (i === 1) assert.throws(() => reference.updateProps(patch), TypeError);
        if (i === 2) reference.updateProps(patch);
        assert.equal(reference.handle.pair, expected[i]);
        const result = reference.handle.choose('candidate');
        assert.deepEqual(result, { status: 'committed', value: i === 2 ? 'B' : 'A' });
        return result;
      });
      reference.dispose();
      cases.push({ fixedRoute, inputs, expected, chosen });
    }
  }

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [runtime, emit] of Object.entries(targets))
    await t.test(runtime, async () => {
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: await bundlePairs(runtime, emit, variants) });
        for (const { fixedRoute, inputs, expected, chosen } of cases) {
          const steps = await page.evaluate(tracePairs, { runtime, inputs, fixedRoute });
          assertPublications(runtime, fixedRoute, steps, expected);
          assert.deepEqual(
            steps.map((step) => step.chosen),
            chosen,
            fixedRoute
          );
        }
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});
