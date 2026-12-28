// Both generated consumers execute the same input-only recording. The oracle below is
// written from the authored Tabs contract, independent of either driver or generated code.
// Requires Chromium (PUI_CHROMIUM_EXECUTABLE) and the pinned GPUI SDK like the existing
// tabs-source-react and gpui-target consumer tests.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { writeGpuiPackage } from './fixtures/gpui-consumer.mjs';
import { openTabsServer } from './consumers/react/tabs-server.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const replayFile = new URL('./fixtures/tabs-replay.json', import.meta.url);
const recording = JSON.parse(readFileSync(replayFile, 'utf8'));
const input = 'context-owned-async-tabs.proto.ts.txt';
const loaderName = 'authoring.load-tab';
const staleLabel = 'Selection changed; reload requested content';
const ALPHA = 'Amber field notes';
const BETA = 'Blue archive';
const MISSING = 'No document for missing';

function produced(result) {
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const ownerSource = authoredSource(input, 'AsyncTabsOwner', 'default');
const panelSource = authoredSource(input, 'AsyncTabPanel', 'AsyncTabPanel');
const owner = produced(ownerSource);
const panel = produced(panelSource);
assert.equal(owner.source.file, panel.source.file);
assert.match(owner.source.file, /context-owned-async-tabs\.proto\.ts\.txt$/);

const reactBindings = { [loaderName]: { module: './tabs-loader', export: 'loadTab' } };
const gpuiOwnerBindings = { [loaderName]: { path: 'crate::tabs_loader::load_owner_tab' } };
const gpuiPanelBindings = { [loaderName]: { path: 'crate::tabs_loader::load_panel_tab' } };
const reactOwner = emitReact(owner, { bindings: reactBindings });
const reactPanel = emitReact(panel, { bindings: reactBindings });
const gpuiOwner = emitGpui(owner, { bindings: gpuiOwnerBindings });
const gpuiPanel = emitGpui(panel, { bindings: gpuiPanelBindings });

const loading = (requested) => ({ kind: 'loading', requested });
const ready = (selected, text) => ({ kind: 'ready', selected, text });
const failed = (selected, message) => ({
  kind: 'failed',
  selected,
  failure: { kind: 'unavailable', message },
});
const stale = (requested, current) => ({ kind: 'stale', requested, current });
const cancelled = () => ({ kind: 'cancelled' });

function labelOf(panelState) {
  switch (panelState.kind) {
    case 'idle':
      return 'Idle';
    case 'loading':
      return 'Loading';
    case 'ready':
      return panelState.text;
    case 'failed':
      return panelState.failure.message;
    case 'stale':
      return staleLabel;
    case 'cancelled':
      return 'Cancelled';
    default:
      throw new Error(`Unknown panel state ${panelState.kind}`);
  }
}

function expectedTrace() {
  const trace = [];
  const requests = [];
  const record = (step, panelState) =>
    trace.push({
      step,
      panel: panelState,
      label: labelOf(panelState),
      requests: structuredClone(requests),
    });
  const atIssue = (panelState) => ({ panel: panelState, label: labelOf(panelState) });
  const pending = (selected, panelState) => {
    const request = { selected, atIssue: atIssue(panelState), result: null, withdrawn: false };
    requests.push(request);
    return request;
  };

  const loadingAlpha = loading('alpha');
  const first = pending('alpha', loadingAlpha);
  record('mount', loadingAlpha);
  record('rebound-pending', loadingAlpha);
  first.result = { kind: 'ok', value: ALPHA };
  record('stale-late-completion', stale('alpha', 'beta'));

  const loadingBeta = loading('beta');
  const beta = pending('beta', loadingBeta);
  record('loading-beta', loadingBeta);
  beta.result = { kind: 'ok', value: BETA };
  record('ready-beta', ready('beta', BETA));

  record('select-missing', ready('beta', BETA));
  const loadingMissing = loading('missing');
  const missing = pending('missing', loadingMissing);
  record('loading-missing', loadingMissing);
  missing.result = { kind: 'err', message: MISSING };
  record('failed-business', failed('missing', MISSING));

  record('select-alpha', failed('missing', MISSING));
  const old = pending('alpha', loadingAlpha);
  record('latest-first-loading', loadingAlpha);
  record('select-beta', loadingAlpha);
  const loadingBetaAgain = loading('beta');
  const current = pending('beta', loadingBetaAgain);
  record('latest-superseded-loading', loadingBetaAgain);
  current.result = { kind: 'ok', value: BETA };
  record('latest-ready', ready('beta', BETA));
  old.result = { kind: 'ok', value: ALPHA };
  record('latest-late-ignored', ready('beta', BETA));

  const stopped = pending('beta', loadingBetaAgain);
  record('loading-cancel', loadingBetaAgain);
  stopped.withdrawn = true;
  record('cancelled-transport-closed', cancelled());
  const late = pending('beta', loadingBeta);
  record('loading-uncancellable', loadingBeta);
  record('cancelled', cancelled());
  late.result = { kind: 'ok', value: BETA };
  record('cancelled-late', cancelled());

  const retired = pending('beta', loadingBeta);
  record('retiring-pending', loadingBeta);
  const fresh = pending('alpha', loadingAlpha);
  record('replacement-loading', loadingAlpha);
  fresh.result = { kind: 'ok', value: ALPHA };
  record('replacement-ready', ready('alpha', ALPHA));
  retired.result = { kind: 'ok', value: BETA };
  record('retired-late-ignored', ready('alpha', ALPHA));
  return trace;
}

function createReactWorkspace(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-longitudinal-react-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const modules = path.join(directory, 'node_modules');
  mkdirSync(path.join(modules, '@proto.ui'), { recursive: true });
  symlinkSync(compiler, path.join(modules, '@proto.ui', 'compiler'), 'dir');
  for (const name of ['react', 'react-dom', '@types/react', '@types/react-dom']) {
    mkdirSync(path.dirname(path.join(modules, name)), { recursive: true });
    symlinkSync(
      path.dirname(require.resolve(`${name}/package.json`)),
      path.join(modules, name),
      'dir'
    );
  }
  writeFileSync(path.join(directory, 'AsyncTabsOwner.tsx'), reactOwner);
  writeFileSync(path.join(directory, 'AsyncTabPanel.tsx'), reactPanel);
  copyFileSync(
    new URL('./consumers/react/tabs-loader.ts.in', import.meta.url),
    path.join(directory, 'tabs-loader.ts')
  );
  copyFileSync(
    new URL('./consumers/react/tabs-source.tsx.in', import.meta.url),
    path.join(directory, 'tabs-source.tsx')
  );
  return directory;
}

function typecheckReact(directory) {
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
  const app = path.join(directory, 'tabs-source.tsx');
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
}

async function bundleReact(directory, panelText) {
  const panelFile = path.join(directory, 'AsyncTabPanel.tsx');
  const original = readFileSync(panelFile, 'utf8');
  try {
    writeFileSync(panelFile, panelText);
    const built = await build({
      entryPoints: [path.join(directory, 'tabs-source.tsx')],
      bundle: true,
      write: false,
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"development"' },
    });
    return built.outputFiles[0].text;
  } finally {
    writeFileSync(panelFile, original);
  }
}

async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)));
      })
  );
}

