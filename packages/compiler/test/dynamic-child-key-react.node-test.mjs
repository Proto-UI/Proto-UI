import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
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
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { openTabsServer } from './consumers/react/tabs-server.mjs';
import { openPage } from './fixtures/browser-page.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const bindings = {
  'fixture.load-keyed-item': { module: './keyed-loader', export: 'loadKeyedItem' },
};

const tabsSource = `
import { createContextKey, declareExtern, definePrototype } from '@proto.ui/core/authoring';

export const ACTIVE_TAB = createContextKey<string>('active-tab');

const loadTab = declareExtern<[selected: string], string>({
  name: 'fixture.load-keyed-item',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react'],
});

export const TabPanel = definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'section' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'dynamic-tab-panel',
  setup(def) {
    const active = def.context.consume(ACTIVE_TAB);
    const text = def.state.define<string>('text', { initialize: () => 'idle' });
    const load = def.task('load', { policy: 'latest' }, async (task) => {
      const requested = task.get(active);
      task.set(text, 'loading:' + requested);
      const result = await task.await(loadTab, requested);
      const current = task.get(active);
      task.set(text, result + '@' + requested + '>' + current);
    });
    const reload = def.action('reload', (run) => {
      run.start(load);
    });
    def.lifecycle.onCreated(reload);
    def.expose.state('text', text);
    def.expose.action('reload', reload);
    return (view) => view.get(text);
  },
});

export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'dynamic-tab-owner',
  setup(def) {
    const selected = def.state.define<string>('selected', { initialize: () => 'alpha' });
    const tick = def.state.define<string>('tick', { initialize: () => '0' });
    const select = def.action('select', (run, next: string) => {
      run.set(selected, next);
    });
    const bump = def.action('bump', (run) => {
      run.set(tick, '1');
    });
    def.context.provide(ACTIVE_TAB, (read) => read.get(selected));
    def.expose.state('selected', selected);
    def.expose.action('select', select);
    def.expose.action('bump', bump);
    return (view) => [
      view.get(selected),
      ':',
      view.get(tick),
      view.child(TabPanel, { key: view.get(selected), props: {} }),
    ];
  },
});
`;

const tabsWithPropsSource = `
import { createContextKey, definePrototype } from '@proto.ui/core/authoring';

export const ACTIVE_TAB = createContextKey<string>('active-tab');

export const TabPanel = definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'section' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'dynamic-tab-props-panel',
  setup(def) {
    const props = def.props.define({ label: { type: 'string', default: '' } });
    const active = def.context.consume(ACTIVE_TAB);
    return (view) => [view.get(active), view.get(props.label)];
  },
});

export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'dynamic-tab-props-owner',
  setup(def) {
    const selected = def.state.define<string>('selected', { initialize: () => 'alpha' });
    def.context.provide(ACTIVE_TAB, (read) => read.get(selected));
    return (view) => view.child(TabPanel, { key: view.get(selected), props: { label: view.get(selected) } });
  },
});
`;

const clientSource = `
import { createRef, StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { DynamicTabOwner, type DynamicTabOwnerHandle } from './DynamicTabOwner';
import { enqueue, loadHistory } from './keyed-loader';

const app = document.getElementById('app')!;
const root = createRoot(app);
const owner = createRef<DynamicTabOwnerHandle>();
let instance = 0;
let remembered: Element | null = null;

const trace = {
  enqueue,
  history: loadHistory,
  mount() {
    flushSync(() => root.render(
      <StrictMode><DynamicTabOwner key={++instance} ref={owner} /></StrictMode>
    ));
  },
  unmount() {
    flushSync(() => root.render(null));
  },
  select(next: string) {
    return owner.current!.select(next).status;
  },
  bump() {
    return owner.current!.bump().status;
  },
  ownerText() {
    return app.textContent;
  },
  panelText() {
    return app.querySelector('section')?.textContent ?? null;
  },
  remember() {
    remembered = app.querySelector('section');
  },
  retained() {
    return remembered !== null && remembered === app.querySelector('section');
  },
};

declare global { interface Window { dynamicTrace: typeof trace } }
window.dynamicTrace = trace;
`;

async function authored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-dynamic-key-auth-'));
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

function replaceKey(source, key) {
  const property = /\bkey:\s*[^,\n}]+/g;
  const matches = [...source.matchAll(property)];
  assert.equal(matches.length, 1, 'the generated owner has one keyed child element');
  return source.replace(property, `key: ${key}`);
}

