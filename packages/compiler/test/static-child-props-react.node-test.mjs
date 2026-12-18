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
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { openTabsServer } from './consumers/react/tabs-server.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const bindings = {
  'fixture.load-keyed-item': { module: './keyed-loader', export: 'loadKeyedItem' },
};

const tabsSource = `
import { createContextKey, declareExtern, definePrototype } from '@proto.ui/core/authoring';

export const ACTIVE_TAB = createContextKey<string>('active-tab');

const loadTab = declareExtern<[requested: string], string>({
  name: 'fixture.load-keyed-item',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react'],
});

export const StaticTabPanel = definePrototype({
  name: 'static-tab-panel',
  setup(def) {
    const props = def.props.define({ requested: { type: 'string', default: 'alpha' } });
    const active = def.context.consume(ACTIVE_TAB);
    const text = def.state.define<string>('text', { initialize: () => 'idle' });
    const load = def.task('load', { policy: 'latest' }, async (task) => {
      const requested = task.get(props.requested);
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
    return (view) => view.el('section', {}, [
      view.get(props.requested),
      ':',
      view.get(text),
    ]);
  },
});

export default definePrototype({
  name: 'static-tabs-owner',
  setup(def) {
    const selected = def.state.define<string>('selected', { initialize: () => 'alpha' });
    const tick = def.state.define<string>('tick', { initialize: () => '0' });
    const select = def.action('select', (run, next: string) => {
      run.set(selected, next);
    });
    const bump = def.action('bump', (run) => {
      run.set(tick, run.get(tick) === '0' ? '1' : '2');
    });
    def.context.provide(ACTIVE_TAB, (read) => read.get(selected));
    def.expose.state('selected', selected);
    def.expose.action('select', select);
    def.expose.action('bump', bump);
    return (view) => view.el('div', {}, [
      view.get(selected),
      ':',
      view.get(tick),
      view.child(StaticTabPanel, { key: 'panel', props: { requested: view.get(selected) } }),
    ]);
  },
});
`;

const clientSource = `
import { createRef, StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { StaticTabsOwner, type StaticTabsOwnerHandle } from './StaticTabsOwner';
import { enqueue, loadHistory } from './keyed-loader';

const app = document.getElementById('app')!;
const root = createRoot(app);
const owner = createRef<StaticTabsOwnerHandle>();
let instance = 0;
let remembered: Element | null = null;

const trace = {
  enqueue,
  history: loadHistory,
  mount() {
    flushSync(() => root.render(
      <StrictMode><StaticTabsOwner key={++instance} ref={owner} /></StrictMode>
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
  panelText() {
    return app.querySelector('section')?.textContent ?? null;
  },
  ownerText() {
    return app.firstElementChild?.textContent ?? null;
  },
  remember() {
    remembered = app.querySelector('section');
  },
  retained() {
    return remembered !== null && remembered === app.querySelector('section');
  },
};

declare global { interface Window { staticTabsTrace: typeof trace } }
window.staticTabsTrace = trace;
`;

async function authored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-static-child-props-auth-'));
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

function replaceProp(source) {
  const pattern =
    /(createElement\(StaticTabPanel,\s*\{\s*key:\s*"panel",\s*requested:\s*)([^,}\n]+)(\s*,?\s*\}\))/g;
  const matches = [...source.matchAll(pattern)];
  assert.equal(matches.length, 1, 'the generated owner forwards one child prop');
  return source.replace(pattern, '$1"alpha"$3');
}

function replaceKey(source) {
  const pattern = /key:\s*"panel"/g;
  assert.equal([...source.matchAll(pattern)].length, 1, 'the generated owner has one keyed child');
  return source.replace(pattern, 'key: ++__identity');
}

async function buildConsumer(t, moduleSource) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-static-child-props-react-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const link = async (name, source) => {
    const destination = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  for (const name of ['react', 'react-dom', '@types/react', '@types/react-dom']) {
    await link(name, path.dirname(require.resolve(`${name}/package.json`)));
  }
  const moduleFile = path.join(directory, 'StaticTabsOwner.ts');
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
  const buildApp = async (source) => {
    await writeFile(moduleFile, source);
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
    const result = await build({
      entryPoints: [app],
      bundle: true,
      write: false,
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"development"' },
    });
    return result.outputFiles[0].text;
  };
  const original = await buildApp(moduleSource);
  const mutants = {};
  try {
    mutants.pinnedProp = await buildApp(replaceProp(moduleSource));
    mutants.freshKey = await buildApp(`let __identity = 0;\n${replaceKey(moduleSource)}`);
  } finally {
    await writeFile(moduleFile, moduleSource);
  }
  return { original, mutants };
}

