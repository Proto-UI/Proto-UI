// Bounded native React lowering for a standalone root `scroll` capability, driven by
// TargetDescription realizations rather than target-name branching. Verifies view/owner
// lifetime, callback and input publication, bounded fallback, and negative controls.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { lowerLocalModule, supportsLocalModule } from '../src/emit/typescript-local.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);
const resolveDir = fileURLToPath(new URL('../', import.meta.url));

function produce(source, publicName) {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function scrollSource({
  mode = 'vertical',
  preserveAnchor = true,
  position = true,
  callback = true,
  extra = '',
} = {}) {
  const options = [
    mode === undefined ? '' : `mode: ${JSON.stringify(mode)}`,
    preserveAnchor ? 'preserveAnchor: true' : '',
    position ? 'position: props.position' : '',
    callback
      ? "onSample: def.action<[ScrollSample], void>('record', (run, sample) => run.emit(sampled, sample))"
      : '',
  ]
    .filter(Boolean)
    .join(', ');
  return `import {
    definePrototype,
    tw,
    type ScrollSample,
  } from '@proto.ui/core/authoring';
  export default definePrototype({
    name: 'native-scroll',
    setup(def) {
      const props = def.props.define({
        position: { type: 'number', default: 0 },
      });
      const sampled = def.expose.event<ScrollSample>('sampled');
      def.view.scroll({ ${options} });
      ${extra}
      return (view) => view.el('section', { style: tw('scroll-root') }, [view.slot()]);
    },
  });`;
}

function withRealization(unit, patch) {
  const next = patch(unit.description.realizations.scroll);
  const bodies = new Map(unit.bodies);
  const body = unit.bodies.get(unit.ir.id);
  const realizations = new Map(body.realizations);
  if (next.role === 'unsupported') realizations.delete('scroll');
  else realizations.set('scroll', next);
  bodies.set(unit.ir.id, { ...body, realizations });
  return {
    ...unit,
    bodies,
    description: {
      ...unit.description,
      realizations: { ...unit.description.realizations, scroll: next },
    },
  };
}

test('a standalone root scroll capability lowers natively on React without legacy fallback', () => {
  const ir = produce(scrollSource(), 'NativeScroll');
  assert.deepEqual(
    ir.capabilities.map((cap) => cap.kind),
    ['scroll']
  );
  const unit = analyzeComponent(ir, 'react');
  assert.equal(supportsLocalModule(unit), false, 'requires explicit capability opt-in');
  assert.equal(supportsLocalModule(unit, { capabilities: ['scroll'] }), true);
  assert.equal(supportsLocalModule(unit, { capabilities: ['overlay'] }), false);

  const generated = emitReact(ir);
  assert.match(
    generated,
    /import \{ ViewGeometry \} from "@proto\.ui\/compiler\/support\/view-geometry";/
  );
  assert.match(
    generated,
    /import \{ bindScroll \} from "@proto\.ui\/compiler\/support\/viewport";/
  );
  assert.match(generated, /const \[\$geometry\] = useState\(\(\) => new ViewGeometry\(\)\);/);
  assert.match(generated, /bindViewEpoch\(\(_root, \$signal\) => \{/);
  assert.match(generated, /\$geometry\.attach\(_root, \$signal, undefined\);/);
  assert.match(generated, /\$geometry\.publishInputs\(true, \$inputs\.position\);/);
  assert.match(
    generated,
    /bindScroll\(\$geometry, _root, \$signal, "vertical", \(\) => \{/
  );
  assert.match(generated, /preserveAnchor: true,\s*position: \$inputs\.position/);
  assert.match(
    generated,
    /\(?\$facts\)? => \{[\s\S]*?observeNativeAction\(\w+\(\$facts\)\);[\s\S]*?\}/
  );
  assert.match(generated, /const \$revision = \$geometry\.revisionFor\(true, position\);/);
  assert.match(
    generated,
    /useInsertionEffect\(\(\) => \{[\s\S]*?\$geometry\.publishInputs\(true, position\);[\s\S]*?\}\);/
  );
  assert.match(
    generated,
    /useLayoutEffect\(\(\) => \{[\s\S]*?\$geometry\.commit\(\$revision\);[\s\S]*?\}\)?;/
  );
  assert.doesNotMatch(generated, /\bbindInputView\b/);

  const bare = emitReact(produce(scrollSource({ callback: false }), 'AnchoredScroll'));
  assert.match(bare, /const \[\$geometry\] = useState\(\(\) => new ViewGeometry\(\)\);/);
  assert.match(bare, /bindScroll\(\$geometry, _root, \$signal, "vertical",/);
  assert.match(bare, /,\s*undefined\);/);
  assert.doesNotMatch(bare, /\bbindInputView\b/);
  assert.doesNotMatch(bare, /observeNativeAction/);

  typecheckNativeModule([generated, bare], 'react');
});

test('admission follows target realizations and preserves bounded fallback', () => {
  const options = { capabilities: ['scroll'] };
  const ir = produce(scrollSource(), 'NativeScroll');
  const unit = analyzeComponent(ir, 'react');

  for (const [label, patch, expected] of [
    [
      'unsupported role',
      () => ({ role: 'unsupported', reason: 'disabled in probe' }),
      false,
    ],
    ['callback none', (r) => ({ ...r, callback: 'none' }), false],
    ['callback nullary', (r) => ({ ...r, callback: 'nullary' }), false],
    ['restricted inputs', (r) => ({ ...r, inputs: ['preserveAnchor'] }), false],
    ['restricted root', (r) => ({ ...r, roots: ['slot'] }), false],
    ['element root', (r) => ({ ...r, roots: ['element'] }), true],
    ['horizontal-only mode', (r) => ({ ...r, modes: ['horizontal'] }), false],
    ['vertical mode', (r) => ({ ...r, modes: ['vertical'] }), true],
  ]) {
    const changed = withRealization(unit, patch);
    assert.equal(supportsLocalModule(changed, options), expected, label);
  }

  const callbackFree = analyzeComponent(
    produce(scrollSource({ callback: false }), 'AnchoredScroll'),
    'react'
  );
  assert.equal(
    supportsLocalModule(withRealization(callbackFree, (r) => ({ ...r, callback: 'none' })), options),
    true,
    'callback-free scroll stays admitted when the host forbids callbacks'
  );
  assert.equal(
    supportsLocalModule(
      withRealization(callbackFree, (r) => ({ ...r, callback: 'nullary' })),
      options
    ),
    true,
    'callback-free scroll stays admitted when the host admits only nullary callbacks'
  );

  const preserveOnly = analyzeComponent(
    produce(scrollSource({ position: false }), 'AnchorOnlyScroll'),
    'react'
  );
  assert.equal(supportsLocalModule(preserveOnly, options), true);
  assert.equal(
    supportsLocalModule(
      withRealization(preserveOnly, (r) => ({ ...r, inputs: ['preserveAnchor'] })),
      options
    ),
    true
  );
  assert.equal(
    supportsLocalModule(
      withRealization(preserveOnly, (r) => ({ ...r, inputs: ['position'] })),
      options
    ),
    false
  );

  const sibling = produce(
    scrollSource({ extra: 'def.view.geometry({ revision: props.position });' }),
    'MaterialScroll'
  );
  assert.deepEqual(
    sibling.capabilities.map((cap) => cap.kind),
    ['scroll', 'geometry']
  );
  assert.equal(
    supportsLocalModule(analyzeComponent(sibling, 'react'), options),
    false,
    'sibling capability stays outside native admission'
  );
  assert.throws(() => emitReact(sibling), /no legacy fallback/);

  const composed = produce(
    `import { definePrototype } from '@proto.ui/core/authoring';
    const Leaf = definePrototype({
      name: 'scroll-leaf',
      setup() {
        return (view) => view.el('span', {}, ['Leaf']);
      },
    });
    export default definePrototype({
      name: 'composed-scroll',
      setup(def) {
        def.view.scroll({ mode: 'vertical', preserveAnchor: true });
        return (view) => view.el('section', {}, [view.child(Leaf, { key: 'leaf', props: {} })]);
      },
    });`,
    'ComposedScroll'
  );
  assert.equal(
    supportsLocalModule(analyzeComponent(composed, 'react'), {
      capabilities: ['scroll'],
      keyedChildren: true,
    }),
    true,
    'composed child modules lower natively'
  );
  assert.doesNotMatch(emitReact(composed), /\bbindInputView\b/);

  assert.equal(
    supportsLocalModule(
      { ...unit, ir: { ...unit.ir, view: { ...unit.ir.view, kind: 'slot' } } },
      options
    ),
    false,
    'a non-element root is rejected even if realization data permits it'
  );

  const malformed = [
    [
      'wrong callback arity',
      (copy) => {
        copy.behaviors.find((fn) => fn.binding.id === copy.capabilities[0].callback).params = [];
      },
    ],
    [
      'wrong callback result',
      (copy) => {
        copy.behaviors.find((fn) => fn.binding.id === copy.capabilities[0].callback).binding.type =
          'number';
      },
    ],
    [
      'partial callback sample',
      (copy) => {
        const callback = copy.behaviors.find(
          (fn) => fn.binding.id === copy.capabilities[0].callback
        );
        callback.params[0].type = 'bool';
      },
    ],
    [
      'unknown mode',
      (copy) => {
        copy.capabilities[0].mode = 'both';
      },
    ],
    [
      'duplicate input',
      (copy) => {
        copy.capabilities[0].inputs.push({ ...copy.capabilities[0].inputs[0] });
      },
    ],
  ];
  for (const [label, mutate] of malformed) {
    const copy = structuredClone(ir);
    mutate(copy);
    let admitted = false;
    try {
      admitted = supportsLocalModule(analyzeComponent(copy, 'react'), options);
    } catch (error) {
      if (error?.name !== 'ComponentIRDiagnostic') throw error;
    }
    assert.equal(admitted, false, label);
  }

  assert.throws(
    () =>
      lowerLocalModule(
        unit,
        (ctx) => {
          const host = reactLocalBinding(ctx, true);
          return { ...host, geometryEffects: undefined };
        },
        options
      ),
    (error) => error.code === 'host-lowering' && error.category === 'backend-missing',
    'a host opting into native scroll without geometry effects must fail closed'
  );

  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    assert.equal(supportsLocalModule(analyzeComponent(ir, target)), false, target);
    assert.match(emit(ir), /\bViewGeometry\b/, target);
    assert.match(emit(ir), /\bbindScroll\b/, target);
    assert.doesNotMatch(emit(ir), /\bbindInputView\b/, target);
  }
  assert.equal(supportsLocalModule(analyzeComponent(ir, 'web-components')), false, 'web-components');
  assert.match(emitWebComponents(ir), /\bbindInputView\b/, 'web-components');
});

async function bundleReactHarness(modules) {
  const lines = [
    'export { createElement } from "react";',
    'export { createRoot } from "react-dom/client";',
    'export { flushSync } from "react-dom";',
    ...Object.keys(modules).map((name) => `export * as ${name} from "generated:${name}";`),
  ];
  const result = await build({
    stdin: { contents: lines.join('\n'), loader: 'ts', resolveDir },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'harness',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'generated-scroll-modules',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path: path.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path: name }) => ({
            contents: modules[name],
            loader: 'ts',
            resolveDir,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

test('Chromium runtime verifies scroll publication, callback sample, and view lifetime cleanup', async (t) => {
  const ir = produce(scrollSource(), 'NativeScroll');
  const generated = emitReact(ir);
  const cleanupPattern =
    /useInsertionEffect\(\(\) => \(\) => \$bindView\(null\), \[\$bindView\]\);/;
  assert.match(generated, cleanupPattern);
  const lifetimeMutant = generated.replace(
    'bindScroll($geometry, _root, $signal,',
    'bindScroll($geometry, _root, new AbortController().signal,'
  );
  assert.notEqual(lifetimeMutant, generated, 'lifetime mutant must change generated output');

  const script = await bundleReactHarness({
    original: generated,
    lifetimeMutant,
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setContent(
    `<!doctype html><meta charset="utf-8"><style>
      .scroll-root { height: 60px; }
      .row { height: 20px; }
    </style><body></body>`
  );
  await page.addScriptTag({ content: script });

  const result = await page.evaluate(async () => {
    const { createElement, createRoot, flushSync, original, lifetimeMutant } = window.harness;
    const settle = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const run = async (module) => {
      const host = document.body.appendChild(document.createElement('main'));
      const root = createRoot(host);
      const samples = [];
      const children = Array.from({ length: 8 }, (_, index) =>
        createElement('div', { key: String(index), className: 'row' }, String(index))
      );
      const render = (position) =>
        flushSync(() =>
          root.render(
            createElement(
              module.NativeScroll,
              { position, onSampled: (sample) => samples.push(sample) },
              children
            )
          )
        );
      render(0);
      await settle();
      const element = host.firstElementChild;
      const mounted = {
        overflowY: element.style.overflowY,
        overflowAnchor: element.style.overflowAnchor,
        scrollTop: element.scrollTop,
        samples: samples.map((sample) => ({ ...sample })),
      };
      render(0.5);
      await settle();
      const updated = {
        scrollTop: element.scrollTop,
        samples: samples.map((sample) => ({ ...sample })),
      };
      flushSync(() => root.render(null));
      await settle();
      const retired = {
        overflowY: element.style.overflowY,
        overflowAnchor: element.style.overflowAnchor,
      };
      host.remove();
      return { mounted, updated, retired };
    };
    return {
      original: await run(original),
      mutant: await run(lifetimeMutant),
    };
  });

  assert.deepEqual(pageErrors, []);
  const { mounted, updated, retired } = result.original;
  assert.equal(mounted.overflowY, 'auto');
  assert.equal(mounted.overflowAnchor, 'none');
  assert.equal(mounted.samples.length, 1);
  assert.deepEqual(
    [mounted.samples[0].position, mounted.samples[0].atStart, mounted.samples[0].atEnd],
    [0, true, false]
  );
  assert.equal(updated.scrollTop, 50);
  assert.equal(updated.samples.length, 2);
  assert.equal(updated.samples.at(-1).position, 0.5);
  assert.deepEqual([updated.samples.at(-1).atStart, updated.samples.at(-1).atEnd], [false, false]);
  assert.equal(retired.overflowY, '');
  assert.equal(retired.overflowAnchor, '');
  assert.equal(result.mutant.retired.overflowY, 'auto');
  assert.equal(result.mutant.retired.overflowAnchor, 'none');
});

test('root scroll with static keyed children lowers natively across web hosts', async (t) => {
  const { MANIFEST } = await import('./golden/manifest.mjs');
  const { loadProgram } = await import('./golden/harness.mjs');
  const ir = (
    await loadProgram(MANIFEST.find((entry) => entry.id === 'virtual/producer/Panel-aa0e9690'))
  ).component;
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    const generated = emit(ir);
    assert.doesNotMatch(generated, /\bbindInputView\b/, target);
    typecheckNativeModule([generated], target);
  }

  const generated = emitReact(ir);
  const script = await bundleReactHarness({ panel: generated });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setContent('<!doctype html><meta charset="utf-8"><body></body>');
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(async () => {
    const { createElement, createRoot, flushSync, panel } = window.harness;
    const settle = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const host = document.body.appendChild(document.createElement('main'));
    const root = createRoot(host);
    const ref = { current: null };
    flushSync(() => root.render(createElement(panel.Panel, { ref })));
    await settle();
    const element = host.querySelector('span');
    const mounted = {
      text: element.textContent,
      kid: Boolean(element.querySelector('i')),
      svg: Boolean(element.querySelector('svg')),
      overflowY: element.style.overflowY,
      hasAction: typeof ref.current?.on === 'function',
    };
    element.scrollTop = 12;
    element.dispatchEvent(new Event('scroll'));
    await settle();
    flushSync(() => root.unmount());
    await settle();
    const afterOverflowY = element.style.overflowY;
    host.remove();
    return { mounted, afterOverflowY };
  });
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(result.mounted, {
    text: 'xky',
    kid: true,
    svg: true,
    overflowY: 'auto',
    hasAction: true,
  });
  assert.equal(result.afterOverflowY, '');
});
