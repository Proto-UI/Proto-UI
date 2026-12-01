import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredSource } from './fixtures/authoring-source.mjs';
import {
  controlledSelection,
  orderedSignalLedger,
  resumedFailure,
} from './fixtures/backend-programs.ts';
import { assertOrderedLedger } from './fixtures/ordered-ledger-host.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));
const trace = JSON.parse(
  await readFile(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);

test('Web Components print resolved segments on private fields and observe the shared ledger trace', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-host-state-web-components-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const linked = path.join(directory, 'node_modules/@proto.ui/compiler');
  await mkdir(path.dirname(linked), { recursive: true });
  await symlink(compiler, linked, 'dir');
  const ledger = emitWebComponents(orderedSignalLedger());
  // A custom element class with private state and no framework at all.
  assert.match(ledger, /class Ledger extends HTMLElement/);
  assert.doesNotMatch(
    ledger,
    /FieldStore|FieldDraft|SignalQueue|from "react"|from "vue"|support\/react/
  );
  await writeFile(path.join(directory, 'Ledger.ts'), ledger);
  // The authored Toggle prints and type-checks too.
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle');
  await writeFile(path.join(directory, 'ControlledToggle.ts'), emitWebComponents(toggle.component));
  const badge = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url)),
      'compile',
      fileURLToPath(
        new URL('../../../internal/compiler/examples/readonly-badge.proto.ts.txt', import.meta.url)
      ),
      '--target',
      'web-components',
      '--name',
      'Reflect',
      '--out',
      path.join(directory, 'AuthoringBadge.ts'),
    ],
    { encoding: 'utf8' }
  );
  assert.equal(badge.status, 0, badge.stderr);
  // An element shares its namespace with the platform. `prefix` is already a
  // member of every Element, so a prop of that name is refused, not overwritten.
  assert.throws(
    () => emitWebComponents(controlledSelection()),
    (error) => error.code === 'host-name' && /cannot expose "prefix"/.test(error.message)
  );
  const app = path.join(directory, 'host-state.ts');
  await copyFile(new URL('./consumers/web-components/host-state.ts.in', import.meta.url), app);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([app, path.join(directory, 'ControlledToggle.ts')], {
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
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
  const bundle = await build({
    entryPoints: [app],
    bundle: true,
    write: false,
    metafile: true,
    define: { LEDGER_PROPS: JSON.stringify(trace.props) },
  });
  // Nothing of a framework is bundled.
  assert.deepEqual(
    Object.keys(bundle.metafile.inputs).filter((input) =>
      /[\\/](react(-dom)?|vue|@vue)[\\/]/.test(input)
    ),
    []
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'warning' || message.type() === 'error') errors.push(message.text());
  });
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const seen = [];
  for (const [kind, argument, extra] of trace.steps) {
    seen.push(
      await page.evaluate(
        ([kind, argument, extra]) => {
          const ledger = window.ledgerTrace;
          if (kind === 'props') return ledger.props(argument);
          if (kind === 'reenter') return ledger.reenter();
          if (kind === 'call') return ledger.call(argument, extra);
          return kind === 'click' ? ledger.click() : ledger.snapshot();
        },
        [kind, argument, extra]
      )
    );
  }
  assert.deepEqual(JSON.parse(JSON.stringify(seen)), trace.expected);
  assert.deepEqual(errors, []);
  await t.test('ordered signals observe committed state before a queued reentry', () =>
    assertOrderedLedger(page)
  );
  await t.test('CLI-generated Web Components keep typed inputs across native upgrade', async () => {
    const { detachedOwn, first, later } = await page.evaluate(() =>
      window.ledgerTrace.propertyUpgrade()
    );
    assert.equal(detachedOwn, false);
    assert.deepEqual(first, [
      { own: false, text: 'before definition', color: 'red' },
      { own: false, text: 'before explicit upgrade', color: '' },
      { own: false, text: 'after definition', color: 'red' },
    ]);
    assert.deepEqual(later, [
      { own: false, text: 'updated after definition', color: 'red' },
      { own: false, text: 'updated after explicit upgrade', color: '' },
      { own: false, text: 'updated control', color: 'red' },
    ]);
    assert.deepEqual(errors, []);
  });
  assert.deepEqual(errors, []);

  await t.test(
    'Web Components retain a synchronous move and retire only the current disconnect',
    async () => {
      assert.deepEqual(await page.evaluate(() => window.ledgerTrace.toggleLifetime()), {
        staleConnection: { rendered: false, paints: [] },
        beforeFirstConnection: true,
        firstConnection: {
          action: 'committed',
          active: true,
          connections: [false, true],
          paints: [true],
        },
        moved: { active: true, sameButton: true, changes: [true] },
        checkpointAction: 'committed',
        retiredAction: 'disposed',
        retiredActive: 'disposed',
        retiredChanges: [true, false],
        detachedPatches: 0,
        reconnected: { active: true, newButton: true },
        active: false,
        controlledReconnect: true,
        changes: [true, false, false],
      });
      assert.deepEqual(errors, []);
    }
  );

  await t.test(
    'Web Components revoke projected reads even without an input read or action lease',
    async () => {
      const actual = await page.evaluate(() => window.ledgerTrace.projectionRetirement());
      assert.ok(actual.before.count > 0);
      assert.equal(actual.before.label, 'working');
      assert.deepEqual(actual.retired, { count: 'disposed', label: 'disposed' });
      assert.deepEqual(actual.reconnected, { count: 0, label: 'reconnected' });
      assert.deepEqual(errors, []);
    }
  );

  // A body this target does not cover yet is refused with its reason.
  assert.throws(
    () => emitWebComponents(resumedFailure()),
    (error) =>
      error.category === 'backend-missing' &&
      /does not lower .* yet: it declares a task/.test(error.message)
  );
});
