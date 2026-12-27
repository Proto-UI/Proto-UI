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
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredContextTaskSource } from './fixtures/authoring-source.mjs';
import { openVueConsumer } from './fixtures/open-vue-consumer.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const bindings = { 'fixture.context-turn': { module: './context-turn', export: 'waitTurn' } };
const shared = [
  ['shared/context-turn.ts.in', 'context-turn.ts'],
  ['shared/context-task-trace.ts.in', 'context-task-trace.ts'],
];
// The task read "first" before its await. After it, the provider holds "second".
const expected = { before: ['first'], selected: 'committed', logged: 'first>second=go' };

async function openPage(t, generated, files, client, react) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-context-task-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const link = async (module, target) => {
    const destination = path.join(directory, 'node_modules', module);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(target, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  await link('@proto.ui/module-feedback', path.resolve(compiler, '../modules/feedback'));
  if (react)
    for (const module of ['react', 'react-dom', '@types/react', '@types/react-dom'])
      await link(module, path.dirname(require.resolve(`${module}/package.json`)));
  await writeFile(path.join(directory, generated.name), generated.text);
  for (const [fixture, name] of files)
    await copyFile(new URL(`./consumers/${fixture}`, import.meta.url), path.join(directory, name));
  const app = path.join(directory, client);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([app], {
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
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
  const bundle = await build({
    entryPoints: [app],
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
  return { page, errors };
}

async function trace(page) {
  await page.waitForFunction(() => window.contextTaskTrace !== undefined);
  return page.evaluate(() => window.contextTaskTrace);
}

const source = authoredContextTaskSource();
assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));

for (const runtime of ['vue2', 'vue3']) {
  test(`${runtime} hands a task the Context value its provider holds at each resume`, async (t) => {
    const { page, errors } = await openVueConsumer(t, runtime, {
      source,
      bindings,
      client: 'context-task-client.ts',
      files: [...shared, [`${runtime}/context-task-client.ts.in`, 'context-task-client.ts']],
    });
    assert.deepEqual(await trace(page), expected);
    assert.deepEqual(errors, []);
  });
}

test('custom elements hand a task the Context value its provider holds at each resume', async (t) => {
  const text = emitWebComponents(source.component, { bindings });
  const { page, errors } = await openPage(
    t,
    { name: 'LevelTaskOwner.ts', text },
    [...shared, ['web-components/context-task-client.ts.in', 'context-task-client.ts']],
    'context-task-client.ts'
  );
  assert.deepEqual(await trace(page), expected);
  assert.deepEqual(errors, []);
});

test('React host state hands a task the Context value its provider holds at each resume', async (t) => {
  const text = emitReact(source.component, { bindings });
  // Every body prints on React's own state.
  assert.doesNotMatch(text, /FieldStore/);
  const { page, errors } = await openPage(
    t,
    { name: 'LevelTaskOwner.tsx', text },
    [...shared, ['react/context-task.tsx.in', 'context-task.tsx']],
    'context-task.tsx',
    true
  );
  assert.deepEqual(await trace(page), expected);
  assert.deepEqual(errors, []);
});
