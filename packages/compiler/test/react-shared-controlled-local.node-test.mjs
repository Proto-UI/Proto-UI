import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { lowerLocalModule, supportsLocalModule } from '../src/emit/typescript-local.ts';
import { printFile } from '../src/emit/typescript-ast.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { dynamicSelection } from './fixtures/backend-programs.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const preamble = `import { definePrototype } from '@proto.ui/core/authoring';`;

const sharedControlledSource = `${preamble}
export default definePrototype({
  name: 'shared-controlled-local',
  setup(def) {
    const props = def.props.define({
      primary: { type: 'string', optional: true, controlMode: 'dynamic' },
      override: { type: 'string', optional: true, controlMode: 'dynamic' },
      tag: { type: 'string', default: 'v1' },
    });
    const selected = def.state.define<string>('selected', {
      initialize: () => 'default',
    });
    const requestPrimary = def.expose.event<string>('requestPrimary');
    const requestOverride = def.expose.event<string>('requestOverride');
    def.expose.controlled(props.primary, requestPrimary, selected);
    def.expose.controlled(props.override, requestOverride, selected);
    const choose = def.action<[next: string], void>('choose', (run, next) => {
      run.set(selected, next);
      run.emit(requestPrimary, next);
      run.emit(requestOverride, next);
    });
    def.expose.state('selected', selected);
    def.expose.action('choose', choose);
    return (view) => view.el('span', {}, [view.get(props.tag), ':', view.get(selected)]);
  },
});`;

const numericSharedSource = `${preamble}
export default definePrototype({
  name: 'shared-numeric-local',
  setup(def) {
    const props = def.props.define({
      first: { type: 'number', optional: true, controlMode: 'dynamic' },
      second: { type: 'number', optional: true, controlMode: 'dynamic' },
    });
    const value = def.state.define<number>('value', { initialize: () => 0 });
    const firstChange = def.expose.event<number>('firstChange');
    const secondChange = def.expose.event<number>('secondChange');
    def.expose.controlled(props.first, firstChange, value);
    def.expose.controlled(props.second, secondChange, value);
    def.expose.state('value', value);
    return (view) => view.el('span', {}, [view.get(value) === 0 ? 'zero' : 'other']);
  },
});`;

const fixedAndSharedSource = `${preamble}
export default definePrototype({
  name: 'fixed-and-shared-local',
  setup(def) {
    const props = def.props.define({
      locked: { type: 'boolean', optional: true, controlMode: 'fixed-instance' },
      primary: { type: 'string', optional: true, controlMode: 'dynamic' },
      override: { type: 'string', optional: true, controlMode: 'dynamic' },
    });
    const selected = def.state.define<string>('selected', { initialize: () => 'default' });
    const lockedChange = def.expose.event<boolean>('lockedChange');
    const requestPrimary = def.expose.event<string>('requestPrimary');
    const requestOverride = def.expose.event<string>('requestOverride');
    def.expose.controlled(props.locked, lockedChange);
    def.expose.controlled(props.primary, requestPrimary, selected);
    def.expose.controlled(props.override, requestOverride, selected);
    def.expose.state('selected', selected);
    return (view) => view.el('span', {}, [view.get(selected)]);
  },
});`;

const observedSharedSource = `${preamble}
export default definePrototype({
  name: 'observed-shared-local',
  setup(def) {
    const props = def.props.define({
      primary: { type: 'string', optional: true, controlMode: 'dynamic' },
      override: { type: 'string', optional: true, controlMode: 'dynamic' },
    });
    const selected = def.state.define<string>('selected', { initialize: () => 'default' });
    const requestPrimary = def.expose.event<string>('requestPrimary');
    const requestOverride = def.expose.event<string>('requestOverride');
    const noticed = def.expose.event<string>('noticed');
    def.expose.controlled(props.primary, requestPrimary, selected);
    def.expose.controlled(props.override, requestOverride, selected);
    def.observe(
      selected,
      def.action('notice', (run) => {
        run.emit(noticed, run.get(selected));
      })
    );
    def.expose.state('selected', selected);
    return (view) => view.el('span', {}, [view.get(selected)]);
  },
});`;

