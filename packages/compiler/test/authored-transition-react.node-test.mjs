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
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReact } from '@proto.ui/compiler/targets/react';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const root = fileURLToPath(new URL('../../../', import.meta.url));

function compileAuthoredTransition() {
  const entry = fileURLToPath(
    new URL('./fixtures/authoring-transition/transition.proto.ts.txt', import.meta.url)
  );
  const project = fileURLToPath(
    new URL('./fixtures/authoring-transition/tsconfig.json', import.meta.url)
  );
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: root,
    project,
  });
  const result = produceComponentIR(program, {
    fileName: entry,
    publicName: 'AuthoringTransition',
    exportName: 'default',
  });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function openConsumer(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-transition-react-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const modules = path.join(directory, 'node_modules');
  await mkdir(path.join(modules, '@proto.ui'), { recursive: true });
  await mkdir(path.join(modules, '@types'), { recursive: true });
  await symlink(compiler, path.join(modules, '@proto.ui/compiler'), 'dir');
  for (const name of ['react', 'react-dom', '@types/react', '@types/react-dom']) {
    await symlink(
      path.dirname(require.resolve(`${name}/package.json`)),
      path.join(modules, name),
      'dir'
    );
  }

  const component = compileAuthoredTransition();
  const bindings = {
    'fixture.transition-timer': {
      module: './transition-timer',
      export: 'waitTransitionTimer',
    },
  };
  const generated = emitReact(component, { bindings });
  // Its task only reads and writes state, so the whole component prints on host state.
  assert.doesNotMatch(generated, /FieldStore|FieldDraft|SignalQueue|useSyncExternalStore/);
  await writeFile(path.join(directory, 'AuthoringTransition.tsx'), generated);
  for (const name of ['transition-timer.ts', 'transition-client.tsx']) {
    await copyFile(
      new URL(`./consumers/react/${name}.in`, import.meta.url),
      path.join(directory, name)
    );
  }

  const app = path.join(directory, 'transition-client.tsx');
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
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return { page, pageErrors };
}

