import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { controlledSelection, readonlyBadge } from './fixtures/backend-programs.ts';
import { authoredBadgeSource } from './fixtures/authoring-source.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));
const vuePackage = fileURLToPath(new URL('../../adapters/vue/node_modules/vue', import.meta.url));
const toggleSource = fileURLToPath(
  new URL('../../../internal/compiler/examples/controlled-toggle.proto.ts.txt', import.meta.url)
);
const tabsSource = fileURLToPath(
  new URL(
    '../../../internal/compiler/examples/context-owned-async-tabs.proto.ts.txt',
    import.meta.url
  )
);

async function linkDependency(directory, name, source) {
  const destination = path.join(directory, 'node_modules', name);
  await mkdir(path.dirname(destination), { recursive: true });
  await symlink(source, destination, 'dir');
}

test('ordinary zero-React Vue 3 consumer observes props, clicks, Context, async tasks and disposal', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-vue3-consumer-'));
  t.after(() => rm(directory, { force: true, recursive: true }));

  // Link ONLY @proto.ui/compiler and vue — zero React dependencies.
  await linkDependency(directory, '@proto.ui/compiler', compiler);
  await linkDependency(directory, 'vue', vuePackage);

  const authoredInput = authoredBadgeSource();
  for (const program of [readonlyBadge(), controlledSelection(), authoredInput.component]) {
    await writeFile(path.join(directory, `${program.name}.ts`), emitVue3(program));
  }

  const toggleProgram = createProtoProgram({ rootNames: [toggleSource] });
  const toggleIr = produceComponentIR(toggleProgram, {
    fileName: toggleSource,
    exportName: 'default',
    publicName: 'ControlledToggle',
  });
  assert.equal(toggleIr.status, 'produced');
  await writeFile(path.join(directory, 'ControlledToggle.ts'), emitVue3(toggleIr.component));

  const tabsProgram = createProtoProgram({ rootNames: [tabsSource] });
  const tabsIr = produceComponentIR(tabsProgram, {
    fileName: tabsSource,
    exportName: 'default',
    publicName: 'TabsOwner',
  });
  assert.equal(tabsIr.status, 'produced');
  await writeFile(
    path.join(directory, 'TabsOwner.ts'),
    emitVue3(tabsIr.component, {
      bindings: {
        'authoring.load-tab': { module: './tabs-loader.ts', export: 'loadTab' },
      },
    })
  );

  await copyFile(
    new URL('./consumers/vue3/tabs-loader.ts.in', import.meta.url),
    path.join(directory, 'tabs-loader.ts')
  );
  const app = path.join(directory, 'app.ts');
  await copyFile(new URL('./consumers/vue3/app.ts.in', import.meta.url), app);

  const config = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    allowImportingTsExtensions: true,
    strict: true,
    noEmit: true,
  };
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([app], config));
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
    define: {
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
  });

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.setContent('<main id="app"></main>');
  await page.addStyleTag({
    content:
      '.shenko-status-chip { color: rgb(60, 60, 60) } .shenko-status-online { color: rgb(0, 120, 55) } .shenko-status-dot { display: inline-block; width: 6px; height: 6px; }',
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  // 1. Authored Badge
  const authored = page.locator('#authored > span');
  const projection = () => page.evaluate(() => window.vue3Trace.authoredProjection());
  assert.deepEqual(await projection(), ['', 'offline']);
  for (const [label, tone, color] of [
    ['Offline', 'offline', 'rgb(60, 60, 60)'],
    ['Connected', 'online', 'rgb(0, 120, 55)'],
    ['Custom', 'unknown-tone', 'rgb(60, 60, 60)'],
  ]) {
    await page.evaluate(
      ([nextLabel, nextTone]) => window.vue3Trace.authored(nextLabel, nextTone),
      [label, tone]
    );
    assert.deepEqual(await projection(), [label, tone]);
    assert.equal(await authored.innerText(), label);
    assert.equal(await authored.evaluate((node) => getComputedStyle(node).color), color);
    assert.equal(
      await authored.locator(':scope > i').evaluate((node) => node.getBoundingClientRect().width),
      6
    );
  }

  // 2. DeliveryBadge + appearance
  const badge = page.locator('#badge > :first-child');
  assert.equal(await badge.innerText(), 'Connected ✓');
  await page.evaluate(() => window.vue3Trace.badge(false, 'Reconnecting'));
  assert.equal(await badge.innerText(), 'Offline');
  assert.equal(await badge.evaluate((node) => getComputedStyle(node).color), 'rgb(128, 128, 128)');
  await page.evaluate(() => window.vue3Trace.badge(true, '新🙂'));
  assert.equal(await badge.innerText(), '新🙂 ✓');

  // 3. SelectionControl (controlled + uncontrolled, clicks, disabled, rollback, reentry, hidden)
  const primary = page.locator('#primary').getByRole('button');
  const secondary = page.locator('#secondary').getByRole('button');
  const snapshot = () => page.evaluate(() => window.vue3Trace.snapshot());
  assert.equal(await primary.innerText(), 'Old: A');
  assert.equal(await secondary.innerText(), 'Local: U1');

  await primary.click();
  assert.deepEqual(await snapshot(), {
    primary: ['A', 1],
    secondary: ['U1', 0],
    requests: [['B', 'A', 1]],
    nested: [],
  });
  assert.equal(await primary.innerText(), 'Old: A');

  await page.evaluate(() => window.vue3Trace.publish('C', true));
  assert.equal(await primary.innerText(), 'Old: C');
  assert.equal(await primary.isDisabled(), true);
  assert.equal(await primary.evaluate((node) => getComputedStyle(node).borderTopWidth), '7px');

  await secondary.click();
  assert.equal(await secondary.innerText(), 'Local: U2');
  const before = await snapshot();
  assert.deepEqual(before.secondary, ['U2', 1]);
  assert.deepEqual(await page.evaluate(() => window.vue3Trace.discard()), [
    'failed',
    'selection-refused',
  ]);
  assert.deepEqual(await snapshot(), before);

  await page.evaluate(() => {
    window.vue3Trace.publish('C');
    window.vue3Trace.enableReentry();
  });
  await primary.click();
  const reentered = await snapshot();
  assert.deepEqual(reentered.requests, [
    ['B', 'A', 1],
    ['B', 'C', 2],
    ['B', 'C', 3],
  ]);
  assert.deepEqual(reentered.nested, [['queued', 2]]);
  assert.deepEqual(reentered.primary, ['C', 3]);

  await page.evaluate(() => window.vue3Trace.hideSecondary());
  assert.equal(await secondary.isVisible(), false);
  assert.equal(await page.evaluate(() => window.vue3Trace.savedSecondaryAction()), 'committed');
  assert.deepEqual(await page.evaluate(() => window.vue3Trace.savedSecondaryState()), ['U2', 2]);
  await page.evaluate(() => window.vue3Trace.revealSecondary());
  assert.deepEqual((await snapshot()).secondary, ['U2', 2]);

  // 4. Nominal Context + keyed child + owned async tasks
  const panel = page.locator('#tabs section.authoring-tab-panel');
  assert.deepEqual(await page.evaluate(() => window.vue3Trace.pendingTabs()), ['alpha']);
  assert.equal(await panel.innerText(), 'Loading');
  await page.evaluate(() => window.vue3Trace.resolveNextOk('Alpha Body'));
  assert.equal(await panel.innerText(), 'Alpha Body');

  // 5. Disposal on unmount releases lease and aborts pending tasks
  assert.deepEqual(await page.evaluate(() => window.vue3Trace.dispose()), [
    'disposed',
    'disposed',
    true,
  ]);
  assert.equal(await page.locator('#app').innerHTML(), '');
  assert.deepEqual(pageErrors, []);
});