async function waitCalls(page, count) {
  await page.waitForFunction((expected) => window.tabsTrace.calls().length >= expected, count);
  const observed = await page.evaluate(() => ({
    calls: window.tabsTrace.calls(),
    unexpected: window.tabsTrace.unexpectedCalls(),
  }));
  assert.deepEqual(observed.unexpected, []);
  assert.equal(observed.calls.length, count);
}

async function waitDelivery(page, index, delivery) {
  await page.waitForFunction(
    ({ index, delivery }) => window.tabsTrace.calls()[index]?.delivery === delivery,
    { index, delivery }
  );
}

async function snapshot(page, step, count) {
  await waitCalls(page, count);
  await settle(page);
  await waitCalls(page, count);
  return page.evaluate((step) => {
    const current = window.tabsTrace.snapshot();
    if (!current) throw new Error('the panel is not mounted');
    const requests = window.tabsTrace.calls().map((call) => ({
      selected: call.selected,
      withdrawn: call.delivery === 'rejected',
      atIssue: call.atIssue ? { panel: call.atIssue.panel, label: call.atIssue.label } : null,
      result:
        call.result === null
          ? null
          : call.result.kind === 'ok'
            ? { kind: 'ok', value: call.result.value }
            : { kind: 'err', message: call.result.error.message },
    }));
    return { step, panel: current.panel, label: current.label, requests };
  }, step);
}