async function buildConsumer(t, moduleSource) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-dynamic-key-react-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const link = async (name, source) => {
    const destination = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  await link(
    '@proto.ui/module-feedback',
    fileURLToPath(new URL('../../modules/feedback/', import.meta.url))
  );
  for (const name of ['react', 'react-dom', '@types/react', '@types/react-dom']) {
    await link(name, path.dirname(require.resolve(`${name}/package.json`)));
  }
  const moduleFile = path.join(directory, 'DynamicTabOwner.ts');
  await writeFile(moduleFile, moduleSource);
  await copyFile(
    new URL('./consumers/react/keyed-loader.ts.in', import.meta.url),
    path.join(directory, 'keyed-loader.ts')
  );
  const app = path.join(directory, 'client.tsx');
  await writeFile(app, clientSource);
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    types: [],
    allowImportingTsExtensions: true,
    strict: true,
    noEmit: true,
  };
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([app], options));
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );
  const buildApp = () =>
    build({
      entryPoints: [app],
      bundle: true,
      write: false,
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"development"' },
    });
  const original = (await buildApp()).outputFiles[0].text;
  const mutants = {};
  try {
    for (const [name, key] of [
      ['pinned', '"pinned"'],
      ['fresh', '++__identity'],
    ]) {
      const mutant = replaceKey(moduleSource, key);
      await writeFile(moduleFile, name === 'fresh' ? `let __identity = 0;\n${mutant}` : mutant);
      mutants[name] = (await buildApp()).outputFiles[0].text;
    }
  } finally {
    await writeFile(moduleFile, moduleSource);
  }
  return { original, mutants };
}

async function enqueue(page, key, resource, cancellable = true) {
  await page.evaluate(
    ({ key, path, cancellable }) => window.dynamicTrace.enqueue(key, path, cancellable),
    { key, path: resource.path, cancellable }
  );
}

async function requests(page) {
  const history = await page.evaluate(() => window.dynamicTrace.history());
  assert.deepEqual(history.unexpected, []);
  return history.requests;
}

async function waitForPanel(page, text) {
  await page.waitForFunction((text) => window.dynamicTrace.panelText() === text, text);
}

async function waitForOwner(page, text) {
  await page.waitForFunction((text) => window.dynamicTrace.ownerText() === text, text);
}

async function waitForRetired(page, resource) {
  await page.waitForFunction((path) => {
    const request = window.dynamicTrace.history().requests.find((row) => row.path === path);
    return request?.aborted === true && request.reason?.status === 'owner-ended';
  }, resource.path);
}

async function afterDelivery(page, path) {
  await page.waitForFunction((path) => {
    const request = window.dynamicTrace.history().requests.find((row) => row.path === path);
    return request?.state === 'returned';
  }, path);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
}

test('dynamic keyed prop-free children lower through the native React AST path', async (t) => {
  const component = await authored(t, tabsSource, 'DynamicTabOwner');
  const unit = analyzeComponent(component, 'react');
  assert.equal(localModuleBlocker(unit), undefined);
  const output = emitReact(component, { bindings });
  assert.doesNotMatch(output, /^  [^ ]/m, 'native output must not use legacy indentation');
  assert.match(output, /createElement\(TabPanel, \{\s*key:\s*selected\s*\}\)/);

  const withProps = await authored(t, tabsWithPropsSource, 'DynamicTabPropsOwner');
  assert.equal(localModuleBlocker(analyzeComponent(withProps, 'react')), undefined);
  const propOutput = emitReact(withProps);
  assert.doesNotMatch(propOutput, /^  [^ ]/m, 'native output must not use legacy indentation');
  assert.match(
    propOutput,
    /createElement\(TabPanel, \{\s*key:\s*selected,\s*label:\s*selected\s*\}\)/
  );
});

