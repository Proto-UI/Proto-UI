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
import { lowerLocalModule } from '../src/emit/typescript-local.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
const lowerLocalReact = (unit) => lowerLocalModule(unit, reactLocalBinding);
import { printFile } from '../src/emit/typescript-ast.ts';
import { emitReact } from '../src/targets/react.ts';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const preamble = `import { createContextKey, definePrototype } from '@proto.ui/core/authoring';`;
const counterSource = `${preamble}
import type { ActionContext, StateHandle } from '@proto.ui/core/authoring';
function add(value: number, increment: number) { return value + increment; }
function advance(run: ActionContext, count: StateHandle<number>, seed: StateHandle<number>, reached: StateHandle<boolean>) {
  if (run.get(count) === 4) {
    run.set(count, add(run.get(count), run.get(seed)));
    run.set(reached, true);
    return;
  }
  run.set(count, add(run.get(count), run.get(seed)));
}
function label(value: number): string {
  const saved = value;
  if (saved >= 10) return 'ten';
  if (saved === 7) return 'seven';
  return 'four';
}
export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } }, name: 'ast-counter', setup(def) {
  const seed = def.state.define<number>('seed', { initialize: () => 2 });
  const count = def.state.define<number>('_props', { initialize: read => add(read.get(seed), 2) });
  const reached = def.state.define<boolean>('reached', { initialize: () => false });
  const increment = def.action('increment', run => {
    advance(run, count, seed, reached);
    run.set(count, add(run.get(count), 1));
  });
  def.event.on('press.commit', increment);
  return view => [label(view.get(count)), view.get(reached) ? ':yes' : ':no'];
} });`;

async function authored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-ast-source-'));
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

function syntheticTree(file) {
  let statements = 0;
  const visit = (node) => {
    assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source position`);
    assert.equal(node.end, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source end`);
    assert.ok(
      node.flags & ts.NodeFlags.Synthesized,
      `${ts.SyntaxKind[node.kind]} is not a synthetic target node`
    );
    if (ts.isStatement(node)) statements++;
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(
    statements > 10,
    'The synthetic tree includes component control flow, not only a wrapper.'
  );
}

