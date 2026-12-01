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
import { settledLedger } from './fixtures/backend-programs.ts';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));

test('host-state segments publish, fail and deliver like the reference lowering on one trace', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-host-state-react-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  for (const [name, source] of [
    ['@proto.ui/compiler', compiler],
    ...['react', 'react-dom', '@types/react', '@types/react-dom'].map((name) => [
      name,
      path.dirname(require.resolve(`${name}/package.json`)),
    ]),
  ]) {
    const destination = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  }
  const optimized = emitReact(settledLedger());
  const reference = emitReact(settledLedger(), { reference: true });
  // The optimized module keeps state in React and holds no draft, queue or store.
  assert.match(optimized, /useState/);
  assert.doesNotMatch(optimized, /FieldStore|FieldDraft|SignalQueue|useSyncExternalStore/);
  assert.match(reference, /FieldStore/);
  await writeFile(path.join(directory, 'LedgerOptimized.tsx'), optimized);
  await writeFile(path.join(directory, 'LedgerReference.tsx'), reference);
  const app = path.join(directory, 'host-state.tsx');
  await copyFile(new URL('./consumers/react/host-state.tsx.in', import.meta.url), app);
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

  const steps = [
    ['snapshot'],
    ['call', 'apply'], // both writes publish, then the event reads them
    ['props', { next: 'z' }],
    ['call', 'apply'], // the failure discards both writes
    ['call', 'reset'], // always fails
    ['call', 'silent'], // a write without an effect
    ['props', { next: 'n' }],
    ['call', 'bump'], // the caller emits what its helper wrote
    ['props', { locked: true }],
    ['click'], // a disabled control dispatches nothing
    ['call', 'guarded'], // early return
    ['props', { locked: false, next: 'g' }],
    ['click'],
    ['props', { next: 'h' }],
    ['reenter'],
    ['call', 'guarded'], // a listener dispatches again while the effect is delivered
    ['snapshot'],
    ['call', 'rename', 'r'], // a host argument and a composite field
    ['call', 'rename', 'r'], // the same value again
  ];
  const run = async (name) => {
    const seen = [];
    for (const [kind, argument, extra] of steps) {
      seen.push(
        await page.evaluate(
          ([name, kind, argument, extra]) => {
            const trace = window.ledgerTrace;
            if (kind === 'props') return trace.props(argument) ?? null;
            if (kind === 'reenter') return trace.reenter(name) ?? null;
            if (kind === 'call') return trace.call(name, argument, extra);
            return kind === 'click' ? trace.click(name) : trace.snapshot(name);
          },
          [name, kind, argument, extra]
        )
      );
    }
    return seen;
  };
  // Props are shared, so each lowering runs the whole trace from a fresh page.
  const optimizedTrace = await run('optimized');
  await page.reload();
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const referenceTrace = await run('reference');
  assert.deepEqual(optimizedTrace, referenceTrace);

  // The trace itself, so two lowerings that agree on a wrong answer still fail.
  const at = (index) => optimizedTrace[index];
  assert.deepEqual([at(0).value, at(0).count, at(0).text], ['a', 0, 'a']);
  assert.deepEqual(at(1).result, ['committed']);
  assert.deepEqual(at(1).events, [['changed', 'b', 'b', 1]]);
  assert.deepEqual(at(3).result, ['failed', 'not-allowed']);
  assert.deepEqual([at(3).value, at(3).count, at(3).events.length], ['b', 1, 1]);
  assert.deepEqual(at(4).result, ['failed', 'never']);
  assert.deepEqual([at(5).result, at(5).count], [['committed'], 2]);
  assert.deepEqual(at(7).events[1], ['changed', 'n', 'b', 3]);
  assert.deepEqual([at(9).value, at(9).disabled, at(9).events.length], ['b', true, 2]);
  assert.deepEqual(at(10).result, ['committed']);
  assert.deepEqual([at(12).value, at(12).text], ['g', 'g']);
  // The nested action waits for the effect being delivered, then publishes.
  assert.deepEqual(at(15).events.slice(-2), [
    ['changed', 'h', 'h', 3],
    ['nested', 'queued', 3],
  ]);
  assert.deepEqual([at(16).value, at(16).count, at(16).tone], ['h', 4, 'ledger ledger-idle']);
  assert.deepEqual(
    [at(17).result, at(17).text, at(17).tone],
    [['committed'], 'r', 'ledger ledger-renamed']
  );
  assert.deepEqual(at(18), at(17));
  assert.deepEqual(errors, []);
});
