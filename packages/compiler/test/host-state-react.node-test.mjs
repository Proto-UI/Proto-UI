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
import { emitReact } from '@proto.ui/compiler/targets/react';
import { orderedSignalLedger } from './fixtures/react-v6-programs.ts';
import { assertOrderedLedger } from './fixtures/ordered-ledger-host.mjs';

const trace = JSON.parse(
  await readFile(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);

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
  const optimized = emitReact(orderedSignalLedger());
  const reference = emitReact(orderedSignalLedger(), { minimumReact: '19.2' });
  // Single host-state lowering keeps state in React and holds no draft, queue or store,
  // also for the action that delivers two effects in order.
  assert.match(optimized, /sendSignals\(/);
  assert.match(optimized, /useState/);
  assert.doesNotMatch(optimized, /FieldStore|FieldDraft|SignalQueue|useSyncExternalStore/);
  assert.doesNotMatch(reference, /FieldStore|FieldDraft|SignalQueue|useSyncExternalStore/);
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
    define: { 'process.env.NODE_ENV': '"development"', LEDGER_PROPS: JSON.stringify(trace.props) },
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const run = async (name) => {
    const seen = [];
    for (const [kind, argument, extra] of trace.steps) {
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
    // Every target reports its observations as JSON, which has no undefined.
    return JSON.parse(JSON.stringify(seen));
  };
  const ordered = (name) =>
    t.test(`${name}: ordered signals observe committed state before a queued reentry`, async () => {
      await page.evaluate((name) => window.ledgerOnly(name), name);
      await assertOrderedLedger(page);
    });
  // Props are shared, so each lowering runs the whole trace from a fresh page.
  const optimizedTrace = await run('optimized');
  await ordered('optimized');
  await page.reload();
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const referenceTrace = await run('reference');
  await ordered('reference');
  // The stated trace is shared by every target, so two lowerings that agree on a
  // wrong answer still fail.
  assert.deepEqual(referenceTrace, trace.expected);
  assert.deepEqual(optimizedTrace, trace.expected);
  assert.deepEqual(errors, []);
});