async function reactScenario(browser, script) {
  const cleanups = [];
  const server = await openTabsServer({ after: (cleanup) => cleanups.push(cleanup) });
  let context;
  try {
    context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(server.origin);
    await page.addScriptTag({ content: script });
    const trace = [];
    const enqueue = (resource, cancellable) =>
      page.evaluate(({ path, cancellable }) => window.tabsTrace.enqueue(path, cancellable), {
        path: resource.path,
        cancellable,
      });

    const resources = [];
    let selection;
    for (const [step, action] of recording) {
      try {
        switch (action.op) {
          case 'mount':
          case 'replace':
          case 'reload': {
            const reload = action.op === 'reload';
            if (!reload) selection = action.selected;
            const resource = server.resource(
              selection,
              { alpha: ALPHA, beta: BETA, missing: MISSING }[selection],
              { status: selection === 'missing' ? 404 : 200 }
            );
            const cancellable = reload ? action.cancellable : true;
            await enqueue(resource, cancellable);
            if (reload) {
              assert.equal(await page.evaluate(() => window.tabsTrace.reload()), 'committed');
            } else {
              if (action.op === 'replace') {
                await page.evaluate(() => {
                  window.tabsTrace.remember();
                  window.tabsTrace.remove();
                });
                await settle(page);
                assert.deepEqual(await page.evaluate(() => window.tabsTrace.savedAfterRemoval()), {
                  read: 'disposed',
                  reload: 'disposed',
                });
              }
              await page.evaluate((key) => window.tabsTrace.mountPanel(key), selection);
            }
            assert.equal(await resource.requested(), selection);
            resources.push({ resource, cancellable });
            break;
          }
          case 'rebind':
            selection = action.selected;
            await page.evaluate((key) => window.tabsTrace.replaceProvider(key), selection);
            break;
          case 'release':
            resources[action.request].resource.release();
            await waitDelivery(page, action.request, 'returned');
            break;
          case 'cancel': {
            const { resource, cancellable } = resources.at(-1);
            assert.equal(await page.evaluate(() => window.tabsTrace.cancel()), 'committed');
            if (cancellable) {
              await waitDelivery(page, resources.length - 1, 'rejected');
              assert.deepEqual(await resource.closed(), { finished: false });
            }
            break;
          }
          default:
            assert.fail(`Unknown Tabs operation ${action.op}`);
        }
        trace.push(await snapshot(page, step, resources.length));
      } catch (cause) {
        throw new Error(`React replay failed at ${step}`, { cause });
      }
    }
    assert.deepEqual(errors, []);
    return trace;
  } finally {
    await context?.close();
    for (const cleanup of cleanups.reverse()) await cleanup();
  }
}

function createGpuiWorkspace(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-longitudinal-gpui-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(path.join(directory, 'src'));
  mkdirSync(path.join(directory, 'tests', 'tabs_source'), { recursive: true });
  cpSync(
    new URL('./consumers/gpui/tests/tabs_source/documents', import.meta.url),
    path.join(directory, 'tests', 'tabs_source', 'documents'),
    { recursive: true }
  );
  copyFileSync(
    new URL('./consumers/gpui/src/tabs_loader.rs', import.meta.url),
    path.join(directory, 'src', 'tabs_loader.rs')
  );
  copyFileSync(
    new URL('./fixtures/gpui-longitudinal.rs', import.meta.url),
    path.join(directory, 'tests', 'longitudinal.rs')
  );
  writeFileSync(
    path.join(directory, 'src', 'lib.rs'),
    'pub mod async_tab_panel;\npub mod tabs_loader;\npub mod tabs_owner;\n'
  );
  copyFileSync(replayFile, path.join(directory, 'tests', 'tabs-replay.json'));
  writeGpuiPackage(directory, {
    name: 'gpui-longitudinal-consumer',
    lib: 'generated_gpui_consumer',
    devDependencies: 'serde_json = "1"\nserde = { version = "1", features = ["derive"] }\n',
  });
  writeGpuiSources(directory, { owner: gpuiOwner, panel: gpuiPanel });
  return directory;
}

function writeGpuiSources(directory, { owner, panel }) {
  writeFileSync(path.join(directory, 'src', 'tabs_owner.rs'), owner);
  writeFileSync(path.join(directory, 'src', 'async_tab_panel.rs'), panel);
}

