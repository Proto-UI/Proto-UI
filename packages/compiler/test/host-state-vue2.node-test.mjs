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
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { assertAuthoredBadge } from './fixtures/authored-badge-host.mjs';
import { assertAuthoredCreated } from './fixtures/authored-created-host.mjs';
import { assertAuthoredModelSwitch } from './fixtures/authored-model-switch-host.mjs';
import { assertAuthoredToggle } from './fixtures/authored-toggle-host.mjs';
import {
  authoredBadgeSource,
  authoredControlledSwitchSource,
  authoredCreatedSource,
  authoredSource,
} from './fixtures/authoring-source.mjs';
import { controlledSelection, orderedSignalLedger } from './fixtures/vue-backend-programs.ts';
import { assertOrderedLedger } from './fixtures/ordered-ledger-host.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const trace = JSON.parse(
  await readFile(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);

test('Vue 2 prints resolved segments in the Options API and observes the shared ledger trace', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-host-state-vue2-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  for (const [name, source] of [
    ['@proto.ui/compiler', compiler],
    ['vue', path.dirname(require.resolve('vue2/package.json'))],
  ]) {
    const destination = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  }
  const ledger = emitVue2(orderedSignalLedger());
  // Vue 2.6 uses its Options API and native observation.
  assert.match(ledger, /Vue\.extend/);
  assert.doesNotMatch(
    ledger,
    /FieldStore|FieldDraft|SignalQueue|shallowRef|from "react"|support\/react/
  );
  await writeFile(path.join(directory, 'Ledger.ts'), ledger);
  await writeFile(
    path.join(directory, 'AuthoringBadge.ts'),
    emitVue2(authoredBadgeSource().component)
  );
  const created = authoredCreatedSource();
  assert.equal(created.status, 'produced', JSON.stringify(created.diagnostics));
  assert.equal(created.component.created.length, 2);
  await writeFile(path.join(directory, 'SynchronousCreated.ts'), emitVue2(created.component));
  // The other synchronous fixtures print and type-check too.
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle');
  await writeFile(path.join(directory, 'ControlledToggle.ts'), emitVue2(toggle.component));
  const controlledSwitch = authoredControlledSwitchSource();
  await writeFile(
    path.join(directory, 'ControlledSwitch.ts'),
    emitVue2(controlledSwitch.component)
  );
  await writeFile(path.join(directory, 'SelectionControl.ts'), emitVue2(controlledSelection()));
  const app = path.join(directory, 'host-state.ts');
  await copyFile(new URL('./consumers/vue2/host-state.ts.in', import.meta.url), app);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram(
      [
        app,
        path.join(directory, 'ControlledToggle.ts'),
        path.join(directory, 'ControlledSwitch.ts'),
        path.join(directory, 'SelectionControl.ts'),
      ],
      {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        types: [],
        allowImportingTsExtensions: true,
        strict: true,
        noEmit: true,
      }
    )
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
    define: {
      'process.env.NODE_ENV': '"development"',
      LEDGER_PROPS: JSON.stringify(trace.props),
    },
  });
  // Nothing of React is bundled: neither the library nor React's support modules.
  assert.deepEqual(
    Object.keys(bundle.metafile.inputs).filter((input) => /[\\/]react(-dom)?[\\/]/.test(input)),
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
  await t.test(
    'a Vue 2 ref exposes the declared ledger handle without private data or hooks',
    async () => {
      assert.deepEqual(await page.evaluate(() => window.ledgerTrace.publicSurface()), {
        data: [],
        controlData: [],
        stableControlHandle: true,
        badgeData: [],
        stableBadgeHandle: true,
        members: [
          'apply',
          'bump',
          'count',
          'guarded',
          'ordered',
          'rename',
          'reset',
          'silent',
          'value',
        ],
        writable: false,
        before: 'peer',
        accepted: 'committed',
        rejected: 'failed',
        seen: ['inside'],
        sameHandle: true,
        current: 'inside',
        rendered: 'inside',
        sibling: 'a',
      });
      assert.deepEqual(errors, []);
    }
  );
  await t.test('Vue 2 renders the authored Badge and exposes reactive projections', () =>
    assertAuthoredBadge(page)
  );
  await t.test('Vue 2 separates authored Toggle requests from owner and local commits', () =>
    assertAuthoredToggle(page)
  );
  await t.test('Vue 2 binds controlled prop-signal pairs to the native model option', () =>
    assertAuthoredModelSwitch(page)
  );
  await t.test('Vue 2 dispatches authored creation actions in order per mounted owner', () =>
    assertAuthoredCreated(page)
  );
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
  assert.deepEqual(errors, []);

  await t.test(
    'Vue 2 retains saved handles through native hide and retires them on destroy',
    async () => {
      assert.deepEqual(await page.evaluate(() => window.ledgerTrace.lifetime()), {
        whileHidden: {
          hidden: true,
          sameHandle: true,
          action: 'committed',
          value: 'Hidden update',
        },
        revealed: { visible: true, sameButton: true, text: 'Hidden update' },
        readDisposed: true,
        action: 'disposed',
      });
      assert.equal(await page.locator('#app').innerHTML(), '');
      assert.deepEqual(errors, []);
    }
  );
});