async function authored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-shared-controlled-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = path.join(directory, 'entry.ts');
  await writeFile(fileName, contents);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: directory,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function sharedDynamicSelection() {
  const ir = dynamicSelection();
  const { source } = ir;
  ir.id = 'shared-dynamic-selection';
  ir.name = 'SharedDynamicSelection';
  ir.props = [
    ...ir.props,
    { id: 'override', name: 'override', type: 'data:0', controlMode: 'dynamic', source },
  ];
  ir.signals = [
    ...ir.signals,
    { id: 'overrideRequest', name: 'overrideRequest', type: 'text', source },
  ];
  ir.controlled = [
    ...ir.controlled,
    { prop: 'override', local: 'accepted', signal: 'overrideRequest', source },
  ];
  return ir;
}

function assertSyntheticTree(file) {
  const visit = (node) => {
    assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source position`);
    assert.equal(node.end, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source end`);
    assert.ok(
      node.flags & ts.NodeFlags.Synthesized,
      `${ts.SyntaxKind[node.kind]} is not a synthetic target node`
    );
    ts.forEachChild(node, visit);
  };
  visit(file);
}

test('multiple dynamic controlled props sharing one local state lower natively on React', async (t) => {
  const sharedIr = await authored(t, sharedControlledSource, 'SharedControlled');
  const numericIr = await authored(t, numericSharedSource, 'SharedNumeric');
  const fixedIr = await authored(t, fixedAndSharedSource, 'FixedAndShared');
  const observedIr = await authored(t, observedSharedSource, 'ObservedShared');
  const directIr = sharedDynamicSelection();

  const reactUnit = analyzeComponent(sharedIr, 'react');
  assert.equal(supportsLocalModule(reactUnit), false, 'requires explicit opt-in');
  assert.equal(supportsLocalModule(reactUnit, { sharedControlledLocals: true }), true);
  assert.equal(
    supportsLocalModule(analyzeComponent(numericIr, 'react'), { sharedControlledLocals: true }),
    true
  );
  assert.equal(
    supportsLocalModule(analyzeComponent(fixedIr, 'react'), { sharedControlledLocals: true }),
    true
  );
  assert.equal(
    supportsLocalModule(analyzeComponent(directIr, 'react'), { sharedControlledLocals: true }),
    true
  );

  // #2653 lowers observers of input-driven locals natively, so an observed shared local is
  // admitted too; its notices are checked in React DOM below. Synchronous targets remain
  // bounded outside this slice.
  assert.equal(
    supportsLocalModule(analyzeComponent(observedIr, 'react'), { sharedControlledLocals: true }),
    true
  );
  for (const target of ['vue2', 'vue3']) {
    const unit = analyzeComponent(sharedIr, target);
    assert.equal(supportsLocalModule(unit), false, target);
    assert.equal(supportsLocalModule(unit, { sharedControlledLocals: true }), false, target);
  }
  assert.equal(supportsLocalModule(analyzeComponent(sharedIr, 'web-components')), false);

  // Vue 2 rejects multiple controlled models at host validation; Vue 3 stays on its fallback path.
  assert.throws(() => emitVue2(sharedIr), { code: 'host-lowering' });
  assert.match(emitVue3(sharedIr), /SharedControlled/);

  // Guard that React emission uses direct AST lowering without touching CodeWriter.
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('Legacy CodeWriter was reached for shared dynamic controlled local');
    });
  }

  const ast = lowerLocalModule(reactUnit, (ctx) => reactLocalBinding(ctx, true), {
    identifierExports: true,
    keyedChildren: true,
    sharedControlledLocals: true,
  });
  assert.ok(ast);
  assertSyntheticTree(ast);

  const generated = emitReact(sharedIr);
  assert.equal(generated, printFile(ast));
  assert.match(
    generated,
    /import \{ useInputState \} from "@proto\.ui\/compiler\/support\/react";/
  );
  assert.match(generated, /function initialize_selected\(/);
  assert.match(generated, /function initialize_selected_2\(/);
  assert.match(
    generated,
    /\$after\.override\.kind === "present"[\s\S]*?\$after\.primary\.kind === "present"/
  );
  assert.doesNotMatch(generated, /\breadSharedControlledInputs\b/);

  const trusted = emitReact(sharedIr, { trustedHostTypes: true, minimumReact: '19.2' });
  const numeric = emitReact(numericIr);
  const numericTrusted = emitReact(numericIr, { trustedHostTypes: true });
  assert.match(numeric, /Object\.is\(\$before\.first\.value, \$after\.first\.value\)/);
  assert.match(numeric, /Object\.is\(\$before\.second\.value, \$after\.second\.value\)/);

  const fixed = emitReact(fixedIr);
  assert.match(fixed, /useFixedInputs\(/);
  assert.match(fixed, /useInputState\(/);

  const direct = emitReact(directIr);
  assert.match(direct, /selection-refused/);

  const observed = emitReact(observedIr);
  assert.match(observed, /useInputState\(/);

  typecheckNativeModule(
    [generated, trusted, numeric, numericTrusted, fixed, direct, observed],
    'react'
  );
});

test('shared dynamic controlled locals preserve precedence, withdrawal, action writes and rollback in React DOM', async (t) => {
  const sharedIr = await authored(t, sharedControlledSource, 'SharedControlled');
  const observedIr = await authored(t, observedSharedSource, 'ObservedShared');
  const directIr = sharedDynamicSelection();

  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-shared-controlled-dom-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [name, source] of [
    ['@proto.ui/compiler', compiler],
    ...['react', 'react-dom', '@types/react', '@types/react-dom'].map((pkg) => [
      pkg,
      path.dirname(require.resolve(`${pkg}/package.json`)),
    ]),
  ]) {
    const target = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(target), { recursive: true });
    await symlink(source, target, 'dir');
  }

  await writeFile(path.join(directory, 'SharedControlled.ts'), emitReact(sharedIr));
  await writeFile(path.join(directory, 'SharedDynamicSelection.ts'), emitReact(directIr));
  await writeFile(path.join(directory, 'ObservedShared.ts'), emitReact(observedIr));

  const entry = path.join(directory, 'client.tsx');
  await writeFile(
    entry,
    `
    import { StrictMode, createRef } from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import {
      SharedControlled,
      type SharedControlledHandle,
      type SharedControlledProps,
    } from './SharedControlled';
    import {
      SharedDynamicSelection,
      type SharedDynamicSelectionHandle,
      type SharedDynamicSelectionProps,
    } from './SharedDynamicSelection';
    import { ObservedShared, type ObservedSharedProps } from './ObservedShared';

    const container = document.getElementById('app')!;
    const root = createRoot(container);
    const mainRef = createRef<SharedControlledHandle>();
    const primaryOnlyRef = createRef<SharedControlledHandle>();
    const defaultOnlyRef = createRef<SharedControlledHandle>();
    const txRef = createRef<SharedDynamicSelectionHandle>();
    let savedMain: SharedControlledHandle | null = null;
    const events: string[] = [];

    let mainProps: SharedControlledProps = {
      primary: 'alpha',
      override: 'beta',
      tag: 'v1',
      onRequestPrimary: (value) => events.push('primary:' + value),
      onRequestOverride: (value) => events.push('override:' + value),
    };
    const noticed: string[] = [];
    let observedProps: ObservedSharedProps = {
      primary: 'a',
      override: 'b',
      onNoticed: (value) => noticed.push(value),
    };
    let txProps: SharedDynamicSelectionProps = {
      selection: 'one',
      override: 'two',
      onRequest: (value) => events.push('tx-selection:' + value),
      onOverrideRequest: (value) => events.push('tx-override:' + value),
    };

    function render() {
      flushSync(() =>
        root.render(
          <StrictMode>
            <div id="main"><SharedControlled {...mainProps} ref={mainRef} /></div>
            <div id="primary-only"><SharedControlled primary="only-primary" ref={primaryOnlyRef} /></div>
            <div id="default-only"><SharedControlled ref={defaultOnlyRef} /></div>
            <div id="tx"><SharedDynamicSelection {...txProps} ref={txRef} /></div>
            <div id="observed"><ObservedShared {...observedProps} /></div>
          </StrictMode>
        )
      );
      if (mainRef.current) savedMain = mainRef.current;
    }

    const api = {
      snapshot() {
        return {
          mainText: container.querySelector('#main span')!.textContent,
          mainSelected: mainRef.current!.selected,
          primaryOnlyText: container.querySelector('#primary-only span')!.textContent,
          primaryOnlySelected: primaryOnlyRef.current!.selected,
          defaultOnlyText: container.querySelector('#default-only span')!.textContent,
          defaultOnlySelected: defaultOnlyRef.current!.selected,
          txText: container.querySelector('#tx span')!.textContent,
          txCurrent: txRef.current!.current,
          events: [...events],
        };
      },
      updateMain(patch: Partial<SharedControlledProps>) {
        mainProps = { ...mainProps, ...patch };
        render();
      },
      chooseMain(next: string) {
        let status = '';
        flushSync(() => {
          status = mainRef.current!.choose(next).status;
        });
        return status;
      },
      observed() {
        return {
          text: container.querySelector('#observed span')!.textContent,
          noticed: [...noticed],
        };
      },
      updateObserved(patch: Partial<ObservedSharedProps>) {
        observedProps = { ...observedProps, ...patch };
        render();
      },
      updateTx(patch: Partial<SharedDynamicSelectionProps>) {
        txProps = { ...txProps, ...patch };
        render();
      },
      discardTx() {
        let result: { status: string; reason?: string } = { status: '' };
        flushSync(() => {
          const outcome = txRef.current!.discard();
          result =
            outcome.status === 'failed'
              ? { status: outcome.status, reason: outcome.reason }
              : { status: outcome.status };
        });
        return result;
      },
      unmountAndChoose() {
        flushSync(() => root.unmount());
        return savedMain!.choose('after-unmount').status;
      },
    };

    declare global {
      interface Window {
        sharedControlledApi: typeof api;
      }
    }
    window.sharedControlledApi = api;
    render();
    `
  );

  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([entry], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      noEmit: true,
      types: [],
      allowImportingTsExtensions: true,
    })
  );
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (value) => value,
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );

  const bundle = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
  });

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  // Mount precedence: later declared owner wins; omitted later falls back to earlier, then default.
  assert.deepEqual(await page.evaluate(() => window.sharedControlledApi.snapshot()), {
    mainText: 'v1:beta',
    mainSelected: 'beta',
    primaryOnlyText: 'v1:only-primary',
    primaryOnlySelected: 'only-primary',
    defaultOnlyText: 'v1:default',
    defaultOnlySelected: 'default',
    txText: 'two',
    txCurrent: 'two',
    events: [],
  });

  // Withdrawing override retains beta without replaying unchanged primary ('alpha').
  await page.evaluate(() => window.sharedControlledApi.updateMain({ override: undefined }));
  assert.equal(
    (await page.evaluate(() => window.sharedControlledApi.snapshot())).mainText,
    'v1:beta'
  );
  assert.equal(
    (await page.evaluate(() => window.sharedControlledApi.snapshot())).mainSelected,
    'beta'
  );

  // Changing primary while override remains omitted adopts primary.
  await page.evaluate(() => window.sharedControlledApi.updateMain({ primary: 'gamma' }));
  assert.equal(
    (await page.evaluate(() => window.sharedControlledApi.snapshot())).mainText,
    'v1:gamma'
  );
  assert.equal(
    (await page.evaluate(() => window.sharedControlledApi.snapshot())).mainSelected,
    'gamma'
  );

  // Changing both owners in one commit folds in declaration order: override wins.
  await page.evaluate(() =>
    window.sharedControlledApi.updateMain({ primary: 'delta', override: 'epsilon' })
  );
  assert.equal(
    (await page.evaluate(() => window.sharedControlledApi.snapshot())).mainText,
    'v1:epsilon'
  );
  assert.equal(
    (await page.evaluate(() => window.sharedControlledApi.snapshot())).mainSelected,
    'epsilon'
  );

  // Changing only primary while override stays equal adopts primary without replaying override.
  await page.evaluate(() => window.sharedControlledApi.updateMain({ primary: 'zeta' }));
  assert.equal(
    (await page.evaluate(() => window.sharedControlledApi.snapshot())).mainText,
    'v1:zeta'
  );
  assert.equal(
    (await page.evaluate(() => window.sharedControlledApi.snapshot())).mainSelected,
    'zeta'
  );

  // Local action writes update rendered view, projection and emit both signals.
  assert.equal(
    await page.evaluate(() => window.sharedControlledApi.chooseMain('manual')),
    'committed'
  );
  let state = await page.evaluate(() => window.sharedControlledApi.snapshot());
  assert.equal(state.mainText, 'v1:manual');
  assert.equal(state.mainSelected, 'manual');
  assert.deepEqual(state.events, ['primary:manual', 'override:manual']);

  // Unrelated prop update retains local action write without replaying unchanged controlled props.
  await page.evaluate(() => window.sharedControlledApi.updateMain({ tag: 'v2' }));
  state = await page.evaluate(() => window.sharedControlledApi.snapshot());
  assert.equal(state.mainText, 'v2:manual');
  assert.equal(state.mainSelected, 'manual');

  // Changing override adopts its new value over the local action write.
  await page.evaluate(() => window.sharedControlledApi.updateMain({ override: 'eta' }));
  state = await page.evaluate(() => window.sharedControlledApi.snapshot());
  assert.equal(state.mainText, 'v2:eta');
  assert.equal(state.mainSelected, 'eta');

  // Transactional failure on a shared controlled local rolls back writes and signal delivery.
  assert.deepEqual(await page.evaluate(() => window.sharedControlledApi.discardTx()), {
    status: 'failed',
    reason: 'selection-refused',
  });
  state = await page.evaluate(() => window.sharedControlledApi.snapshot());
  assert.equal(state.txText, 'two');
  assert.equal(state.txCurrent, 'two');
  assert.deepEqual(state.events, ['primary:manual', 'override:manual']);

  // Updating selection on the transactional component after rollback still adopts cleanly.
  await page.evaluate(() => window.sharedControlledApi.updateTx({ selection: 'three' }));
  state = await page.evaluate(() => window.sharedControlledApi.snapshot());
  assert.equal(state.txText, 'three');
  assert.equal(state.txCurrent, 'three');

  // An observer of the shared local notices each accepted change once: both owners changing in
  // one commit fold to one notice, and an owner change that keeps the value notices nothing.
  const observedSteps = [
    [{}, 'b', []],
    [{ primary: 'c', override: 'd' }, 'd', ['d']],
    [{ primary: 'e' }, 'e', ['d', 'e']],
    [{ override: 'e' }, 'e', ['d', 'e']],
  ];
  for (const [patch, text, noticed] of observedSteps) {
    await page.evaluate((next) => window.sharedControlledApi.updateObserved(next), patch);
    assert.deepEqual(
      await page.evaluate(() => window.sharedControlledApi.observed()),
      { text, noticed },
      JSON.stringify(patch)
    );
  }

  // Disposing the owner rejects subsequent imperative dispatches.
  assert.equal(
    await page.evaluate(() => window.sharedControlledApi.unmountAndChoose()),
    'disposed'
  );
  assert.deepEqual(errors, []);
});
