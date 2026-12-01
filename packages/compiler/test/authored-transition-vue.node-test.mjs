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
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { assertTransitionTaskLifetime } from './fixtures/authored-transition-task-host.mjs';
import { authoredTransitionSource } from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));

for (const { runtime, dependency, emit } of [
  { runtime: 'vue2', dependency: 'vue2', emit: emitVue2 },
  { runtime: 'vue3', dependency: 'vue', emit: emitVue3 },
]) {
  test(`${runtime} authored Transition retires superseded and ended native timers`, async (t) => {
    const source = authoredTransitionSource();
    assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
    const generated = emit(source.component, {
      bindings: {
        'fixture.transition-timer': { module: './transition-timer', export: 'waitTransitionTimer' },
      },
    });

    const directory = await mkdtemp(path.join(tmpdir(), `proto-transition-${runtime}-`));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const modules = path.join(directory, 'node_modules');
    await mkdir(path.join(modules, '@proto.ui'), { recursive: true });
    await symlink(compiler, path.join(modules, '@proto.ui/compiler'), 'dir');
    await symlink(
      path.dirname(require.resolve(`${dependency}/package.json`)),
      path.join(modules, 'vue'),
      'dir'
    );
    await writeFile(path.join(directory, 'AuthoringTransition.ts'), generated);
    for (const [source, name] of [
      [`./consumers/${runtime}/transition-client.ts.in`, 'transition-client.ts'],
      ['./consumers/shared/transition-trace.ts.in', 'transition-trace.ts'],
      ['./consumers/react/transition-timer.ts.in', 'transition-timer.ts'],
    ]) {
      await copyFile(new URL(source, import.meta.url), path.join(directory, name));
    }

    const app = path.join(directory, 'transition-client.ts');
    const diagnostics = ts.getPreEmitDiagnostics(
      ts.createProgram([app], {
        target: ts.ScriptTarget.ES2022,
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
      define: { 'process.env.NODE_ENV': '"development"' },
    });
    const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setContent('<main id="app"></main>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await assertTransitionTaskLifetime(page);
    const completion = await page.evaluate(async () => {
      const trace = window.transitionTrace;
      trace.enqueueTimer(false);
      await trace.replace('explicit completion', true);
      const dispatch = trace.complete(1);
      const timer = trace.timers().at(-1);
      return { dispatch, timer, effects: trace.effects() };
    });
    assert.equal(completion.dispatch, 'committed');
    assert.deepEqual(completion.timer.reason, { status: 'cancelled' });
    assert.deepEqual(completion.effects, [
      ['abort', 'entered'],
      ['afterEnter', 'entered'],
    ]);
    assert.equal(
      await page.evaluate((id) => window.transitionTrace.settleTimer(id), completion.timer.id),
      true
    );
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    assert.deepEqual(
      await page.evaluate(() => ({
        phase: window.transitionTrace.snapshot().phase,
        effects: window.transitionTrace.effects(),
      })),
      { phase: 'entered', effects: completion.effects }
    );
    assert.deepEqual(errors, []);
  });
}