function gpuiScenario(directory, { owner = gpuiOwner, panel = gpuiPanel } = {}) {
  writeGpuiSources(directory, { owner, panel });
  const result = spawnSync(
    'cargo',
    [
      'test',
      '--manifest-path',
      path.join(directory, 'Cargo.toml'),
      '--test',
      'longitudinal',
      '--',
      '--exact',
      'longitudinal_trace',
      '--nocapture',
      '--color',
      'never',
    ],
    {
      cwd: directory,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`);
  const marker = '__PROTO_UI_LONGITUDINAL_TRACE__';
  const line = result.stdout.split(/\r?\n/).find((text) => text.includes(marker));
  assert.ok(line, `missing GPUI trace in output:\n${result.stdout}\n${result.stderr}`);
  return JSON.parse(line.slice(line.indexOf(marker) + marker.length));
}

const reactStaleGuard = 'if (current !== requested) {';
// The Rust printer emits conditions without JavaScript-style parentheses.
const gpuiStaleGuard = 'if local_1.as_str() != cap_0.as_str() {';

function firstDifference(actual, expected) {
  for (let index = 0; index < Math.max(actual.length, expected.length); index++) {
    if (!isDeepStrictEqual(actual[index], expected[index])) return index;
  }
  return -1;
}

function checkTrace(host, actual, expected) {
  const index = firstDifference(actual, expected);
  if (index < 0) return;
  const step = expected[index]?.step ?? actual[index]?.step;
  assert.deepEqual(
    actual[index],
    expected[index],
    `${host} first diverged at step ${index + 1} (${step})\nexpected: ${JSON.stringify(expected[index])}\nactual: ${JSON.stringify(actual[index])}`
  );
}

test('the input recording covers every checkpoint and detects truncated or extra traces', () => {
  const expected = expectedTrace();
  const names = recording.map(([step]) => step);
  assert.ok(names.length > 0);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(
    names,
    expected.map(({ step }) => step)
  );
  assert.throws(
    () => checkTrace('truncated', expected.slice(0, -1), expected),
    /retired-late-ignored/
  );
  assert.throws(() => checkTrace('extra', [...expected, expected[0]], expected), /mount/);
});

test('React and GPUI keep one authored Proto longitudinal trace and reject generated-artifact mutation', async (t) => {
  const expected = expectedTrace();
  assert.equal(reactPanel.split(reactStaleGuard).length - 1, 1);
  assert.equal(gpuiPanel.split(gpuiStaleGuard).length - 1, 1);
  const reactMutant = reactPanel.replace(reactStaleGuard, 'if (current === requested) {');
  const gpuiMutant = gpuiPanel.replace(gpuiStaleGuard, 'if local_1.as_str() == cap_0.as_str() {');
  assert.notEqual(reactMutant, reactPanel);
  assert.notEqual(gpuiMutant, gpuiPanel);

  const reactDirectory = createReactWorkspace(t);
  typecheckReact(reactDirectory);
  const reactBundle = await bundleReact(reactDirectory, reactPanel);
  const reactMutantBundle = await bundleReact(reactDirectory, reactMutant);
  const gpuiDirectory = createGpuiWorkspace(t);

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  await t.test('both generated artifacts follow the same expected longitudinal trace', async () => {
    const reactTrace = await reactScenario(browser, reactBundle);
    const gpuiTrace = gpuiScenario(gpuiDirectory);
    checkTrace('React', reactTrace, expected);
    checkTrace('GPUI', gpuiTrace, expected);
    t.diagnostic(
      `${expected.length} checkpoints, ${expected.at(-1).requests.length} requests per host`
    );
  });

  await t.test(
    'inverting both post-await selection guards first diverges on stale-late-completion',
    async () => {
      const reactMutantTrace = await reactScenario(browser, reactMutantBundle);
      const gpuiMutantTrace = gpuiScenario(gpuiDirectory, { panel: gpuiMutant });
      for (const [host, trace] of [
        ['React', reactMutantTrace],
        ['GPUI', gpuiMutantTrace],
      ]) {
        assert.equal(trace.length, expected.length);
        const index = firstDifference(trace, expected);
        assert.equal(trace[index]?.step, 'stale-late-completion', host);
        assert.deepEqual(trace[index].panel, ready('beta', ALPHA), host);
      }
      checkTrace('mutant host comparison', reactMutantTrace, gpuiMutantTrace);
      // Restore the generated artifact in the shared crate for any later consumer.
      writeGpuiSources(gpuiDirectory, { owner: gpuiOwner, panel: gpuiPanel });
    }
  );
});