test('authored Transition lowers through 0.4 lifecycle, handles reentrant enter in afterLeave, rejects stale completion, and isolates disposed owners', async (t) => {
  const { page, pageErrors } = await openConsumer(t);
  const snapshot = () => page.evaluate(() => window.transitionTrace.snapshot());

  // 1. Cold start: closed, present=false, generation=0
  await page.evaluate(() => window.transitionTrace.mount(false, 'first'));
  assert.deepEqual(await snapshot(), {
    phase: 'closed',
    present: false,
    generation: 0,
    text: 'closed',
    className: 'transition-closed',
  });

  // 2. enter -> entering (present=true, gen=1) -> complete(1) -> entered
  assert.equal(await page.evaluate(() => window.transitionTrace.enter()), 'committed');
  assert.deepEqual(await snapshot(), {
    phase: 'entering',
    present: true,
    generation: 1,
    text: 'entering',
    className: 'transition-present',
  });
  assert.equal(await page.evaluate(() => window.transitionTrace.complete(1)), 'committed');
  assert.deepEqual(await snapshot(), {
    phase: 'entered',
    present: true,
    generation: 1,
    text: 'entered',
    className: 'transition-present',
  });
  // Explicit complete cancelled timer #1.
  const timersAfterEnter = await page.evaluate(() => window.transitionTrace.timers());
  assert.equal(timersAfterEnter.length, 1);
  assert.equal(timersAfterEnter[0].aborted, true);
  assert.deepEqual(timersAfterEnter[0].reason, { status: 'cancelled' });

  // 3. leave -> leaving (gen=2) -> complete(2) with synchronous reentrant enter() inside afterLeave!
  // Reproduces the #1018 defect: old leave flow MUST NOT overwrite present back to false.
  await page.evaluate(() => {
    window.transitionTrace.setReenterOnAfterLeave(true);
    window.transitionTrace.enqueueTimer(false); // timer #2 (leave)
    window.transitionTrace.enqueueTimer(false); // timer #3 (reentrant enter, uncancellable to test late completion)
  });
  assert.equal(await page.evaluate(() => window.transitionTrace.leave()), 'committed');
  assert.deepEqual(await snapshot(), {
    phase: 'leaving',
    present: true,
    generation: 2,
    text: 'leaving',
    className: 'transition-present',
  });
  assert.equal(await page.evaluate(() => window.transitionTrace.complete(2)), 'committed');
  // Reentrant enter was queued during afterLeave and ran immediately in the next cycle.
  assert.deepEqual(await snapshot(), {
    phase: 'entering',
    present: true,
    generation: 3,
    text: 'entering',
    className: 'transition-present',
  });
  assert.deepEqual(await page.evaluate(() => window.transitionTrace.queuedReentries()), [
    { status: 'queued' },
  ]);

  // 4. Stale/duplicate complete(2) and late uncancellable timer #2 cannot corrupt generation 3.
  assert.equal(await page.evaluate(() => window.transitionTrace.complete(2)), 'committed');
  await page.evaluate(() => window.transitionTrace.settleTimer(2));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  assert.deepEqual(await snapshot(), {
    phase: 'entering',
    present: true,
    generation: 3,
    text: 'entering',
    className: 'transition-present',
  });

  // 5. Current timer #3 resolves -> transitions generation 3 from entering -> entered.
  await page.evaluate(() => window.transitionTrace.settleTimer(3));
  await page.waitForFunction(() => window.transitionTrace.snapshot().phase === 'entered');
  assert.deepEqual(await snapshot(), {
    phase: 'entered',
    present: true,
    generation: 3,
    text: 'entered',
    className: 'transition-present',
  });

  // 6. Dispose & replacement isolation: start an uncancellable leave timer #4, remember old handle,
  //    replace with new keyed instance, verify old saved callables return disposed and late timer #4
  //    cannot mutate the replacement instance.
  await page.evaluate(() => {
    window.transitionTrace.enqueueTimer(false); // timer #4 (old leave, uncancellable)
    window.transitionTrace.remember();
  });
  assert.equal(await page.evaluate(() => window.transitionTrace.leave()), 'committed');
  assert.equal((await snapshot()).generation, 4);

  await page.evaluate(() => window.transitionTrace.replace('replacement', true));
  assert.deepEqual(await snapshot(), {
    phase: 'entering',
    present: true,
    generation: 1,
    text: 'entering',
    className: 'transition-present',
  });

  // Retiring the old owner signals its pending timer, whether or not the command listens.
  const retired = (await page.evaluate(() => window.transitionTrace.timers())).find(
    (timer) => timer.id === 4
  );
  assert.deepEqual([retired.aborted, retired.state], [true, 'pending']);

  // Saved old callables must all report disposed and not touch the replacement instance.
  assert.deepEqual(await page.evaluate(() => window.transitionTrace.callSaved()), {
    enter: 'disposed',
    leave: 'disposed',
    complete: 'disposed',
    readPhase: 'disposed',
  });

  // Late uncancellable timer #4 from the disposed owner returns, must not affect replacement.
  await page.evaluate(() => window.transitionTrace.settleTimer(4));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  assert.deepEqual(await snapshot(), {
    phase: 'entering',
    present: true,
    generation: 1,
    text: 'entering',
    className: 'transition-present',
  });

  // Replacement's own timer #5 completes cleanly.
  await page.evaluate(() => window.transitionTrace.settleTimer(5));
  await page.waitForFunction(() => window.transitionTrace.snapshot().phase === 'entered');
  assert.deepEqual(await snapshot(), {
    phase: 'entered',
    present: true,
    generation: 1,
    text: 'entered',
    className: 'transition-present',
  });

  const events = await page.evaluate(() => window.transitionTrace.events());
  assert.deepEqual(
    events.map((e) => `${e.name}@${e.generation}`),
    [
      'beforeEnter@1',
      'afterEnter@1',
      'beforeLeave@2',
      'afterLeave@2',
      'beforeEnter@3',
      'beforeLeave@4',
      'beforeEnter@1',
    ]
  );
  assert.deepEqual(pageErrors, []);
});