test('dynamic keyed children keep owner lifetime across parent updates, key replacement, retirement and late completion', async (t) => {
  const component = await authored(t, tabsSource, 'DynamicTabOwner');
  const moduleSource = emitReact(component, { bindings });
  const { original, mutants } = await buildConsumer(t, moduleSource);
  const server = await openTabsServer(t);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  await t.test(
    'a stable key retains the child owner across an unrelated parent update',
    async (t) => {
      const page = await openPage(t, browser, server.origin, original);
      const alpha = server.resource('alpha', 'first tab');
      await enqueue(page, 'alpha', alpha, false);
      await page.evaluate(() => window.dynamicTrace.mount());
      assert.equal(await alpha.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');
      await waitForOwner(page, 'alpha:0loading:alpha');
      await page.evaluate(() => window.dynamicTrace.remember());
      assert.equal(await page.evaluate(() => window.dynamicTrace.bump()), 'committed');
      await waitForOwner(page, 'alpha:1loading:alpha');
      assert.equal(await page.evaluate(() => window.dynamicTrace.retained()), true);
      assert.equal((await requests(page)).length, 1);
    }
  );

  await t.test(
    'changing the key retires the old owner, starts its replacement and rejects the late result',
    async (t) => {
      const page = await openPage(t, browser, server.origin, original);
      const alpha = server.resource('alpha', 'late alpha tab');
      const beta = server.resource('beta', 'replacement beta tab');
      await enqueue(page, 'alpha', alpha, false);
      await enqueue(page, 'beta', beta, true);
      await page.evaluate(() => window.dynamicTrace.mount());
      assert.equal(await alpha.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');
      await waitForOwner(page, 'alpha:0loading:alpha');
      await page.evaluate(() => window.dynamicTrace.remember());
      assert.equal(await page.evaluate(() => window.dynamicTrace.select('beta')), 'committed');
      assert.equal(await beta.requested(), 'beta');
      await waitForPanel(page, 'loading:beta');
      await waitForOwner(page, 'beta:0loading:beta');
      await waitForRetired(page, alpha);
      assert.equal(await page.evaluate(() => window.dynamicTrace.retained()), false);
      await page.evaluate(() => window.dynamicTrace.remember());
      const issued = await requests(page);
      assert.equal(issued.length, 2);
      const retired = issued.find((row) => row.path === alpha.path);
      assert.deepEqual(
        [retired.key, retired.state, retired.aborted, retired.reason],
        ['alpha', 'pending', true, { status: 'owner-ended' }]
      );

      alpha.release();
      await afterDelivery(page, alpha.path);
      assert.equal(await page.evaluate(() => window.dynamicTrace.panelText()), 'loading:beta');
      assert.equal(await page.evaluate(() => window.dynamicTrace.retained()), true);

      beta.release();
      await waitForPanel(page, 'replacement beta tab@beta>beta');
      await waitForOwner(page, 'beta:0replacement beta tab@beta>beta');
    }
  );

  await t.test(
    'unmount retires a pending child and remount starts a fresh owner with the same initial key',
    async (t) => {
      const page = await openPage(t, browser, server.origin, original);
      const alpha = server.resource('alpha', 'first mount tab');
      const delta = server.resource('delta', 'retiring tab');
      const fresh = server.resource('alpha', 'remounted tab');
      await enqueue(page, 'alpha', alpha, false);
      await enqueue(page, 'delta', delta, false);
      await enqueue(page, 'alpha', fresh, false);
      await page.evaluate(() => window.dynamicTrace.mount());
      assert.equal(await alpha.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');
      assert.equal(await page.evaluate(() => window.dynamicTrace.select('delta')), 'committed');
      assert.equal(await delta.requested(), 'delta');
      await waitForPanel(page, 'loading:delta');
      await waitForRetired(page, alpha);
      alpha.release();
      await afterDelivery(page, alpha.path);
      assert.equal(await page.evaluate(() => window.dynamicTrace.panelText()), 'loading:delta');

      await page.evaluate(() => window.dynamicTrace.unmount());
      await waitForRetired(page, delta);
      assert.equal(await page.evaluate(() => window.dynamicTrace.panelText()), null);
      delta.release();
      await afterDelivery(page, delta.path);

      await page.evaluate(() => window.dynamicTrace.mount());
      assert.equal(await fresh.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');
      await waitForOwner(page, 'alpha:0loading:alpha');
      fresh.release();
      await waitForPanel(page, 'remounted tab@alpha>alpha');
      await waitForOwner(page, 'alpha:0remounted tab@alpha>alpha');
    }
  );

  await t.test('a pinned child key mutant keeps the retired owner alive', async (t) => {
    const page = await openPage(t, browser, server.origin, mutants.pinned);
    const alpha = server.resource('alpha', 'pinned alpha tab');
    const beta = server.resource('beta', 'never requested beta tab');
    await enqueue(page, 'alpha', alpha, false);
    await enqueue(page, 'beta', beta, true);
    await page.evaluate(() => window.dynamicTrace.mount());
    assert.equal(await alpha.requested(), 'alpha');
    await waitForPanel(page, 'loading:alpha');
    await page.evaluate(() => window.dynamicTrace.remember());
    assert.equal(await page.evaluate(() => window.dynamicTrace.select('beta')), 'committed');
    await waitForOwner(page, 'beta:0loading:alpha');
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    assert.equal(await page.evaluate(() => window.dynamicTrace.retained()), true);
    assert.equal(await page.evaluate(() => window.dynamicTrace.panelText()), 'loading:alpha');
    assert.equal(beta.requests, 0);
    assert.equal((await requests(page)).length, 1);
  });

  await t.test(
    'a fresh-key-per-render mutant remounts the child on an unrelated update',
    async (t) => {
      const page = await openPage(t, browser, server.origin, mutants.fresh);
      const first = server.resource('alpha', 'first fresh-key tab');
      const second = server.resource('alpha', 'second fresh-key tab');
      await enqueue(page, 'alpha', first, false);
      await enqueue(page, 'alpha', second, false);
      await page.evaluate(() => window.dynamicTrace.mount());
      assert.equal(await first.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');
      await page.evaluate(() => window.dynamicTrace.remember());
      assert.equal(await page.evaluate(() => window.dynamicTrace.bump()), 'committed');
      assert.equal(await second.requested(), 'alpha');
      await waitForRetired(page, first);
      await waitForPanel(page, 'loading:alpha');
      assert.equal(await page.evaluate(() => window.dynamicTrace.retained()), false);
      const issued = await requests(page);
      assert.equal(issued.length, 2);
      assert.ok(issued.every((row) => row.key === 'alpha'));
    }
  );
});
