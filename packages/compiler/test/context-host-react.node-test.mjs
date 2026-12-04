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
import { authoredContextNoteSource } from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));

async function openReact(t, source, name, client) {
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  const generated = emitReact(source.component);
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-context-host-react-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const link = async (module, target) => {
    const destination = path.join(directory, 'node_modules', module);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(target, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  for (const module of ['react', 'react-dom', '@types/react', '@types/react-dom'])
    await link(module, path.dirname(require.resolve(`${module}/package.json`)));
  await writeFile(path.join(directory, `${name}.tsx`), generated);
  const app = path.join(directory, client.replace(/\.in$/, ''));
  await copyFile(new URL(`./consumers/react/${client}`, import.meta.url), app);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([app], {
      target: ts.ScriptTarget.ES2022,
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
  return { page, errors, generated };
}

test('React host state hands a consumer what its provider published, before React renders', async (t) => {
  const { page, errors, generated } = await openReact(
    t,
    authoredContextNoteSource(),
    'NoteOwner',
    'context-note.tsx.in'
  );
  // Both have an action, so both print on React's own state.
  assert.doesNotMatch(generated, /FieldStore/);
  assert.match(
    generated,
    /useProvidedContext\(SPAN, SPAN_2\(from, to\), \(\) => SPAN_2\(\$self\.from, \$self\.to\)\)/
  );
  await page.waitForFunction(() => window.noteTrace !== undefined);
  assert.deepEqual(await page.evaluate(() => window.noteTrace), {
    initial: 'a..a',
    move: 'committed',
    rendered: 'a..a',
    noted: 'b..b',
  });
  assert.deepEqual(errors, []);
});
