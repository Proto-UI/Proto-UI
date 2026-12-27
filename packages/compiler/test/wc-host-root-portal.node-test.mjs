import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { partFile, repoRoot } from './fixtures/web-hosts.mjs';

const contentFile = path.join(
  repoRoot,
  'packages/prototypes/base/src/popover/__portal_probe.proto.ts'
);
const source = `import { definePrototype } from '@proto.ui/core/authoring';
import { asPopoverContent } from './content.proto';
import { POPOVER_FAMILY } from './authoring';
export default definePrototype({ name: 'portal-probe',
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: {
    react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box' } } },
  setup(def) {
    asPopoverContent();
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const life = def.expose.event<string>('life');
    def.lifecycle.onCreated(def.action('created', run => run.emit(life, 'created')));
    def.lifecycle.onUnmounted(def.action('disposed', run => run.emit(life, 'disposed')));
    def.expose.state('count', count);
    def.expose.action('increment', def.action('increment', run => run.set(count, run.get(count) + 1)));
    def.expose.action('closeFromPart', def.action('closeFromPart', run => {
      const roots = run.anatomy.order.partsOf(POPOVER_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('request', false, 'probe', 'programmatic');
    }));
    return view => view.slot();
  }
});`;

async function application(t) {
  const files = [
    partFile('base/popover/root'),
    partFile('base/popover/trigger'),
    contentFile,
    partFile('base/popover/title'),
  ];
  const names = ['Root', 'Trigger', 'Content', 'Title'];
  const program = createProtoProgram({
    rootNames: files,
    project: path.join(repoRoot, 'tsconfig.json'),
    sourceOverrides: { [contentFile]: source },
  });
  const inputs = files.map((fileName, i) => {
    const result = produceComponentIR(program, { fileName, publicName: names[i] });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.equal(result.component.rootSurface.resolution.kind, 'host');
    return result;
  });
  const sharing = await planMultiPartSharing(inputs, 'web-components', { pureFunctions: false });
  const dir = await mkdtemp(path.join(import.meta.dirname, '.portal-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const { fileName, text } of sharing.modules) await writeFile(path.join(dir, fileName), text);
  for (let i = 0; i < inputs.length; i++)
    await writeFile(
      path.join(dir, `${names[i]}.ts`),
      emitWebComponents(inputs[i].component, sharing.parts[i])
    );
  const bundle = await build({
    metafile: true,
    stdin: {
      contents: `${names.map((n) => `import {${n}} from './${n}.ts';`).join('\n')}
    window.install = (prefix) => { ${names.map((n) => `customElements.define(prefix + '-${n.toLowerCase()}', ${n});`).join('\n')} };`,
      resolveDir: dir,
    },
    bundle: true,
    write: false,
  });
  assert.ok(
    !Object.keys(bundle.metafile.inputs).some((file) =>
      /packages\/runtime\/(?:src|dist)\//.test(file)
    ),
    'native projection must not load a Proto RuntimeSession'
  );
  const broken = await build({
    stdin: {
      contents: `${names.map((n) => `import {${n}} from './${n}.ts';`).join('\n')}
    window.install = (prefix) => { ${names.map((n) => `customElements.define(prefix + '-${n.toLowerCase()}', ${n});`).join('\n')} };`,
      resolveDir: dir,
    },
    bundle: true,
    write: false,
    plugins: [
      {
        name: 'old-unowned-portal-control',
        setup(builder) {
          builder.onResolve({ filter: /^@proto.ui\/compiler\/support\/overlay$/ }, () => ({
            path: 'old',
            namespace: 'control',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'control' }, () => ({
            contents: `export { OverlaySurface } from '@proto.ui/module-overlay/web';
          export const isWebPortalRelocating = () => false;
          export const bridgePortal = () => {};`,
            loader: 'ts',
            resolveDir: dir,
          }));
        },
      },
    ],
  });
  return { native: bundle.outputFiles[0].text, broken: broken.outputFiles[0].text };
}

async function trace(page, prefix) {
  return page.evaluate(async (prefix) => {
    const tick = () => new Promise((r) => setTimeout(r, 25));
    window.install(prefix);
    const root = document.createElement(prefix + '-root');
    root.setProps({ a11yLabel: 'Alpha' });
    const trigger = document.createElement(prefix + '-trigger');
    trigger.textContent = 'Open';
    const content = document.createElement(prefix + '-content');
    content.textContent = 'Body';
    content.setProps({ enterDuration: 0, leaveDuration: 0 });
    const life = [];
    content.addEventListener('life', (e) => life.push(e.detail));
    root.append(trigger, content);
    document.body.append(root);
    await tick();
    trigger.click();
    await tick();
    const opened = {
      root: root.open,
      content: content.open,
      label: content.getAttribute('aria-label'),
      text: content.textContent,
      portaled: content.parentNode === document.body,
      life: [...life],
    };
    if (!content.open) {
      root.remove();
      content.remove();
      return { opened };
    }
    content.increment();
    root.setProps({ a11yLabel: 'Beta' });
    await tick();
    const updated = [content.count, content.getAttribute('aria-label'), content.open];
    content.closeFromPart();
    await tick();
    const closed = [
      root.open,
      content.open,
      content.parentNode === root,
      content.count,
      life.slice(),
    ];
    trigger.click();
    await tick();
    const reopened = [
      content.open,
      content.parentNode === document.body,
      content.count,
      life.slice(),
    ];
    const container = document.body.appendChild(document.createElement('section'));
    container.append(root);
    await tick();
    const moved = [content.open, content.count, life.slice()];
    container.remove();
    await tick();
    await tick();
    const retired = [content.isConnected, life.slice()];
    document.body.append(root);
    await tick();
    const remounted = [content.count, life.slice()];
    root.remove();
    await tick();
    return { opened, updated, closed, reopened, moved, retired, remounted };
  }, prefix);
}

test('host-root WC portals retain Context, anatomy, state and lifetime at their logical origin', async (t) => {
  const scripts = await application(t);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addScriptTag({ content: scripts.native });
  const got = await trace(page, 'native');
  assert.deepEqual(errors, []);
  assert.deepEqual(got, {
    opened: {
      root: true,
      content: true,
      label: 'Alpha',
      text: 'Body',
      portaled: true,
      life: ['created'],
    },
    updated: [1, 'Beta', true],
    closed: [false, false, true, 1, ['created']],
    reopened: [true, true, 1, ['created']],
    moved: [true, 1, ['created']],
    retired: [false, ['created', 'disposed']],
    remounted: [0, ['created', 'disposed', 'created']],
  });
  const bad = await browser.newPage();
  await bad.addScriptTag({ content: scripts.broken });
  const old = await trace(bad, 'broken');
  assert.equal(old.opened.root, true);
  assert.equal(
    old.opened.content,
    false,
    'unowned native append must lose Context in this control'
  );
  assert.notDeepEqual(old.opened, got.opened);
});

test('a caller move of an open host Root changes Context and anatomy without the old origin reclaiming it', async (t) => {
  const { native } = await application(t);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addScriptTag({ content: native });
  const got = await page.evaluate(async () => {
    const tick = () => new Promise((r) => setTimeout(r, 25));
    window.install('caller');
    const first = document.createElement('caller-root'),
      second = document.createElement('caller-root');
    first.setProps({ defaultOpen: true, a11yLabel: 'First' });
    second.setProps({ defaultOpen: true, a11yLabel: 'Second' });
    const content = document.createElement('caller-content');
    content.setProps({ enterDuration: 0, leaveDuration: 0 });
    const life = [];
    content.addEventListener('life', (e) => life.push(e.detail));
    first.append(content);
    document.body.append(first, second);
    await tick();
    content.increment();
    await tick();
    second.append(content);
    await tick();
    const moved = [content.getAttribute('aria-label'), content.open, content.count, life.slice()];
    first.remove();
    await tick();
    const oldGone = [content.isConnected, content.getAttribute('aria-label')];
    content.closeFromPart();
    await tick();
    const closed = [second.open, content.open, content.parentNode === second, content.count];
    second.remove();
    await tick();
    return { moved, oldGone, closed, life };
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(got, {
    moved: ['Second', true, 1, ['created']],
    oldGone: [true, 'Second'],
    closed: [false, false, true, 1],
    life: ['created', 'disposed'],
  });
});

test('parts added under a portaled host Root resolve Context and withdraw accessible relationships', async (t) => {
  const { native } = await application(t);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addScriptTag({ content: native });
  const got = await page.evaluate(async () => {
    const tick = () => new Promise((r) => setTimeout(r, 25));
    window.install('late');
    const root = document.createElement('late-root');
    root.setProps({ defaultOpen: true, a11yLabel: 'Fallback' });
    const content = document.createElement('late-content');
    content.setProps({ enterDuration: 0, leaveDuration: 0 });
    root.append(content);
    document.body.append(root);
    await tick();
    const before = [content.open, content.getAttribute('aria-label')];
    const title = document.createElement('late-title');
    title.textContent = 'Dynamic title';
    content.append(title);
    await tick();
    const named = [
      content.open,
      content.getAttribute('aria-labelledby') === title.id,
      Boolean(title.id),
      title.textContent,
    ];
    root.setProps({ a11yLabel: 'Updated' });
    title.remove();
    await tick();
    const removed = [
      content.open,
      content.getAttribute('aria-label'),
      content.getAttribute('aria-labelledby'),
    ];
    root.remove();
    await tick();
    return { before, named, removed };
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(got, {
    before: [true, 'Fallback'],
    named: [true, true, true, 'Dynamic title'],
    removed: [true, 'Updated', null],
  });
});
