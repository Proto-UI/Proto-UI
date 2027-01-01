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
import { lowerLocalModule } from '../src/emit/typescript-local.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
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

/** `speaks`: the component hears where the surface is, and moves it where the owner says. */
function scrollSource({ speaks = true, extra = '' } = {}) {
  return `import { definePrototype, tw } from '@proto.ui/core/authoring';
  export default definePrototype({
    name: 'native-scroll',
    setup(def) {
      const props = def.props.define({
        position: { type: 'number', default: 0 },
      });
      const surface = def.view.scroll({ mode: 'vertical', preserveAnchor: true });
      ${
        speaks
          ? `const moved = def.expose.event<number>('moved');
      def.observe(
        props.position,
        def.action('follow', (run) => surface.moveTo(run.get(props.position), false))
      );
      def.observe(
        surface.vertical.position,
        def.action('tell', (run) => run.emit(moved, run.get(surface.vertical.position)))
      );`
          : ''
      }
      ${extra}
      return (view) => view.el('section', { style: tw('scroll-root') }, [view.slot()]);
    },
  });`;
}

test('a standalone root scroll capability lowers natively on React', () => {
  const ir = produce(scrollSource(), 'NativeScroll');
  assert.deepEqual(
    ir.capabilities.map((cap) => cap.kind),
    ['scroll']
  );
  const unit = analyzeComponent(ir, 'react');
  assert.equal(localModuleBlocker(unit), undefined);

  const generated = emitReact(ir);
  assert.match(
    generated,
    /import \{ ScrollSurface \} from "@proto\.ui\/compiler\/support\/viewport";/
  );
  assert.match(generated, /const \[\$scroll\] = useState\(\(\) => new ScrollSurface\(\)\);/);
  assert.match(
    generated,
    /\$scroll\.attach\(_root, \$signal, \(\) => \{\s*return \["vertical", true\];\s*\}, \$facts => observeNativeAction\(/
  );
  assert.match(generated, /\$scroll\.moveTo\(operand, false\);/);
  assert.doesNotMatch(generated, /\b(?:bindInputView|bindScroll|ViewGeometry)\b/);
  // Nothing of a surface with a fixed axis changes after a render.
  assert.doesNotMatch(generated, /\$scroll\.sync\(/);

  const bare = emitReact(produce(scrollSource({ speaks: false }), 'AnchoredScroll'));
  assert.match(
    bare,
    /import \{ ViewGeometry \} from "@proto\.ui\/compiler\/support\/view-geometry";/
  );
  assert.match(bare, /const \[\$geometry\] = useState\(\(\) => new ViewGeometry\(\)\);/);
  assert.match(bare, /\$geometry\.attach\(_root, \$signal, undefined\);/);
  assert.match(bare, /\$geometry\.publishInputs\(true\);/);
  assert.match(
    bare,
    /bindScroll\(\$geometry, _root, \$signal, "vertical", \(\) => \{\s*return \{\s*preserveAnchor: true\s*\};\s*\}\);/
  );
  assert.match(bare, /const \$rendered(?:: [^=]+)? = \[true\];/);
  assert.match(bare, /useInsertionEffect\(\(\) => \{[\s\S]*?\$geometry\.land\(\);[\s\S]*?\}\);/);
  assert.match(
    bare,
    /useLayoutEffect\(\(\) => \{[\s\S]*?\$geometry\.commitRender\(\$rendered\);[\s\S]*?\}\)?;/
  );
  assert.doesNotMatch(bare, /\b(?:bindInputView|ScrollSurface|observeNativeAction)\b/);

  typecheckNativeModule([generated, bare], 'react');
});

test('scroll shapes the printer lacks are rejected with a diagnostic', () => {
  const options = { capabilities: ['scroll'] };
  const ir = produce(scrollSource({ speaks: false }), 'NativeScroll');
  const spoken = produce(scrollSource(), 'SpokenScroll');
  const unit = analyzeComponent(ir, 'react');

  const sibling = produce(
    scrollSource({ extra: 'def.view.geometry({ revision: props.position });' }),
    'MaterialScroll'
  );
  assert.deepEqual(
    sibling.capabilities.map((cap) => cap.kind),
    ['scroll', 'geometry']
  );
  assert.equal(
    localModuleBlocker(analyzeComponent(sibling, 'react')),
    'scroll with geometry on one root',
    'sibling capability stays outside native admission'
  );
  assert.throws(() => emitReact(sibling), /does not lower this component/);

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
    localModuleBlocker(analyzeComponent(composed, 'react')),
    undefined,
    'composed child modules lower natively'
  );
  assert.doesNotMatch(emitReact(composed), /\bbindInputView\b/);

  assert.equal(
    localModuleBlocker({ ...unit, ir: { ...unit.ir, view: { ...unit.ir.view, kind: 'slot' } } }),
    'scroll on a root that is not an element',
    'a non-element root is rejected even if realization data permits it'
  );

  const malformed = [
    [
      'a callback',
      (copy) => {
        copy.capabilities[0].callback = copy.behaviors[0].binding.id;
      },
    ],
    [
      'a missing fact',
      (copy) => {
        copy.domains.find(({ kind }) => kind === 'scroll').entries.pop();
      },
    ],
    [
      'a move without its last argument',
      (copy) => {
        for (const fn of copy.behaviors)
          for (const stmt of fn.body) if (stmt.op === 'moveTo') stmt.args.pop();
      },
    ],
    [
      'single-axis inputs with dual-axis mode',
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
    const copy = structuredClone(spoken);
    mutate(copy);
    let admitted = false;
    try {
      admitted = localModuleBlocker(analyzeComponent(copy, 'react')) === undefined;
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
    ['web-components', emitWebComponents],
  ]) {
    assert.match(emit(ir), /\bViewGeometry\b/, target);
    assert.match(emit(ir), /\bbindScroll\b/, target);
    assert.doesNotMatch(emit(ir), /\bbindInputView\b/, target);
  }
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

test('Chromium runtime verifies moves, facts, and view lifetime cleanup', async (t) => {
  const ir = produce(scrollSource(), 'NativeScroll');
  const generated = emitReact(ir);
  const cleanupPattern =
    /useInsertionEffect\(\(\) => \(\) => \$bindView\(null\), \[\$bindView\]\);/;
  assert.match(generated, cleanupPattern);
  const lifetimeMutant = generated.replace(
    '$scroll.attach(_root, $signal,',
    '$scroll.attach(_root, new AbortController().signal,'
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

  const trace = async (name) => {
    const { createElement, createRoot, flushSync, [name]: module } = window.harness;
    const settle = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const host = document.body.appendChild(document.createElement('main'));
    const root = createRoot(host);
    const places = [];
    const children = Array.from({ length: 8 }, (_, index) =>
      createElement('div', { key: String(index), className: 'row' }, String(index))
    );
    const render = (position) =>
      flushSync(() =>
        root.render(
          createElement(
            module.NativeScroll,
            { position, onMoved: (at) => places.push(at) },
            children
          )
        )
      );
    render(0);
    await settle();
    const element = host.firstElementChild;
    const mounted = {
      overflowY: element.style.overflowY,
      scrollTop: element.scrollTop,
      places: [...places],
    };
    render(0.5);
    await settle();
    const updated = {
      scrollTop: element.scrollTop,
      places: [...places],
    };
    flushSync(() => root.render(null));
    await settle();
    const retired = {
      overflowY: element.style.overflowY,
    };
    host.remove();
    return { mounted, updated, retired };
  };

  const { mounted, updated, retired } = await page.evaluate(trace, 'original');
  assert.deepEqual(pageErrors, []);
  assert.equal(mounted.overflowY, 'auto');
  assert.deepEqual(mounted.places, []);
  assert.equal(updated.scrollTop, 50);
  assert.deepEqual(updated.places, [0.5]);
  assert.equal(retired.overflowY, '');
  const mutant = await page.evaluate(trace, 'lifetimeMutant');
  assert.equal(mutant.retired.overflowY, 'auto');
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
