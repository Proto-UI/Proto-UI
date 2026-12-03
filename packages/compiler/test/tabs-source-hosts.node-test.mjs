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
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { openTabsServer } from './consumers/react/tabs-server.mjs';
import { authoredSource } from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const staleLabel = 'Selection changed; reload requested content';
const ok = (value) => ({ kind: 'ok', value });
const bindings = { 'authoring.load-tab': { module: './tabs-loader', export: 'loadTab' } };
// The loader observes a panel through these two members. These clients observe only the owner.
const panelTypes = `export type { LoadTabResult } from './AsyncTabsOwner';
export type AsyncTabPanelHandle = { readonly panel: unknown; readonly label: string };
`;
const hosts = [
  ['Vue 3', emitVue3, 'vue3', 'vue'],
  ['Vue 2.6', emitVue2, 'vue2', 'vue2'],
  ['Web Components', emitWebComponents, 'web-components', undefined],
];

async function bundle(t, emit, folder, vue) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-tabs-source-hosts-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const link = async (name, source) => {
    const destination = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  if (vue) await link('vue', path.dirname(require.resolve(`${vue}/package.json`)));
  const source = authoredSource('context-owned-async-tabs.proto.ts.txt', 'AsyncTabsOwner');
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  await writeFile(path.join(directory, 'AsyncTabsOwner.ts'), emit(source.component, { bindings }));
  await writeFile(path.join(directory, 'AsyncTabPanel.ts'), panelTypes);
  await copyFile(
    new URL('./consumers/react/tabs-loader.ts.in', import.meta.url),
    path.join(directory, 'tabs-loader.ts')
  );
  const app = path.join(directory, 'tabs-owner.ts');
  await copyFile(new URL(`./consumers/${folder}/tabs-owner.ts.in`, import.meta.url), app);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([app], {
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: [],
      allowImportingTsExtensions: true,
      strict: true,
      noEmit: true,
    })
  );
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );
  const built = await build({
    entryPoints: [app],
    bundle: true,
    write: false,
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  return built.outputFiles[0].text;
}

async function open(t, browser, origin, script) {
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

async function enqueue(page, resource, cancellable = true) {
  await page.evaluate(({ path, cancellable }) => window.tabsTrace.enqueue(path, cancellable), {
    path: resource.path,
    cancellable,
  });
}

async function calls(page, count) {
  await page.waitForFunction((count) => window.tabsTrace.calls().length >= count, count);
  const trace = await page.evaluate(() => ({
    calls: window.tabsTrace.calls(),
    unexpected: window.tabsTrace.unexpectedCalls(),
  }));
  assert.deepEqual(trace.unexpected, []);
  assert.equal(trace.calls.length, count);
  return trace.calls;
}

async function afterDelivery(page, index, delivery) {
  await page.waitForFunction(
    ({ index, delivery }) => window.tabsTrace.calls()[index]?.delivery === delivery,
    { index, delivery }
  );
  // The fetch has settled. Observe again after its promise reactions ran.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          channel.port1.close();
          channel.port2.close();
          resolve();
        };
        channel.port2.postMessage(null);
      })
  );
}

async function expectOwner(page, value, label, withRef = true) {
  await page.waitForFunction(
    ({ value, label }) => document.querySelector('#app')?.textContent === value + label,
    { value, label }
  );
  assert.equal(await page.locator('#app section').innerText(), label);
  if (withRef) assert.equal(await page.evaluate(() => window.tabsTrace.value()), value);
}

for (const [name, emit, folder, vue] of hosts) {
  test(`the original Tabs owner runs its Context-reading task natively on ${name}`, async (t) => {
    const script = await bundle(t, emit, folder, vue);
    const server = await openTabsServer(t);
    const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
    t.after(() => browser.close());

    await t.test(
      'creation starts one nested load and the selection changes while it is pending',
      async (t) => {
        const page = await open(t, browser, server.origin, script);
        const resource = server.resource('alpha', 'alpha content');
        await enqueue(page, resource);
        await page.evaluate(() => window.tabsTrace.mountOwner());
        assert.equal(await resource.requested(), 'alpha');
        await expectOwner(page, 'alpha', 'Loading');
        assert.equal(await page.evaluate(() => window.tabsTrace.select('beta')), 'committed');
        await expectOwner(page, 'beta', 'Loading');
        const [pending] = await calls(page, 1);
        assert.deepEqual(
          [pending.selected, pending.delivery, pending.aborted],
          ['alpha', 'pending', false]
        );
        resource.release();
        // After the await, the task reads the selection its provider holds now.
        await expectOwner(page, 'beta', staleLabel);
        const [settled] = await calls(page, 1);
        assert.deepEqual(settled.result, ok('alpha content'));
        assert.equal(settled.aborted, false);
      }
    );

    await t.test('retiring an owner withdraws its load and ignores the late result', async (t) => {
      const page = await open(t, browser, server.origin, script);
      const old = server.resource('retired', 'old owner response');
      await enqueue(page, old, false);
      await page.evaluate(() => window.tabsTrace.mountOwner('retired', false));
      assert.equal(await old.requested(), 'retired');
      await expectOwner(page, 'retired', 'Loading', false);
      const current = server.resource('replacement', 'replacement document');
      await enqueue(page, current);
      await page.evaluate(() => window.tabsTrace.mountOwner('replacement', false));
      assert.equal(await current.requested(), 'replacement');
      await expectOwner(page, 'replacement', 'Loading', false);
      const [retired, live] = await calls(page, 2);
      assert.deepEqual(retired.reason, { status: 'owner-ended' });
      assert.equal(live.aborted, false);
      current.release();
      await expectOwner(page, 'replacement', 'replacement document', false);
      old.release();
      await afterDelivery(page, 0, 'returned');
      await expectOwner(page, 'replacement', 'replacement document', false);
      assert.deepEqual(
        (await calls(page, 2)).map((call) => call.result),
        [ok('old owner response'), ok('replacement document')]
      );
    });
  });
}
