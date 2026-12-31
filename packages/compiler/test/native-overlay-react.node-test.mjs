import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { authoredSource } from './fixtures/authoring-source.mjs';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);

function overlayProgram({ portal = false, container = false, extra = '' } = {}) {
  const source = `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'overlay-probe', setup(def) {
      const open = def.state.define<boolean>('open', { initialize: () => false });
      const props = def.props.define({ destination: { type: 'string', default: '' } });
      const toggle = def.action('toggle', (run) => { run.set(open, !run.get(open)); });
      def.expose.state('open', open);
      def.expose.action('toggle', toggle);
      def.view.overlay({ open${portal ? ', portal: true' : ''}${container ? ', container: props.destination' : ''} });
      ${extra}
      return (view) => view.el('section', {}, [view.el('span', {}, [view.get(open) ? 'Open' : 'Closed'])]);
    } });`;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'OverlayProbe' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function compositeProgram() {
  const source = `import { asFocusScope, definePrototype, tw, type DismissReason, type PositionSample } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'composite-overlay-probe', setup(def) {
      const props = def.props.define({
        open: { type: 'boolean', default: false },
        destination: { type: 'string', default: '' },
        exitMs: { type: 'number', default: 50 },
      });
      const positioned = def.expose.event<PositionSample>('positioned');
      const dismissed = def.expose.event<DismissReason>('dismissed');
      def.view.overlay({ open: props.open, portal: true, container: props.destination });
      const presence = def.view.presence({ present: props.open, mode: 'transition', duration: props.exitMs });
      def.expose.action('hide', def.action('hide', () => presence.setPresent(false)));
      def.expose.action('show', def.action('show', () => presence.setPresent(true)));
      def.view.boundary({
        closeOnEscape: true,
        closeOnOutsidePress: true,
        closeOnFocusOutside: true,
        onDismiss: def.action<[DismissReason], void>('dismiss', (run, reason) => {
          run.emit(dismissed, reason);
        }),
      });
      asFocusScope({ entry: 'first', restore: 'trigger', trap: false, loop: true });
      def.view.positioning({
        placement: 'bottom',
        align: 'start',
        sideOffset: 4,
        collisionPadding: 8,
        avoidCollisions: true,
        strategy: 'fixed',
        onSample: def.action<[PositionSample], void>('measure', (run, sample) => run.emit(positioned, sample)),
      });
      return (view) => view.el('section', { style: tw('layer') }, [view.el('button', {}, ['inside'])]);
    } });`;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'CompositeOverlay' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function bundleComposite(moduleText) {
  const resolveDir = fileURLToPath(new URL('../', import.meta.url));
  const result = await build({
    stdin: {
      contents: `import { createElement } from "react";
        import { createRoot } from "react-dom/client";
        import { flushSync } from "react-dom";
        import { CompositeOverlay } from "generated:composite";
        const root = createRoot(document.getElementById("app"));
        window.compositeRef = { current: null };
        window.renderComposite = (props) => flushSync(() => root.render(createElement(CompositeOverlay, { ...props, ref: window.compositeRef })));
        window.hideComposite = () => flushSync(() => window.compositeRef.current.hide());
        window.showComposite = () => flushSync(() => window.compositeRef.current.show());
        window.disposeComposite = () => root.unmount();`,
      loader: 'ts',
      resolveDir,
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'harness',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'composite-generated',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path: specifier }) => ({
            path: specifier.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, () => ({
            contents: moduleText,
            loader: 'ts',
            resolveDir,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

test('a single root overlay lowers natively on React through the target realization', () => {
  const ir = overlayProgram({ portal: true, container: true });
  assert.deepEqual(
    ir.capabilities.map((cap) => cap.kind),
    ['overlay']
  );
  const unit = analyzeComponent(ir, 'react');
  assert.equal(localModuleBlocker(unit), undefined);

  const generated = emitReact(ir);
  assert.match(
    generated,
    /import \{ ViewGeometry \} from "@proto\.ui\/compiler\/support\/view-geometry";/
  );
  assert.match(
    generated,
    /import \{ OverlaySurface \} from "@proto\.ui\/compiler\/support\/overlay";/
  );
  assert.match(generated, /import \{ createPortal \} from "react-dom";/);
  assert.match(generated, /const \[\$geometry\] = useState\(\(\) => new ViewGeometry\(\)\);/);
  assert.match(generated, /const \[\$overlay\] = useState\(\(\) => new OverlaySurface\(\)\);/);
  assert.match(
    generated,
    /const \[\$portalOwner, \$setPortalOwner\] = useState<HTMLElement \| null>\(null\);/
  );
  assert.match(generated, /\$geometry\.attach\(_root, \$signal, undefined\);/);
  assert.match(
    generated,
    /\$overlay\.attach\(\$geometry, _root, \$overlay\.owner as HTMLElement, \$signal, \(\) => \{/
  );
  assert.match(generated, /useInsertionEffect\(\(\) => \{\s+\$geometry\.land\(\);/);
  assert.match(generated, /\$overlay\.project\(\);/);
  assert.match(generated, /\$geometry\.commitRender\(\$rendered\);/);
  assert.match(generated, /createElement\(Fragment, null, createElement\("span", \{/);
  assert.match(generated, /\$overlay\.target\(\$portalOwner\)/);
  assert.match(generated, /open:\s*([A-Za-z0-9_$]+),\s*shown:\s*\1/);
  assert.match(generated, /portal:\s*[A-Za-z0-9_$]+,\s*container:\s*[A-Za-z0-9_$]+/);
  assert.match(generated, /\? \[[\s\S]*: \[\]/);
  assert.doesNotMatch(generated, /\bbindInputView\b/);
  typecheckNativeModule(generated, 'react');
});

test('overlay readers include only the inputs declared on the capability', () => {
  const ir = overlayProgram();
  const generated = emitReact(ir);
  assert.match(generated, /open:\s*([A-Za-z0-9_$]+),\s*shown:\s*\1/);
  assert.doesNotMatch(generated, /\bportal:/);
  assert.doesNotMatch(generated, /\bcontainer:/);
});

test('overlay composes with positioning and rejects an unsupported companion', () => {
  const sibling = overlayProgram({ extra: 'def.view.positioning({ x: 1, y: 2 });' });
  assert.deepEqual(
    sibling.capabilities.map((cap) => cap.kind),
    ['overlay', 'positioning']
  );

  const generated = emitReact(sibling);
  assert.match(generated, /position:\s*\{/);
  assert.doesNotMatch(generated, /\$bindInputs/);
  typecheckNativeModule(generated, 'react');

  const unsupported = overlayProgram({
    extra: 'def.view.positioning({ x: 1, y: 2 }); def.view.geometry({ revision: 1 });',
  });
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    assert.equal(
      localModuleBlocker(analyzeComponent(unsupported, target)),
      'overlay with geometry on one root'
    );
    assert.throws(() => emit(unsupported), /does not lower this component/);
  }

  const ir = overlayProgram();
  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    assert.match(emit(ir), /OverlaySurface/, target);
  }
});

test('placement, focus entry and focus reason follow handles of exactly their choices', () => {
  const probe = (options) =>
    overlayProgram({
      extra: `const chosen = def.props.define({ side: { type: 'enum', options: [${options}], default: 'bottom' } });
      const by = def.derive('by', (read) => (read.get(open) ? 'pointer' : 'keyboard'));
      def.view.positioning({ placement: chosen.side, align: 'start' });
      const at = def.derive('at', (read) => (read.get(open) ? 'container' : 'manual'));
      def.view.focusScope({ entry: at, reason: by });`,
    });
  const produced = probe(`'top', 'bottom'`);
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    const generated = emit(produced);
    assert.match(generated, /placement: (?!")/, target);
    assert.match(generated, /reason: (?!")/, target);
    assert.match(generated, /entry: (?!")/, target);
    if (target === 'react') typecheckNativeModule(generated, 'react');
  }
  assert.throws(() => probe(`'middle', 'bottom'`), /PUI_TYPESCRIPT_2322.*middle/);
});

test('a composed React overlay surface lowers Panel natively with shared geometry and regions', () => {
  const panel = authoredSource(
    new URL('./fixtures/authoring-overlay/overlay.proto.ts.txt', import.meta.url),
    'Panel',
    'Panel'
  );
  assert.equal(panel.status, 'produced', JSON.stringify(panel.diagnostics));
  const unit = analyzeComponent(panel.component, 'react');
  assert.equal(localModuleBlocker(unit), undefined);

  const generated = emitReact(panel.component);
  assert.doesNotMatch(generated, /\$bindInputs/);
  assert.equal((generated.match(/new ViewGeometry\(\)/g) ?? []).length, 1);
  assert.match(generated, /new OverlaySurface\(\)/);
  assert.match(generated, /new StructuralPresence\(\)/);
  assert.match(generated, /new PartParticipant</);
  assert.match(generated, /surfacesOf\("opener"\)/);
  assert.match(generated, /shown:\s*\$presence\.keepsContent\([^,\n]+,\s*[^,\n]+\)/);
  assert.match(generated, /position:\s*\{/);
  assert.match(generated, /scope:\s*\{/);
  assert.match(generated, /boundary:\s*\{/);
  assert.match(generated, /placement:\s*"bottom"/);
  assert.match(generated, /entry:\s*"first"/);
  assert.match(generated, /closeOnEscape:\s*true/);
  assert.match(generated, /observeNativeAction\(dismiss\(\$sample\)\)/);
  assert.match(generated, /observeNativeAction\(measure\(\$sample\)\)/);
  assert.match(generated, /\$overlay\.project\(\);/);
  assert.match(generated, /\$geometry\.commitRender\(\$rendered\);/);
  typecheckNativeModule(generated, 'react');

  const dialog = authoredSource(
    new URL('./fixtures/authoring-overlay/overlay.proto.ts.txt', import.meta.url),
    'Dialog',
    'Dialog'
  );
  assert.equal(dialog.status, 'produced', JSON.stringify(dialog.diagnostics));
  assert.equal(localModuleBlocker(analyzeComponent(dialog.component, 'react')), undefined);
  const dialogGenerated = emitReact(dialog.component);
  assert.doesNotMatch(dialogGenerated, /\$bindInputs/);
  assert.doesNotMatch(dialogGenerated, /position:\s*\{/);
  typecheckNativeModule(dialogGenerated, 'react');
});

test('native composite overlay executes portal, focus, boundary and positioning in Chromium', async (t) => {
  const ir = compositeProgram();
  const generated = emitReact(ir);
  assert.doesNotMatch(generated, /\$bindInputs/);
  assert.match(generated, /position:\s*\{/);
  assert.match(generated, /scope:\s*\{/);
  assert.match(generated, /boundary:\s*\{/);
  typecheckNativeModule(generated, 'react');

  const directory = await mkdtemp(path.join(tmpdir(), 'proto-composite-overlay-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const bundle = await bundleComposite(generated);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
  t.after(() => page.close());
  await page.setContent(
    '<style>.layer{width:160px;min-height:30px;background:white}</style><main id="app"></main><div id="destination"></div><button id="outside">outside</button>'
  );
  await page.addScriptTag({ content: bundle });
  const settle = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    );
  const render = (open, destination = '') =>
    page.evaluate(
      ({ open, destination }) => {
        window.positioned ??= [];
        window.dismissed ??= [];
        window.renderComposite({
          open,
          destination,
          exitMs: 50,
          onPositioned: (sample) => window.positioned.push(sample),
          onDismissed: (reason) => window.dismissed.push(reason),
        });
      },
      { open, destination }
    );

  await page.evaluate(() => {
    window.positioned = [];
    window.dismissed = [];
  });
  await render(false);
  await settle();
  assert.equal(await page.locator('body section.layer:not([hidden])').count(), 0);

  await render(true);
  await settle();
  await settle();
  assert.equal(await page.locator('body section.layer:not([hidden])').count(), 1);
  assert.equal(await page.locator('section.layer button').textContent(), 'inside');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'inside');
  const sample = await page.evaluate(() => window.positioned.at(-1));
  assert.ok(sample && typeof sample.x === 'number' && typeof sample.y === 'number');
  assert.equal(sample.placement, 'bottom');

  await page.keyboard.press('Escape');
  await settle();
  assert.deepEqual(await page.evaluate(() => window.dismissed), ['escape']);
  await page.locator('#outside').click();
  await settle();
  assert.deepEqual(await page.evaluate(() => window.dismissed), ['escape', 'outside.press']);

  await render(true, 'destination');
  await settle();
  await settle();
  assert.equal(await page.locator('#destination section.layer:not([hidden])').count(), 1);

  await page.evaluate(() => window.hideComposite());
  await settle();
  assert.equal(await page.locator('#destination section.layer:not([hidden])').count(), 0);
  await page.evaluate(() => window.showComposite());
  await settle();
  await settle();
  assert.equal(await page.locator('#destination section.layer:not([hidden])').count(), 1);
  assert.deepEqual(errors, []);
});
