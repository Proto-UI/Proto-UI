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
import { orderedSignalLedger } from './fixtures/backend-programs.ts';
import { assertOrderedLedger } from './fixtures/ordered-ledger-host.mjs';

const trace = JSON.parse(
  await readFile(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));

test('React compatibility profiles preserve the shared transaction trace', async (t) => {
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
  const earlier = emitReact(orderedSignalLedger(), { minimumReact: '18.3' });
  const current = emitReact(orderedSignalLedger(), { minimumReact: '19.2' });
  // Both compatibility profiles keep state in React and deliver ordered signals
  // without a generic state store, draft, or runtime effect queue.
  assert.match(earlier, /sendSignals\(/);
  assert.match(earlier, /useState/);
  assert.match(earlier, /@proto\.ui\/compiler\/support\/react\/earlier/);
  assert.doesNotMatch(current, /@proto\.ui\/compiler\/support\/react\/earlier/);
  assert.doesNotMatch(earlier, /FieldStore|FieldDraft|SignalQueue|useSyncExternalStore/);
  assert.doesNotMatch(current, /FieldStore|FieldDraft|SignalQueue|useSyncExternalStore/);
  await writeFile(path.join(directory, 'LedgerEarlier.tsx'), earlier);
  await writeFile(path.join(directory, 'LedgerCurrent.tsx'), current);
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
  // Props are shared, so each compatibility profile starts the trace from a fresh page.
  const earlierTrace = await run('earlier');
  await ordered('earlier');
  await page.reload();
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const currentTrace = await run('current');
  await ordered('current');
  // Each profile must satisfy the independent trace shared by every target.
  assert.deepEqual(currentTrace, trace.expected);
  assert.deepEqual(earlierTrace, trace.expected);
  assert.deepEqual(errors, []);
});
