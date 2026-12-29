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
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { writeGpuiPackage } from './fixtures/gpui-consumer.mjs';
import {
  checkInvertedGuard,
  checkTrace,
  expectedTrace,
  invertWebGuard,
  recording,
  replayBrowser,
  replayFile,
} from './consumers/shared/tabs-replay.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const input = 'context-owned-async-tabs.proto.ts.txt';
const loaderName = 'authoring.load-tab';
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

// The Rust printer emits conditions without JavaScript-style parentheses.
const gpuiStaleGuard = 'if local_1.as_str() != cap_0.as_str() {';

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
  assert.equal(gpuiPanel.split(gpuiStaleGuard).length - 1, 1);
  const reactMutant = invertWebGuard(reactPanel);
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
    const reactTrace = await replayBrowser('React', browser, reactBundle);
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
      const reactMutantTrace = await replayBrowser('React', browser, reactMutantBundle);
      const gpuiMutantTrace = gpuiScenario(gpuiDirectory, { panel: gpuiMutant });
      checkInvertedGuard('React', reactMutantTrace, expected);
      checkInvertedGuard('GPUI', gpuiMutantTrace, expected);
      checkTrace('mutant host comparison', reactMutantTrace, gpuiMutantTrace);
      // Restore the generated artifact in the shared crate for any later consumer.
      writeGpuiSources(gpuiDirectory, { owner: gpuiOwner, panel: gpuiPanel });
    }
  );
});