test('local React lowering produces a complete synthetic TypeScript tree', async (t) => {
  const ir = await authored(t, counterSource, 'Counter');
  const unit = analyzeComponent(ir, 'react');
  assert.equal(unit.bodies.get(ir.id).localOnly, true);
  const file = lowerLocalReact(unit);
  assert.ok(file);
  syntheticTree(file);
  const control = new Set();
  const visit = (node) => {
    if (ts.isLabeledStatement(node) || ts.isBreakStatement(node)) control.add(node.kind);
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.deepEqual(
    control,
    new Set([ts.SyntaxKind.LabeledStatement, ts.SyntaxKind.BreakStatement])
  );
  const source = printFile(file);
  assert.equal(emitReact(ir), source);
  assert.deepEqual(
    file.statements
      .filter(ts.isImportDeclaration)
      .map((statement) => statement.moduleSpecifier.text)
      .sort(),
    ['@proto.ui/compiler/support/root-surface', 'react']
  );
  assert.equal(
    file.statements
      .filter(ts.isFunctionDeclaration)
      .some((statement) => statement.name.text === 'Counter'),
    true
  );
});

test('unreachable statements do not resurrect helpers excluded from reachability', async (t) => {
  for (const body of [
    `return 'live'; return unreachable();`,
    `if (value) { return 'live'; } else { return 'other'; } return unreachable();`,
  ]) {
    const ir = await authored(
      t,
      `${preamble}
      function unreachable(): string { return 'dead'; }
      function label(value: boolean): string { ${body} }
      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'ast-unreachable', setup(def) {
        const flag = def.state.define<boolean>('flag', { initialize: () => true });
        return view => label(view.get(flag));
      } });`,
      'Reachable'
    );
    const unit = analyzeComponent(ir, 'react');
    const dead = ir.behaviors.find((behavior) => behavior.binding.name === 'unreachable');
    assert.ok(dead);
    assert.equal(unit.bodies.get(ir.id).reachedBehaviors.has(dead.binding.id), false);
    const output = emitReact(ir);
    const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-ast-dead-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const compilerTarget = path.join(directory, 'node_modules', '@proto.ui/compiler');
    await mkdir(path.dirname(compilerTarget), { recursive: true });
    await symlink(compiler, compilerTarget, 'dir');
    const feedbackTarget = path.join(directory, 'node_modules', '@proto.ui/module-feedback');
    await mkdir(path.dirname(feedbackTarget), { recursive: true });
    await symlink(
      fileURLToPath(new URL('../../modules/feedback/', import.meta.url)),
      feedbackTarget,
      'dir'
    );
    for (const name of ['react', '@types/react']) {
      const target = path.join(directory, 'node_modules', name);
      await mkdir(path.dirname(target), { recursive: true });
      await symlink(path.dirname(require.resolve(`${name}/package.json`)), target, 'dir');
    }
    const entry = path.join(directory, 'generated.ts');
    await writeFile(entry, output);
    const diagnostics = ts.getPreEmitDiagnostics(
      ts.createProgram([entry], {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        types: [],
        strict: true,
        noEmit: true,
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
    const commonjs = ts.transpileModule(output, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', commonjs)(require, module, module.exports);
    const { createElement } = require('react');
    const { renderToStaticMarkup } = require('react-dom/server');
    assert.equal(
      renderToStaticMarkup(createElement(module.exports.Reachable)),
      '<div data-pui-root-layout="contents">live</div>'
    );
  }
});

test('native AST modules type-check and preserve state, captures, slots and button behavior in Chromium', async (t) => {
  const counter = await authored(t, counterSource, 'Counter');
  const slot = await authored(
    t,
    `${preamble}
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'ast-content', setup() { return view => view.slot(); } });`,
    'Content'
  );
  assert.ok(lowerLocalReact(analyzeComponent(slot, 'react')));
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-ast-consumer-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const compilerTarget = path.join(directory, 'node_modules', '@proto.ui/compiler');
  await mkdir(path.dirname(compilerTarget), { recursive: true });
  await symlink(compiler, compilerTarget, 'dir');
  const feedbackTarget = path.join(directory, 'node_modules', '@proto.ui/module-feedback');
  await mkdir(path.dirname(feedbackTarget), { recursive: true });
  await symlink(
    fileURLToPath(new URL('../../modules/feedback/', import.meta.url)),
    feedbackTarget,
    'dir'
  );
  for (const name of ['react', 'react-dom', '@types/react', '@types/react-dom']) {
    const target = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(target), { recursive: true });
    await symlink(path.dirname(require.resolve(`${name}/package.json`)), target, 'dir');
  }
  await writeFile(path.join(directory, 'counter.ts'), emitReact(counter));
  await writeFile(path.join(directory, 'content.ts'), emitReact(slot));
  const entry = path.join(directory, 'client.tsx');
  await writeFile(
    entry,
    `
    import { Activity, StrictMode } from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { Counter } from './counter';
    import { Content } from './content';
    const container = document.getElementById('app')!;
    const root = createRoot(container);
    let submits = 0, hidden = false, generation = 0;
    function render() { flushSync(() => root.render(<StrictMode>
      <form onSubmit={event => { event.preventDefault(); submits++; }}>
        <Activity mode={hidden ? 'hidden' : 'visible'}><Counter key={generation} /></Activity>
        <Content><input aria-label="retained input" defaultValue="kept" /></Content>
      </form>
    </StrictMode>)); }
    const api = {
      state() { return { text: container.querySelector('button')!.textContent,
        type: container.querySelector('button')!.type, submits }; },
      twice() { flushSync(() => { container.querySelector('button')!.click(); container.querySelector('button')!.click(); }); },
      hide() { hidden = true; render(); }, reveal() { hidden = false; render(); },
      replace() { generation++; render(); },
      rerender() { render(); },
      unmount() { flushSync(() => root.unmount()); },
    };
    declare global { interface Window { astConsumer: typeof api } }
    window.astConsumer = api; render();
  `
  );
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([entry], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      types: [],
      strict: true,
      noEmit: true,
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
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  assert.deepEqual(await page.evaluate(() => window.astConsumer.state()), {
    text: 'four:no',
    type: 'button',
    submits: 0,
  });
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => window.astConsumer.state()), {
    text: 'seven:yes',
    type: 'button',
    submits: 0,
  });
  await page.evaluate(() => window.astConsumer.replace());
  await page.evaluate(() => window.astConsumer.twice());
  assert.deepEqual(await page.evaluate(() => window.astConsumer.state()), {
    text: 'ten:yes',
    type: 'button',
    submits: 0,
  });
  await page.getByLabel('retained input').fill('edited');
  await page.evaluate(() => window.astConsumer.rerender());
  assert.equal(await page.getByLabel('retained input').inputValue(), 'edited');
  await page.evaluate(() => window.astConsumer.hide());
  await page.getByRole('button').waitFor({ state: 'hidden' });
  await page.evaluate(() => window.astConsumer.reveal());
  assert.equal(await page.getByRole('button').textContent(), 'ten:yes');
  await page.evaluate(() => window.astConsumer.replace());
  assert.equal(await page.getByRole('button').textContent(), 'four:no');
  await page.evaluate(() => window.astConsumer.unmount());
  assert.equal(await page.locator('#app').innerHTML(), '');
  assert.deepEqual(errors, []);
});

test('native React modules retain readonly input, Context and lifecycle behavior', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-ast-boundaries-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [name, source] of [
    ['@proto.ui/compiler', compiler],
    [
      '@proto.ui/module-feedback',
      fileURLToPath(new URL('../../modules/feedback/', import.meta.url)),
    ],
    ...['react', 'react-dom', '@types/react', '@types/react-dom'].map((name) => [
      name,
      path.dirname(require.resolve(`${name}/package.json`)),
    ]),
  ]) {
    const target = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(target), { recursive: true });
    await symlink(source, target, 'dir');
  }
  const sources = {
    Input: `${preamble} export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'ast-input-boundary', setup(def) {
      const props = def.props.define({ label: { type: 'string', default: 'input' } });
      return view => view.get(props.label);
    } });`,
    Reader: `${preamble} export const LEVEL = createContextKey<number>('level');
      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'ast-context-boundary', setup(def) {
        const level = def.context.consume(LEVEL);
        return view => view.get(level) === 1 ? 'one' : 'many';
      } });`,
    Lifecycle: `${preamble} export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'ast-lifetime-boundary', setup(def) {
      const closed = def.state.define<boolean>('closed', { initialize: () => false });
      const close = def.action('close', run => { run.set(closed, true); });
      def.lifecycle.onUnmounted(close);
      return view => view.get(closed) ? 'closed' : 'open';
    } });`,
  };
  const generated = {};
  for (const [name, source] of Object.entries(sources)) {
    const ir = await authored(t, source, name);
    const unit = analyzeComponent(ir, 'react');
    assert.equal(unit.bodies.get(ir.id).localOnly, false);
    assert.ok(lowerLocalReact(unit), `${name} uses the native module backend`);
    generated[name] = emitReact(ir, { minimumReact: '19.2' });
    await writeFile(path.join(directory, `${name}.ts`), generated[name]);
  }
  const entry = path.join(directory, 'client.tsx');
  await writeFile(
    entry,
    `
    import { Activity } from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { Input } from './Input';
    import { LEVEL, Reader } from './Reader';
    import { Lifecycle } from './Lifecycle';
    const root = createRoot(document.getElementById('app')!);
    let label: string | undefined, hidden = false;
    let level = LEVEL.createProvider(1);
    const oldLevel = level;
    function render() { flushSync(() => root.render(<>
      <section id="input"><Input {...(label === undefined ? {} : {label})}/></section>
      <section id="context"><LEVEL.Provider value={level}><Reader /></LEVEL.Provider></section>
      <section id="lifecycle"><Activity mode={hidden ? 'hidden' : 'visible'}><Lifecycle /></Activity></section>
    </>)); }
    const api = {
      update() { label = 'updated'; render(); flushSync(() => level.publish(2)); },
      rebind() { level = LEVEL.createProvider(1); render(); flushSync(() => oldLevel.publish(3)); },
      hide() { hidden = true; render(); }, show() { hidden = false; render(); },
      unmount() { flushSync(() => root.unmount()); },
    };
    declare global { interface Window { astBoundary: typeof api } }
    window.astBoundary = api; render();
  `
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  async function runBoundaryTrace() {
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
    const page = await browser.newPage();
    try {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setContent('<main id="app"></main>');
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const initial = [
        await page.locator('#input').textContent(),
        await page.locator('#context').textContent(),
        await page.locator('#lifecycle').textContent(),
      ];
      await page.evaluate(() => window.astBoundary.update());
      const afterUpdate = [
        await page.locator('#input').textContent(),
        await page.locator('#context').textContent(),
      ];
      await page.evaluate(() => window.astBoundary.rebind());
      const afterRebind = await page.locator('#context').textContent();
      await page.evaluate(() => window.astBoundary.hide());
      await page.locator('#lifecycle span').waitFor({ state: 'hidden' });
      await page.evaluate(() => window.astBoundary.show());
      const afterShow = await page.locator('#lifecycle').textContent();
      await page.evaluate(() => window.astBoundary.unmount());
      const empty = await page.locator('#app').innerHTML();
      return { initial, afterUpdate, afterRebind, afterShow, empty, errors };
    } finally {
      await page.close();
    }
  }

  assert.deepEqual(await runBoundaryTrace(), {
    initial: ['input', 'one', 'open'],
    afterUpdate: ['updated', 'many'],
    afterRebind: 'one',
    afterShow: 'closed',
    empty: '',
    errors: [],
  });

  // Negative control 1: bypassing useContextSnapshot leaves Context subscription dead on publish.
  const snapshotCall = 'useContextSnapshot(context_level)';
  assert.equal(generated.Reader.split(snapshotCall).length, 2);
  await writeFile(
    path.join(directory, 'Reader.ts'),
    generated.Reader.replace(snapshotCall, 'context_level.getSnapshot()')
  );
  let unsubscribedTrace;
  try {
    unsubscribedTrace = await runBoundaryTrace();
  } finally {
    await writeFile(path.join(directory, 'Reader.ts'), generated.Reader);
  }
  assert.equal(unsubscribedTrace.initial[1], 'one');
  assert.equal(unsubscribedTrace.afterUpdate[1], 'one');
  assert.deepEqual(unsubscribedTrace.errors, []);

  // Order pin (#2662): the insertion effect that unbinds the view is declared before the
  // $owner lease, so unmount runs view cleanup while the owner is live and then releases it.
  // React runs each effect cleanup in its own try/catch, so a throwing view cleanup cannot
  // skip the owner's own release; #2736's try/finally was dead and is gone. Static pin.
  const bindCleanup = '    useInsertionEffect(() => () => $bindView(null), [$bindView]);\n';
  const ownerLease = '    const $owner = useRetainedInputs(undefined);\n';
  assert.equal(generated.Lifecycle.split(bindCleanup + ownerLease).length, 2);

  // Negative control 2: without the view cleanup bound to the root ref, Activity hide no longer
  // closes the owner. (#2662 swapped the $owner lease and $bindView insertion effects instead,
  // but Activity hide detaches the ref without destroying insertion effects, so that order is
  // unobservable here and the mutant traced exactly like the real module.)
  const viewCleanup =
    'bindReattachableViewEpoch(undefined, () => observeCallback(close(dispatchViewCleanup)))';
  assert.equal(generated.Lifecycle.split(viewCleanup).length, 2);
  await writeFile(
    path.join(directory, 'Lifecycle.ts'),
    generated.Lifecycle.replace(viewCleanup, 'bindReattachableViewEpoch(undefined, () => {})')
  );
  let lostCleanupTrace;
  try {
    lostCleanupTrace = await runBoundaryTrace();
  } finally {
    await writeFile(path.join(directory, 'Lifecycle.ts'), generated.Lifecycle);
  }
  assert.equal(lostCleanupTrace.initial[2], 'open');
  assert.equal(lostCleanupTrace.afterShow, 'open');
  assert.deepEqual(lostCleanupTrace.errors, []);
});
