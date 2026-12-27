import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import {
  authoredContextNoteSource,
  authoredContextRelaySource,
  authoredContextSource,
} from './fixtures/authoring-source.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));

test('custom elements hand Context down through context-request events and read the provider when they run', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-context-web-components-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const linked = path.join(directory, 'node_modules/@proto.ui/compiler');
  await mkdir(path.dirname(linked), { recursive: true });
  await symlink(compiler, linked, 'dir');
  await symlink(
    path.resolve(compiler, '../modules/feedback'),
    path.join(directory, 'node_modules/@proto.ui/module-feedback'),
    'dir'
  );
  const level = emitWebComponents(authoredContextSource().component);
  assert.match(level, /new ElementProvider\(this, LEVEL, /);
  await writeFile(path.join(directory, 'LevelOwner.ts'), level);
  const note = authoredContextNoteSource();
  assert.equal(note.status, 'produced', JSON.stringify(note.diagnostics));
  await writeFile(path.join(directory, 'NoteOwner.ts'), emitWebComponents(note.component));
  const relay = authoredContextRelaySource();
  assert.equal(relay.status, 'produced', JSON.stringify(relay.diagnostics));
  await writeFile(path.join(directory, 'RelayOwner.ts'), emitWebComponents(relay.component));
  const app = path.join(directory, 'context-client.ts');
  await copyFile(new URL('./consumers/web-components/context-client.ts.in', import.meta.url), app);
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
  const bundle = await build({ entryPoints: [app], bundle: true, write: false });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  assert.deepEqual(await page.evaluate(() => window.contextTrace), {
    rendered: 'first / first',
    current: 'second',
    initial: 'first',
    updated: 'first / second',
    before: 'a..a',
    noted: 'b..b',
    relayed: ['[first]', '[second]'],
    replacement: {
      afterOld: ['equal', 'equal / equal'],
      afterNew: ['new', 'equal / new'],
      retained: true,
    },
    delivery: { seen: ['initial', 'both', 'one', 'neither'], failures: [[false, 'second'], false] },
    unconnected: 'missing-provider',
    missingProvider: { code: 'missing-provider', debugName: 'level' },
  });
  assert.deepEqual(errors, []);
});
