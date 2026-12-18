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
import { authoredShelfSource } from './fixtures/authoring-source.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));

test('Web Components reports the owner when a keyed child spans host parents', () => {
  const ir = structuredClone(authoredShelfSource().component);
  const [first, separator, second] = ir.view.children;
  ir.view.children = [first, { ...separator, children: [second] }];
  assert.throws(
    () => emitWebComponents(ir),
    (error) => {
      assert.equal(error.name, 'ComponentIRDiagnostic');
      assert.equal(error.code, 'host-lowering');
      assert.deepEqual(error.source, ir.source);
      assert.deepEqual(error.bindings, [ir.id]);
      assert.ok(
        error.message.includes(
          `Web Components cannot compose ${JSON.stringify(second.component)} under two host elements.`
        )
      );
      return true;
    }
  );
});

test('a custom element composes keyed children, moves them with their state and retires a removed key', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-compose-web-components-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const linked = path.join(directory, 'node_modules/@proto.ui/compiler');
  await mkdir(path.dirname(linked), { recursive: true });
  await symlink(compiler, linked, 'dir');
  const shelf = emitWebComponents(authoredShelfSource().component);
  // The parent builds each child with its own constructor, whatever tag the consumer chose.
  assert.match(shelf, /new KeyedChildren\(\(\) => createChild\(Tally, "Tally"\)\)/);
  await writeFile(path.join(directory, 'Shelf.ts'), shelf);
  const app = path.join(directory, 'shelf-client.ts');
  await copyFile(new URL('./consumers/web-components/shelf.ts.in', import.meta.url), app);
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
  assert.deepEqual(await page.evaluate(() => window.shelfTrace), {
    missing: 'unregistered-child',
    initial: ['a-', '|', 'b-'],
    flipped: { texts: ['a+', '|', 'b-'], on: true, shelf: false },
    pressed: true,
    swapped: { texts: ['b-', '|', 'a+'], kept: true, on: true },
    replaced: { texts: ['c-', '|', 'a+'], fresh: true, kept: true, removed: true, released: 0 },
    restored: { hidden: true, moved: true, retired: true, fresh: true, texts: ['c-', '|', 'a-'], on: false },
    resources: ['attach first', 'abort first', 'cleanup', 'attach next', 'click next', 'abort next', 'cleanup'],
    failures: ['attach failed', 'first', 'cleanup failed', 'second', 'released'],
  });
  assert.deepEqual(errors, []);
});