async function openPage(t, browser, origin, script) {
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    try {
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
  await page.goto(origin);
  await page.addScriptTag({ content: script });
  return page;
}

async function enqueue(page, key, resource, cancellable = true) {
  await page.evaluate(
    ({ key, path, cancellable }) => window.staticTabsTrace.enqueue(key, path, cancellable),
    { key, path: resource.path, cancellable }
  );
}

async function requests(page) {
  const history = await page.evaluate(() => window.staticTabsTrace.history());
  assert.deepEqual(history.unexpected, []);
  return history.requests;
}

async function waitForPanel(page, text) {
  await page.waitForFunction((text) => window.staticTabsTrace.panelText() === text, text);
}

async function waitForOwner(page, prefix) {
  await page.waitForFunction(
    (prefix) => window.staticTabsTrace.ownerText()?.startsWith(prefix),
    prefix
  );
}

async function waitForRetired(page, resource) {
  await page.waitForFunction(
    (path) => {
      const request = window.staticTabsTrace.history().requests.find((row) => row.path === path);
      return request?.aborted === true && request.reason?.status === 'owner-ended';
    },
    resource.path
  );
}

async function afterDelivery(page, resource) {
  await page.waitForFunction(
    (path) => {
      const request = window.staticTabsTrace.history().requests.find((row) => row.path === path);
      return request?.state === 'returned';
    },
    resource.path
  );
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
}

test('static keyed React children forward declared props through the native AST path', async (t) => {
  const component = await authored(t, tabsSource, 'StaticTabsOwner');
  const unit = analyzeComponent(component, 'react');
  assert.equal(supportsLocalModule(unit, true), true);
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A text generator was reached for a native child-prop module');
    });
  }
  const output = emitReact(component, { bindings });
  assert.doesNotMatch(output, /^  [^ ]/m, 'native output must not use legacy indentation');
  assert.match(
    output,
    /createElement\(StaticTabPanel,\s*\{\s*key:\s*"panel",\s*requested:\s*/
  );
  assert.match(output, /useRetainedInputs/);

  const enumSource = `
import { definePrototype } from '@proto.ui/core/authoring';

const Choice = definePrototype({
  name: 'enum-choice',
  setup(def) {
    const props = def.props.define({
      mode: { type: 'enum', options: ['alpha', 'beta'], default: 'alpha' },
    });
    return (view) => view.el('span', {}, [view.get(props.mode)]);
  },
});

export default definePrototype({
  name: 'enum-owner',
  setup(def) {
    const props = def.props.define({
      mode: { type: 'enum', options: ['alpha', 'beta'], default: 'alpha' },
    });
    return (view) => view.el('div', {}, [
      view.child(Choice, { key: 'choice', props: { mode: view.get(props.mode) } }),
    ]);
  },
});
`;
  const enumComponent = await authored(t, enumSource, 'EnumOwner');
  assert.equal(supportsLocalModule(analyzeComponent(enumComponent, 'react'), true), true);
  const enumOutput = emitReact(enumComponent);
  assert.match(enumOutput, /mode:\s*[^,}\n]*as\s+"alpha"\s*\|\s*"beta"/);
});

