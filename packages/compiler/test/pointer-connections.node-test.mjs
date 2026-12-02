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
import { DisposedInstanceError, observeNativeActions } from '@proto.ui/compiler/support/actions';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { validateComponent } from '@proto.ui/compiler/targets/validate';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const fixture = new URL('./fixtures/authoring-pointer/pressable.proto.ts.txt', import.meta.url);
const located = (name, from = name) => [
  name,
  path.dirname(require.resolve(`${from}/package.json`)),
];

// Each host links its own framework as `vue` or `react` and bundles its own consumer.
const hosts = {
  react: {
    emit: emitReact,
    consumer: 'react/pointer.tsx.in',
    modules: [
      located('react'),
      located('react-dom'),
      located('@types/react'),
      located('@types/react-dom'),
    ],
    define: {},
  },
  vue3: {
    emit: emitVue3,
    consumer: 'vue3/pointer.ts.in',
    modules: [located('vue')],
    define: {
      __VUE_OPTIONS_API__: 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
  },
  vue2: {
    emit: emitVue2,
    consumer: 'vue2/pointer.ts.in',
    modules: [located('vue', 'vue2')],
    define: {},
  },
  'web-components': {
    emit: emitWebComponents,
    consumer: 'web-components/pointer.ts.in',
    modules: [],
    define: {},
  },
};

// One trace of trusted mouse input, replayed on every host. Each step names the
// connections it should start, then the projections and label that follow.
const outside = { x: 640, y: 600 };
const resting = {
  hovered: false,
  pressed: false,
  moves: 0,
  leaves: 0,
  commits: 0,
  text: 'resting',
};
const trace = [
  ['rest outside: nothing', ({ mouse }) => mouse.move(outside.x, outside.y), resting],
  [
    'onto the centre: pointer.enter, pointer.move',
    ({ mouse }, centre) => mouse.move(centre.x, centre.y),
    { ...resting, hovered: true, moves: 1, text: 'hovered' },
  ],
  [
    'down: pointer.down',
    ({ mouse }) => mouse.down(),
    { ...resting, hovered: true, pressed: true, moves: 1, text: 'pressed' },
  ],
  [
    'up: pointer.up, press.commit',
    ({ mouse }) => mouse.up(),
    { ...resting, hovered: true, moves: 1, commits: 1, text: 'hovered' },
  ],
  [
    'far outside: pointer.leave runs leave, then countLeave',
    ({ mouse }) => mouse.move(outside.x, outside.y),
    { ...resting, moves: 1, leaves: 1, commits: 1 },
  ],
];

test('compiled pointer connections follow one trusted mouse trace alike on React, Vue 3, Vue 2 and Web Components', async (t) => {
  const result = authoredSource(fixture, 'Pressable');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  // Every registration is its own connection, both pointer.leave ones included.
  assert.deepEqual(
    result.component.connections.map(({ event }) => event),
    [
      'pointer.enter',
      'pointer.leave',
      'pointer.leave',
      'pointer.down',
      'pointer.up',
      'pointer.move',
      'pointer.cancel',
    ]
  );
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-pointer-connections-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  const observed = {};
  const errors = {};
  for (const [host, { emit, consumer, modules, define }] of Object.entries(hosts)) {
    const root = path.join(directory, host);
    for (const [name, source] of [['@proto.ui/compiler', compiler], ...modules]) {
      const destination = path.join(root, 'node_modules', name);
      await mkdir(path.dirname(destination), { recursive: true });
      await symlink(source, destination, 'dir');
    }
    await writeFile(path.join(root, 'Pressable.ts'), emit(result.component));
    const app = path.join(root, path.basename(consumer, '.in'));
    await copyFile(new URL(`./consumers/${consumer}`, import.meta.url), app);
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
        getCurrentDirectory: () => root,
        getNewLine: () => '\n',
      })
    );
    const bundle = await build({
      entryPoints: [app],
      bundle: true,
      write: false,
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"development"', ...define },
    });

    const page = await browser.newPage();
    errors[host] = [];
    page.on('pageerror', (error) => errors[host].push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'warning' || message.type() === 'error')
        errors[host].push(message.text());
    });
    await page.setContent('<main id="app"></main>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const button = page.locator('#app button');
    await button.waitFor();
    const box = await button.boundingBox();
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    observed[host] = [];
    for (const [step, input] of trace) {
      await input(page, centre);
      // Every host has rendered by the second frame after the input: React renders
      // a continuous event (move, enter, leave) in a scheduler task, Vue and the
      // element patch in a microtask.
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );
      observed[host].push([step, await page.evaluate(() => window.pointerTrace.snapshot())]);
    }
    await page.close();
  }

  // The trace is stated once, so hosts that agree on a wrong answer still fail.
  const expected = trace.map(([step, , snapshot]) => [step, snapshot]);
  assert.deepEqual(
    observed,
    Object.fromEntries(Object.keys(hosts).map((host) => [host, expected]))
  );
  assert.deepEqual(errors, Object.fromEntries(Object.keys(hosts).map((host) => [host, []])));
});

