import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { existsSync } from 'node:fs';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitReact } from '../src/targets/react.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { openTabsServer } from './consumers/react/tabs-server.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
let browserLaunch;
after(async () => {
  const browser = await browserLaunch?.catch(() => undefined);
  await browser?.close();
});

async function linkPackage(directory, name, source) {
  const destination = path.join(directory, 'node_modules', name);
  await mkdir(path.dirname(destination), { recursive: true });
  await symlink(source, destination, 'dir');
}

function addFailingPanelCleanup(result) {
  const ir = result.component;
  const panel = ir.components.find((component) => component.name === 'AsyncTabPanel');
  assert.ok(panel, 'the Tabs owner compilation includes its keyed panel');
  const source = panel.source;
  const binding = { id: 'act_cleanup_fail', name: 'cleanup', type: 'unit', source };
  panel.behaviors.push({
    binding,
    phase: 'action',
    params: [],
    dependencies: [],
    body: [{ kind: 'fail', reason: 'cleanup-failed', source }],
  });
  panel.unmounted = [binding.id];
  return { ir, panelSource: source };
}

async function openPage(t, browser, origin, script) {
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.pageErrors = pageErrors;
  t.after(async () => {
    try {
      assert.deepEqual(pageErrors, page.expectedPageErrors ?? []);
    } finally {
      await page.close();
    }
  });
  await page.goto(origin);
  await page.addScriptTag({ content: script });
  return page;
}

async function waitErrors(page, count = 1) {
  await page.waitForFunction((count) => window.tabsTeardown.errors().length >= count, count);
  return page.evaluate(() => window.tabsTeardown.errors());
}

function assertCleanupError(errors, panelSource) {
  assert.equal(errors.length, 1);
  assert.deepEqual(
    { name: errors[0].name, reason: errors[0].reason },
    { name: 'ActionFailure', reason: 'cleanup-failed' }
  );
  assert.equal(errors[0].source.file, panelSource.file);
  assert.equal(errors[0].source.start, panelSource.start);
  assert.equal(errors[0].source.end, panelSource.end);
}

async function traceCalls(page) {
  const trace = await page.evaluate(() => ({
    calls: window.tabsTeardown.calls(),
    unexpected: window.tabsTeardown.unexpectedCalls(),
  }));
  assert.deepEqual(trace.unexpected, []);
  return trace.calls;
}

async function settleDelivery(page) {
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
  await page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  );
}