test('static keyed child props preserve identity and late completion with differential negative controls', async (t) => {
  const component = await authored(t, tabsSource, 'StaticTabsOwner');
  const moduleSource = emitReact(component, { bindings });
  const { original, mutants } = await buildConsumer(t, moduleSource);
  const server = await openTabsServer(t);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  await t.test(
    'a stable static key keeps the child owner and pending task across prop and context updates',
    async (t) => {
      const page = await openPage(t, browser, server.origin, original);
      const alpha = server.resource('alpha', 'alpha content');
      await enqueue(page, 'alpha', alpha, false);
      await page.evaluate(() => window.staticTabsTrace.mount());
      assert.equal(await alpha.requested(), 'alpha');
      await waitForPanel(page, 'alpha:loading:alpha');
      await waitForOwner(page, 'alpha:0');
      await page.evaluate(() => window.staticTabsTrace.remember());

      assert.equal(await page.evaluate(() => window.staticTabsTrace.bump()), 'committed');
      await waitForOwner(page, 'alpha:1');
      assert.equal(await page.evaluate(() => window.staticTabsTrace.retained()), true);
      assert.equal((await requests(page)).length, 1);

      assert.equal(await page.evaluate(() => window.staticTabsTrace.select('beta')), 'committed');
      await waitForOwner(page, 'beta:1');
      await waitForPanel(page, 'beta:loading:alpha');
      assert.equal(await page.evaluate(() => window.staticTabsTrace.retained()), true);
      assert.equal((await requests(page)).length, 1);

      alpha.release();
      await waitForPanel(page, 'beta:alpha content@alpha>beta');
      assert.equal(await page.evaluate(() => window.staticTabsTrace.retained()), true);
      const issued = await requests(page);
      assert.equal(issued.length, 1);
      assert.deepEqual(
        [issued[0].key, issued[0].state, issued[0].aborted],
        ['alpha', 'returned', false]
      );
    }
  );

  await t.test(
    'unmounting and remounting retires the same-key child task and rejects its late response',
    async (t) => {
      const page = await openPage(t, browser, server.origin, original);
      const oldAlpha = server.resource('alpha', 'obsolete alpha');
      const freshAlpha = server.resource('alpha', 'fresh alpha');
      await enqueue(page, 'alpha', oldAlpha, false);
      await enqueue(page, 'alpha', freshAlpha, false);
      await page.evaluate(() => window.staticTabsTrace.mount());
      assert.equal(await oldAlpha.requested(), 'alpha');
      await waitForPanel(page, 'alpha:loading:alpha');
      await page.evaluate(() => window.staticTabsTrace.remember());

      await page.evaluate(() => window.staticTabsTrace.unmount());
      await waitForRetired(page, oldAlpha);
      assert.equal(await page.evaluate(() => window.staticTabsTrace.panelText()), null);

      await page.evaluate(() => window.staticTabsTrace.mount());
      assert.equal(await freshAlpha.requested(), 'alpha');
      await waitForPanel(page, 'alpha:loading:alpha');
      assert.equal(await page.evaluate(() => window.staticTabsTrace.retained()), false);

      oldAlpha.release();
      await afterDelivery(page, oldAlpha);
      assert.equal(
        await page.evaluate(() => window.staticTabsTrace.panelText()),
        'alpha:loading:alpha'
      );
      assert.equal(freshAlpha.requests, 1);

      freshAlpha.release();
      await waitForPanel(page, 'alpha:fresh alpha@alpha>alpha');
      const issued = await requests(page);
      assert.equal(issued.length, 2);
      const retired = issued.find((row) => row.path === oldAlpha.path);
      assert.deepEqual(
        [retired.key, retired.state, retired.aborted, retired.reason],
        ['alpha', 'returned', true, { status: 'owner-ended' }]
      );
      assert.equal(freshAlpha.requests, 1);
      assert.equal(await freshAlpha.requested(), 'alpha');
      assert.equal(issued.find((row) => row.path === freshAlpha.path).aborted, false);
    }
  );

  await t.test('a mutant that pins the child prop breaks prop forwarding', async (t) => {
    const page = await openPage(t, browser, server.origin, mutants.pinnedProp);
    const alpha = server.resource('alpha', 'pinned alpha');
    await enqueue(page, 'alpha', alpha, false);
    await page.evaluate(() => window.staticTabsTrace.mount());
    assert.equal(await alpha.requested(), 'alpha');
    await waitForPanel(page, 'alpha:loading:alpha');
    assert.equal(await page.evaluate(() => window.staticTabsTrace.select('beta')), 'committed');
    await waitForOwner(page, 'beta:0');
    assert.equal(
      await page.evaluate(() => window.staticTabsTrace.panelText()),
      'alpha:loading:alpha'
    );
    alpha.release();
    await waitForPanel(page, 'alpha:pinned alpha@alpha>beta');
    assert.equal((await requests(page)).length, 1);
  });

  await t.test('a mutant that changes the child key every render remounts the same-key child', async (t) => {
    const page = await openPage(t, browser, server.origin, mutants.freshKey);
    const first = server.resource('alpha', 'first fresh key');
    const second = server.resource('alpha', 'second fresh key');
    await enqueue(page, 'alpha', first, false);
    await enqueue(page, 'alpha', second, false);
    await page.evaluate(() => window.staticTabsTrace.mount());
    assert.equal(await first.requested(), 'alpha');
    await waitForPanel(page, 'alpha:loading:alpha');
    await page.evaluate(() => window.staticTabsTrace.remember());
    assert.equal(await page.evaluate(() => window.staticTabsTrace.bump()), 'committed');
    await waitForOwner(page, 'alpha:1');
    assert.equal(await second.requested(), 'alpha');
    await waitForRetired(page, first);
    assert.equal(await page.evaluate(() => window.staticTabsTrace.retained()), false);
    const issued = await requests(page);
    assert.equal(issued.length, 2);
    assert.ok(issued.every((row) => row.key === 'alpha'));
  });
});