test('a target refuses the connections it cannot deliver as the Adapter does', () => {
  // A composed child's press would also reach a native pointerdown listener on the parent's root.
  const panel = authoredSource(
    new URL('./fixtures/authoring-pointer/panel.proto.ts.txt', import.meta.url),
    'Panel'
  );
  assert.equal(panel.status, 'produced', JSON.stringify(panel.diagnostics));
  for (const emit of [emitReact, emitVue3, emitVue2]) {
    assert.throws(
      () => emit(panel.component),
      (error) =>
        error.code === 'host-lowering' &&
        /pointer\.down on a root that composes a child component/.test(error.message)
    );
  }
  assert.throws(
    () => emitWebComponents(panel.component),
    (error) => /composes a child component/.test(error.message)
  );
  // Absence is the only spelling of no connections, so a receiver that reads none never sees the member.
  const pressable = authoredSource(fixture, 'Pressable').component;
  assert.throws(
    () => validateComponent({ ...pressable, connections: [] }),
    (error) => error.code === 'ir-shape' && /Omit connections/.test(error.message)
  );
  // Mid-event retirement stops later registrations quietly; an already-released view still throws.
  assert.doesNotThrow(() => observeNativeActions({ status: 'committed' }, { status: 'disposed' }));
  assert.throws(
    () => observeNativeActions({ status: 'disposed' }, { status: 'committed' }),
    (error) => error instanceof DisposedInstanceError
  );
});

// Vue lets go of a view while its button stays under the pointer: KeepAlive
// deactivates it, or a leave transition outlives its released instance. Like a
// click, pointer input on that button then changes nothing and reports nothing.
const kept = {
  hovered: false,
  pressed: false,
  moves: 0,
  leaves: 0,
  commits: 0,
  leftThrows: 0,
  text: 'resting',
  connected: true,
};
const released = { text: 'resting', connected: true };
const afterLeave = { kept: { ...kept, moves: 1, leaves: 1, leftThrows: 1 }, released };
async function pointAt(page, view) {
  const box = await page.locator(`#${view} button`).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}
const pressAcross = (view) => async (page) => {
  await pointAt(page, view);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(outside.x, outside.y);
};
// A step marked 'reported' expects the listener's failure on the host's error path,
// which each Vue words its own way. Every other step reports nothing.
const lifetime = [
  ['rest outside: nothing', ({ mouse }) => mouse.move(outside.x, outside.y), { kept, released }],
  [
    'onto the kept view: pointer.enter, pointer.move',
    (page) => pointAt(page, 'kept'),
    { kept: { ...kept, hovered: true, moves: 1, text: 'hovered' }, released },
  ],
  [
    'off it: pointer.leave runs leave, whose left listener throws, then still countLeave',
    ({ mouse }) => mouse.move(outside.x, outside.y),
    afterLeave,
    'reported',
  ],
  [
    'KeepAlive deactivates the kept view; its leave holds the button',
    (page) => page.evaluate(() => window.pointerLifetime.hideKept()),
    afterLeave,
  ],
  ['press across the deactivated button: nothing', pressAcross('kept'), afterLeave],
  [
    'the other view is released; its leave holds the button',
    (page) => page.evaluate(() => window.pointerLifetime.release()),
    afterLeave,
  ],
  ['press across the released button: nothing', pressAcross('released'), afterLeave],
];

test('Vue 3 and Vue 2 run every pointer registration, and none on a deactivated or released view', async (t) => {
  const result = authoredSource(fixture, 'Pressable');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-pointer-lifetime-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  const observed = {};
  for (const host of ['vue3', 'vue2']) {
    const { emit, modules, define } = hosts[host];
    const root = path.join(directory, host);
    for (const [name, source] of [['@proto.ui/compiler', compiler], ...modules]) {
      const destination = path.join(root, 'node_modules', name);
      await mkdir(path.dirname(destination), { recursive: true });
      await symlink(source, destination, 'dir');
    }
    await writeFile(path.join(root, 'Pressable.ts'), emit(result.component));
    const app = path.join(root, 'pointer-lifetime.ts');
    await copyFile(new URL(`./consumers/${host}/pointer-lifetime.ts.in`, import.meta.url), app);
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
        getCurrentDirectory: () => root,
        getNewLine: () => '\n',
      })
    );
    const bundle = await build({
      entryPoints: [app],
      bundle: true,
      write: false,
      define: { 'process.env.NODE_ENV': '"development"', ...define },
    });

    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'warning' || message.type() === 'error') errors.push(message.text());
    });
    await page.setContent('<main id="app"></main>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.locator('#released button').waitFor();
    observed[host] = [];
    for (const [step, input, , reported] of lifetime) {
      const before = errors.length;
      await input(page);
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );
      const during = errors.slice(before);
      const snapshot = await page.evaluate(() => window.pointerLifetime.snapshot());
      observed[host].push([step, snapshot, reported && during.length ? reported : during]);
    }
    await page.close();
  }

  const expected = lifetime.map(([step, , snapshot, reported]) => [step, snapshot, reported ?? []]);
  assert.deepEqual(observed, { vue3: expected, vue2: expected });
});