test('native React Tabs teardown releases owner and tasks when unmount cleanup fails', async (t) => {
  assert.equal(existsSync(new URL('../src/emit/code-writer.ts', import.meta.url)), false);

  const authored = authoredSource(
    'context-owned-async-tabs.proto.ts.txt',
    'AsyncTabsOwner',
    'default'
  );
  assert.equal(authored.status, 'produced', JSON.stringify(authored.diagnostics));
  const { ir, panelSource } = addFailingPanelCleanup(authored);
  assert.equal(supportsLocalModule(analyzeComponent(ir, 'react'), true), true);

  const bindings = { 'authoring.load-tab': { module: './tabs-loader', export: 'loadTab' } };
  const generated = emitReact(ir, { bindings });
  const panelStart = generated.indexOf('const AsyncTabPanel =');
  const panelEnd = generated.indexOf('\nexport { AsyncTabPanel };', panelStart);
  assert.ok(panelStart >= 0 && panelEnd > panelStart, 'the generated keyed panel is present');
  const panelGenerated = generated.slice(panelStart, panelEnd);
  const replaceInPanel = (pattern, replacement) => {
    const matches = panelGenerated.match(new RegExp(pattern.source, 'g')) ?? [];
    assert.equal(matches.length, 1, `the keyed panel has one ${pattern}`);
    return (
      generated.slice(0, panelStart) +
      panelGenerated.replace(pattern, replacement) +
      generated.slice(panelEnd)
    );
  };
  // The root ref survives StrictMode's replay; the instance's insertion cleanup ends
  // the view epoch. React runs each cleanup in its own try/catch, so a failing view
  // cleanup cannot skip the owner's own release or useTaskLifetime that follow it.
  assert.match(panelGenerated, /ref: \$bindView\.view,/);
  assert.match(
    panelGenerated,
    /useInsertionEffect\(\(\) => \(\) => \$bindView\(null\), \[\$bindView\]\);\n/
  );
  // A succeeding cleanup that counts its runs.
  const counting = replaceInPanel(
    /return \{ status: "failed", reason: "cleanup-failed"[^\n]*\n/,
    '(window as { cleanupRuns?: number }).cleanupRuns = ((window as { cleanupRuns?: number }).cleanupRuns ?? 0) + 1;\n            return;\n'
  );
  // Negative controls remove one real release carrier each.
  const noTaskLifetime = replaceInPanel(/ {4}useTaskLifetime\(\$retireTasks\);\n/, '');
  const leakyOwner =
    'import { PublishedInputs as LeakyInputs } from "@proto.ui/compiler/support/actions";\n' +
    replaceInPanel(
      /useRetainedInputs\(\{/,
      '((inputs) => { const [owner] = useState(() => new LeakyInputs<typeof inputs>()); owner.publish(inputs); return owner; })({'
    );

  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-tabs-teardown-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  await linkPackage(directory, '@proto.ui/compiler', compiler);
  for (const name of ['react', 'react-dom', '@types/react', '@types/react-dom']) {
    await linkPackage(directory, name, path.dirname(require.resolve(`${name}/package.json`)));
  }
  const ownerFile = path.join(directory, 'AsyncTabsOwner.tsx');
  const app = path.join(directory, 'tabs-teardown-client.tsx');
  await copyFile(
    new URL('./consumers/react/tabs-teardown-loader.ts.in', import.meta.url),
    path.join(directory, 'tabs-loader.ts')
  );
  await copyFile(new URL('./consumers/react/tabs-teardown-client.tsx.in', import.meta.url), app);
  await writeFile(ownerFile, generated);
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

  const bundleWith = async (source) => {
    await writeFile(ownerFile, source);
    const result = await build({
      entryPoints: [app],
      bundle: true,
      write: false,
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"development"' },
    });
    return result.outputFiles[0].text;
  };
  let nativeBundle;
  try {
    nativeBundle = await bundleWith(generated);
  } finally {
    await writeFile(ownerFile, generated);
  }
  const countingBundle = await bundleWith(counting);
  const noTaskLifetimeBundle = await bundleWith(noTaskLifetime);
  const leakyOwnerBundle = await bundleWith(leakyOwner);
  await writeFile(ownerFile, generated);

  const server = await openTabsServer(t);
  const browser = await (browserLaunch ??= chromium.launch({
    executablePath: process.env.PUI_CHROMIUM_EXECUTABLE,
  }));

  await t.test('a directly mounted keyed panel retires its owner and late task', async (t) => {
    const page = await openPage(t, browser, server.origin, nativeBundle);
    const resource = server.resource('alpha', 'late direct panel content');
    await page.evaluate((path) => window.tabsTeardown.enqueue(path, false), resource.path);
    await page.evaluate(() => window.tabsTeardown.mountPanel('alpha'));
    assert.equal(await resource.requested(), 'alpha');
    await page.waitForFunction(() => window.tabsTeardown.panelText() === 'Loading');
    let calls = await traceCalls(page);
    assert.equal(calls.length, 1);
    assert.deepEqual(
      [calls[0].path, calls[0].selected, calls[0].delivery, calls[0].aborted],
      [resource.path, 'alpha', 'pending', false]
    );

    await page.evaluate(() => window.tabsTeardown.removePanel());
    const errors = await waitErrors(page);
    assertCleanupError(errors, panelSource);
    assert.deepEqual(await page.evaluate(() => window.tabsTeardown.savedPanelRead()), {
      read: 'disposed',
      value: null,
    });
    assert.equal(await page.evaluate(() => window.tabsTeardown.savedPanelReload()), 'disposed');
    await page.waitForFunction(() => window.tabsTeardown.calls()[0]?.aborted === true);
    calls = await traceCalls(page);
    assert.equal(calls[0].aborted, true);
    assert.deepEqual(calls[0].reason, { status: 'owner-ended' });
    assert.equal(await page.evaluate(() => window.tabsTeardown.panelText()), null);

    resource.release();
    await page.waitForFunction(() => window.tabsTeardown.calls()[0]?.delivery === 'returned');
    await settleDelivery(page);
    assert.deepEqual(await page.evaluate(() => window.tabsTeardown.savedPanelRead()), {
      read: 'disposed',
      value: null,
    });
    assert.equal(await page.evaluate(() => window.tabsTeardown.savedPanelReload()), 'disposed');
    assert.equal((await page.evaluate(() => window.tabsTeardown.errors())).length, 1);
    assert.equal(await page.evaluate(() => window.tabsTeardown.panelText()), null);
  });

  await t.test(
    'a keyed Tabs owner retires a failing child and isolates its late response from a replacement owner',
    async (t) => {
      const page = await openPage(t, browser, server.origin, nativeBundle);
      const old = server.resource('alpha', 'old owner late content');
      await page.evaluate((path) => window.tabsTeardown.enqueue(path, false), old.path);
      await page.evaluate(() => window.tabsTeardown.mountOwner(1, 'alpha'));
      assert.equal(await old.requested(), 'alpha');
      await page.waitForFunction(() => window.tabsTeardown.ownerText() === 'alphaLoading');
      let calls = await traceCalls(page);
      assert.equal(calls.length, 1);
      assert.deepEqual(
        [calls[0].path, calls[0].delivery, calls[0].aborted],
        [old.path, 'pending', false]
      );

      await page.evaluate(() => window.tabsTeardown.removeOwner());
      const errors = await waitErrors(page);
      assertCleanupError(errors, panelSource);
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.savedOwnerAfterRemove()), {
        read: 'disposed',
        select: 'disposed',
      });
      await page.waitForFunction(() => window.tabsTeardown.calls()[0]?.aborted === true);
      calls = await traceCalls(page);
      assert.equal(calls[0].aborted, true);
      assert.deepEqual(calls[0].reason, { status: 'owner-ended' });
      assert.equal(await page.evaluate(() => window.tabsTeardown.panelText()), null);

      const fresh = server.resource('beta', 'fresh keyed content');
      await page.evaluate((path) => window.tabsTeardown.enqueue(path, false), fresh.path);
      await page.evaluate(() => window.tabsTeardown.mountOwner(2, 'beta'));
      assert.equal(await fresh.requested(), 'beta');
      await page.waitForFunction(() => window.tabsTeardown.ownerText() === 'betaLoading');
      fresh.release();
      await page.waitForFunction(
        () => window.tabsTeardown.ownerText() === 'betafresh keyed content'
      );
      assert.equal(await page.evaluate(() => window.tabsTeardown.ownerValue()), 'beta');

      old.release();
      await page.waitForFunction(() => window.tabsTeardown.calls()[0]?.delivery === 'returned');
      await settleDelivery(page);
      assert.equal(
        await page.evaluate(() => window.tabsTeardown.ownerText()),
        'betafresh keyed content'
      );
      assert.equal(await page.evaluate(() => window.tabsTeardown.ownerValue()), 'beta');
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.savedOwnerAfterRemove()), {
        read: 'disposed',
        select: 'disposed',
      });
      calls = await traceCalls(page);
      assert.equal(calls.length, 2);
      assert.deepEqual(
        [calls[0].delivery, calls[0].aborted, calls[0].result],
        ['returned', true, { kind: 'ok', value: 'old owner late content' }]
      );
      assert.deepEqual(calls[0].reason, { status: 'owner-ended' });
      assert.deepEqual(
        [calls[1].delivery, calls[1].aborted, calls[1].reason, calls[1].result],
        ['returned', false, null, { kind: 'ok', value: 'fresh keyed content' }]
      );
      assert.equal((await page.evaluate(() => window.tabsTeardown.errors())).length, 1);
    }
  );

  await t.test(
    'StrictMode replays the panel mount without its unmount cleanup; removal runs it once',
    async (t) => {
      const page = await openPage(t, browser, server.origin, countingBundle);
      const resource = server.resource('alpha', 'strict content');
      await page.evaluate((path) => window.tabsTeardown.enqueue(path, false), resource.path);
      await page.evaluate(() => window.tabsTeardown.mountPanel('alpha'));
      assert.equal(await resource.requested(), 'alpha');
      await page.waitForFunction(() => window.tabsTeardown.panelText() === 'Loading');
      await settleDelivery(page);
      assert.equal(await page.evaluate(() => window.tabsTeardown.cleanupRuns()), 0);
      assert.equal((await traceCalls(page))[0].aborted, false);

      await page.evaluate(() => window.tabsTeardown.removePanel());
      await settleDelivery(page);
      assert.equal(await page.evaluate(() => window.tabsTeardown.cleanupRuns()), 1);
      await page.waitForFunction(() => window.tabsTeardown.calls()[0]?.aborted === true);
      assert.deepEqual((await traceCalls(page))[0].reason, { status: 'owner-ended' });
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.errors()), []);
    }
  );

  await t.test(
    'a hidden Activity runs the unmount cleanup once; hide and show in one task run none',
    async (t) => {
      const page = await openPage(t, browser, server.origin, countingBundle);
      const resource = server.resource('alpha', 'activity content');
      await page.evaluate((path) => window.tabsTeardown.enqueue(path, false), resource.path);
      await page.evaluate(() => window.tabsTeardown.mountPanel('alpha'));
      assert.equal(await resource.requested(), 'alpha');
      await page.waitForFunction(() => window.tabsTeardown.panelText() === 'Loading');

      await page.evaluate(() => window.tabsTeardown.hidePanel());
      await settleDelivery(page);
      assert.equal(await page.evaluate(() => window.tabsTeardown.cleanupRuns()), 1);
      // Hiding ends the view, not the instance: the owner and its task stay live.
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.savedPanelRead()), {
        read: null,
        value: { kind: 'loading', requested: 'alpha' },
      });
      assert.equal((await traceCalls(page))[0].aborted, false);

      await page.evaluate(() => window.tabsTeardown.showPanel());
      await page.evaluate(() => {
        window.tabsTeardown.hidePanel();
        window.tabsTeardown.showPanel();
      });
      await settleDelivery(page);
      assert.equal(await page.evaluate(() => window.tabsTeardown.cleanupRuns()), 1);

      await page.evaluate(() => window.tabsTeardown.removePanel());
      assert.equal(await page.evaluate(() => window.tabsTeardown.cleanupRuns()), 2);
      await page.waitForFunction(() => window.tabsTeardown.calls()[0]?.aborted === true);
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.errors()), []);
    }
  );

  await t.test(
    'a hidden Activity reports a failing unmount cleanup once as an uncaught page error',
    async (t) => {
      const page = await openPage(t, browser, server.origin, nativeBundle);
      const expected = `${panelSource.file}:${panelSource.start}-${panelSource.end}: cleanup-failed`;
      page.expectedPageErrors = [expected];
      const resource = server.resource('alpha', 'hidden failing content');
      await page.evaluate((path) => window.tabsTeardown.enqueue(path, false), resource.path);
      await page.evaluate(() => window.tabsTeardown.mountPanel('alpha'));
      assert.equal(await resource.requested(), 'alpha');
      await page.waitForFunction(() => window.tabsTeardown.panelText() === 'Loading');

      // The epoch ends after the commit: bindReattachableViewEpoch's settle microtask
      // throws the ActionFailure to the global error event, the channel rethrowAsync uses.
      await page.evaluate(() => window.tabsTeardown.hidePanel());
      await settleDelivery(page);
      assert.deepEqual(page.pageErrors, [expected]);
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.errors()), []);
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.savedPanelRead()), {
        read: null,
        value: { kind: 'loading', requested: 'alpha' },
      });
      assert.equal((await traceCalls(page))[0].aborted, false);

      // The view epoch already ended: removal releases without running cleanup again.
      await page.evaluate(() => window.tabsTeardown.removePanel());
      await page.waitForFunction(() => window.tabsTeardown.calls()[0]?.aborted === true);
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.savedPanelRead()), {
        read: 'disposed',
        value: null,
      });
      await settleDelivery(page);
      assert.deepEqual(page.pageErrors, [expected]);
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.errors()), []);
    }
  );

  await t.test(
    'negative control: without useTaskLifetime the removed panel keeps its late task',
    async (t) => {
      const page = await openPage(t, browser, server.origin, noTaskLifetimeBundle);
      const resource = server.resource('alpha', 'late leaked content');
      await page.evaluate((path) => window.tabsTeardown.enqueue(path, false), resource.path);
      await page.evaluate(() => window.tabsTeardown.mountPanel('alpha'));
      assert.equal(await resource.requested(), 'alpha');
      await page.waitForFunction(() => window.tabsTeardown.panelText() === 'Loading');

      await page.evaluate(() => window.tabsTeardown.removePanel());
      assertCleanupError(await waitErrors(page), panelSource);
      // The owner's own release still runs after the failing view cleanup.
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.savedPanelRead()), {
        read: 'disposed',
        value: null,
      });
      resource.release();
      await page.waitForFunction(() => window.tabsTeardown.calls()[0]?.delivery === 'returned');
      await settleDelivery(page);
      assert.equal((await traceCalls(page))[0].aborted, false);
    }
  );

  await t.test(
    'negative control: without the owner release carrier the removed panel stays readable',
    async (t) => {
      const page = await openPage(t, browser, server.origin, leakyOwnerBundle);
      const resource = server.resource('alpha', 'late leaky owner content');
      await page.evaluate((path) => window.tabsTeardown.enqueue(path, false), resource.path);
      await page.evaluate(() => window.tabsTeardown.mountPanel('alpha'));
      assert.equal(await resource.requested(), 'alpha');
      await page.waitForFunction(() => window.tabsTeardown.panelText() === 'Loading');

      await page.evaluate(() => window.tabsTeardown.removePanel());
      assertCleanupError(await waitErrors(page), panelSource);
      assert.deepEqual(await page.evaluate(() => window.tabsTeardown.savedPanelRead()), {
        read: null,
        value: { kind: 'loading', requested: 'alpha' },
      });
      // useTaskLifetime still retires the task after the failing view cleanup.
      await page.waitForFunction(() => window.tabsTeardown.calls()[0]?.aborted === true);
    }
  );
});
