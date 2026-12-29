import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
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
import {
  checkInvertedGuard,
  checkTrace,
  expectedTrace,
  invertWebGuard,
  replayBrowser,
} from './consumers/shared/tabs-replay.mjs';
import { openTabsServer } from './consumers/react/tabs-server.mjs';
import { authoredSource } from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const staleLabel = 'Selection changed; reload requested content';
const ok = (value) => ({ kind: 'ok', value });
const loading = (requested) => ({ kind: 'loading', requested });
const ready = (selected, text) => ({ kind: 'ready', selected, text });
const bindings = { 'authoring.load-tab': { module: './tabs-loader', export: 'loadTab' } };
const selections = [
  ['AsyncTabsOwner', 'default'],
  ['AsyncTabPanel', 'AsyncTabPanel'],
];
const hosts = [
  ['Vue 3', emitVue3, 'vue3', 'vue'],
  ['Vue 2.6', emitVue2, 'vue2', 'vue2'],
  ['Web Components', emitWebComponents, 'web-components', undefined],
];

async function bundle(t, emit, folder, vue, client) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-tabs-source-hosts-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const link = async (name, source) => {
    const destination = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  if (vue) await link('vue', path.dirname(require.resolve(`${vue}/package.json`)));
  for (const [publicName, exportName] of selections) {
    const source = authoredSource('context-owned-async-tabs.proto.ts.txt', publicName, exportName);
    assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
    await writeFile(path.join(directory, `${publicName}.ts`), emit(source.component, { bindings }));
  }
  await copyFile(
    new URL('./consumers/react/tabs-loader.ts.in', import.meta.url),
    path.join(directory, 'tabs-loader.ts')
  );
  const app = path.join(directory, `${client}.ts`);
  await copyFile(new URL(`./consumers/${folder}/${client}.ts.in`, import.meta.url), app);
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
  const compile = async () =>
    (
      await build({
        entryPoints: [app],
        bundle: true,
        write: false,
        define: { 'process.env.NODE_ENV': '"development"' },
      })
    ).outputFiles[0].text;
  const script = await compile();
  if (client !== 'tabs-panel') return { script };
  const file = path.join(directory, 'AsyncTabPanel.ts');
  const panel = await readFile(file, 'utf8');
  try {
    await writeFile(file, invertWebGuard(panel));
    return { script, mutant: await compile() };
  } finally {
    await writeFile(file, panel);
  }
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

async function expectPanel(page, panel, label, visible = true) {
  await page.waitForFunction(
    ({ kind, label }) => {
      const current = window.tabsTrace.snapshot();
      return current?.panel.kind === kind && current.label === label;
    },
    { kind: panel.kind, label }
  );
  assert.deepEqual(await page.evaluate(() => window.tabsTrace.snapshot()), { panel, label });
  const view = page.locator('#panel-surface section');
  if (visible) {
    await page.waitForFunction(
      (label) => document.querySelector('#panel-surface section')?.textContent === label,
      label
    );
    await view.waitFor({ state: 'visible' });
    assert.equal(await view.innerText(), label);
  } else {
    await view.waitFor({ state: 'hidden' });
  }
}

for (const [name, emit, folder, vue] of hosts) {
  test(`the original Tabs owner runs its Context-reading task natively on ${name}`, async (t) => {
    const { script } = await bundle(t, emit, folder, vue, 'tabs-owner');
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

for (const [name, emit, folder, vue] of hosts) {
  test(`the original Tabs panel loads, keeps and withdraws natively on ${name}`, async (t) => {
    const { script, mutant } = await bundle(t, emit, folder, vue, 'tabs-panel');
    const server = await openTabsServer(t);
    const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
    t.after(() => browser.close());

    await t.test(
      'replays the shared async Tabs recording against the independent history',
      async () => {
        const expected = expectedTrace();
        checkTrace(name, await replayBrowser(name, browser, script), expected);
        checkInvertedGuard(name, await replayBrowser(name, browser, mutant), expected);
      }
    );

    await t.test(
      'the loader sees committed loading, a hidden panel keeps its work and a typed error returns',
      async (t) => {
        const page = await open(t, browser, server.origin, script);
        const initial = server.resource('alpha', 'content from the held response');
        await enqueue(page, initial);
        await page.evaluate(() => window.tabsTrace.mountPanel('alpha'));
        assert.equal(await initial.requested(), 'alpha');
        await expectPanel(page, loading('alpha'), 'Loading');
        assert.deepEqual((await calls(page, 1))[0].atIssue, {
          panel: loading('alpha'),
          label: 'Loading',
        });
        await page.evaluate(() => {
          window.tabsTrace.remember();
          window.tabsTrace.hide(true);
        });
        await page.locator('#panel-surface section').waitFor({ state: 'hidden' });
        initial.release();
        const settled = ready('alpha', 'content from the held response');
        await expectPanel(page, settled, 'content from the held response', false);
        await page.evaluate(() => window.tabsTrace.hide(false));
        await expectPanel(page, settled, 'content from the held response');
        assert.equal(await page.evaluate(() => window.tabsTrace.retained()), true);
        assert.equal((await calls(page, 1))[0].aborted, false);

        const cached = server.resource('alpha', 'preloaded from loopback', { held: false });
        await page.evaluate((path) => window.tabsTrace.prime(path, 'alpha'), cached.path);
        assert.equal(await cached.requested(), 'alpha');
        assert.equal(await page.evaluate(() => window.tabsTrace.reload()), 'committed');
        await expectPanel(
          page,
          ready('alpha', 'preloaded from loopback'),
          'preloaded from loopback'
        );
        const immediate = (await calls(page, 2))[1];
        assert.deepEqual(immediate.atIssue, { panel: loading('alpha'), label: 'Loading' });
        assert.deepEqual(immediate.readyCheckpoint, immediate.atIssue);
        assert.deepEqual(immediate.result, ok('preloaded from loopback'));

        const missing = server.resource('alpha', 'the alpha document is unavailable', {
          status: 404,
        });
        await enqueue(page, missing);
        assert.equal(await page.evaluate(() => window.tabsTrace.reload()), 'committed');
        assert.equal(await missing.requested(), 'alpha');
        await expectPanel(page, loading('alpha'), 'Loading');
        missing.release();
        const failure = { kind: 'unavailable', message: 'the alpha document is unavailable' };
        await expectPanel(page, { kind: 'failed', selected: 'alpha', failure }, failure.message);
        assert.deepEqual((await calls(page, 3))[2].result, { kind: 'err', error: failure });
      }
    );

    await t.test(
      'resumption keeps the request capture and reads the replacement provider',
      async (t) => {
        const page = await open(t, browser, server.origin, script);
        const resource = server.resource('alpha', 'text for the earlier selection');
        await enqueue(page, resource);
        await page.evaluate(() => window.tabsTrace.mountPanel('alpha'));
        assert.equal(await resource.requested(), 'alpha');
        await expectPanel(page, loading('alpha'), 'Loading');
        await page.evaluate(() => {
          window.tabsTrace.remember();
          window.tabsTrace.replaceProvider('alpha');
          window.tabsTrace.publishSelection('beta');
        });
        assert.equal(await page.evaluate(() => window.tabsTrace.retained()), true);
        assert.equal((await calls(page, 1))[0].aborted, false);
        resource.release();
        await expectPanel(page, { kind: 'stale', requested: 'alpha', current: 'beta' }, staleLabel);
        assert.deepEqual((await calls(page, 1))[0].result, ok('text for the earlier selection'));
      }
    );

    await t.test('latest withdraws a late response and cancellation closes a fetch', async (t) => {
      const page = await open(t, browser, server.origin, script);
      const old = server.resource('alpha', 'late superseded document');
      const current = server.resource('alpha', 'newest document');
      await enqueue(page, old, false);
      await page.evaluate(() => window.tabsTrace.mountPanel('alpha'));
      assert.equal(await old.requested(), 'alpha');
      await expectPanel(page, loading('alpha'), 'Loading');
      await enqueue(page, current);
      assert.equal(await page.evaluate(() => window.tabsTrace.reload()), 'committed');
      assert.equal(await current.requested(), 'alpha');
      const [withdrawn, pending] = await calls(page, 2);
      assert.deepEqual(withdrawn.reason, { status: 'superseded' });
      assert.equal(pending.aborted, false);
      current.release();
      await expectPanel(page, ready('alpha', 'newest document'), 'newest document');
      old.release();
      await afterDelivery(page, 0, 'returned');
      await expectPanel(page, ready('alpha', 'newest document'), 'newest document');

      const cancellable = server.resource('alpha', 'must never be returned');
      await enqueue(page, cancellable);
      assert.equal(await page.evaluate(() => window.tabsTrace.reload()), 'committed');
      assert.equal(await cancellable.requested(), 'alpha');
      await expectPanel(page, loading('alpha'), 'Loading');
      assert.equal(await page.evaluate(() => window.tabsTrace.cancel()), 'committed');
      await expectPanel(page, { kind: 'cancelled' }, 'Cancelled');
      assert.deepEqual(await cancellable.closed(), { finished: false });
      await afterDelivery(page, 2, 'rejected');
      assert.deepEqual((await calls(page, 3))[2].reason, { status: 'cancelled' });
      await page.evaluate(() => {
        window.tabsTrace.remember();
        window.tabsTrace.remove();
      });
      // A removed custom element retires at the end of the turn.
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
      assert.deepEqual(await page.evaluate(() => window.tabsTrace.savedAfterRemoval()), {
        read: 'disposed',
        reload: 'disposed',
      });
    });
  });
}
