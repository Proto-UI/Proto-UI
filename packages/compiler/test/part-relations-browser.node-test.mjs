// Web Components move with their elements. happy-dom connects a moved element before its
// descendants, so this file needs a browser.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createParts, repoRoot, webEmitters } from './fixtures/web-hosts.mjs';

const component = createParts([], {
  'base/moved-relation': `
  import { asAccessible, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
  const FAMILY = createAnatomyFamily('relation-family', {
    roles: { root: {}, panel: {}, watcher: {} },
    cardinality: {
      root: { min: 1, max: 1 },
      panel: { min: 0, max: 1 },
      watcher: { min: 0, max: 1 },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'panel' },
      { kind: 'contains', parent: 'root', child: 'watcher' },
    ],
  });
  const GROUP = createAnatomyFamily('group-family', {
    roles: { root: {}, mark: {} },
    cardinality: { root: { min: 1, max: 1 }, mark: { min: 0, max: 1 } },
    relations: [{ kind: 'contains', parent: 'root', child: 'mark' }],
  });
  ${[
    ['Root', `def.anatomy.claim(FAMILY, { role: 'root' });`],
    ['First', `def.anatomy.claim(GROUP, { role: 'root' });`],
    ['Second', `def.anatomy.claim(GROUP, { role: 'root' });`],
    [
      'Watcher',
      `def.anatomy.claim(FAMILY, { role: 'watcher' });
      asAccessible().relation('describedBy', {
        target: { kind: 'part', family: FAMILY, role: 'panel', key: 'panel' },
      });`,
    ],
    [
      'MarkedPanel',
      `def.anatomy.claim(FAMILY, { role: 'panel' });
      def.anatomy.claim(GROUP, { role: 'mark' });
      asAccessible().part(FAMILY, { key: 'panel' });
      def.lifecycle.onUnmounted(def.action('noop', () => {}));`,
    ],
  ]
    .map(
      ([name, facts]) => `
  export const ${name} = definePrototype({
    rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'moved-${name}',
    setup(def) {
      ${facts}
      return r => r.slot();
    },
  });`
    )
    .join('')}
  export default definePrototype({
    rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'moved-shell',
    setup: () => (r) => r.el('div', {}, [
      r.child(Root, { key: 'root', props: {} }),
      r.child(First, { key: 'first', props: {} }),
      r.child(Second, { key: 'second', props: {} }),
      r.child(Watcher, { key: 'watcher', props: {} }),
      r.child(MarkedPanel, { key: 'panel', props: {} }),
    ]),
  });`,
});

test('a relation survives a move and gives way to a script that keeps changing it', async (t) => {
  const { outputFiles } = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: webEmitters['web-components'](component('base/moved-relation')),
      resolveDir: import.meta.dirname,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'parts',
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  const seen = await page.evaluate(async () => {
    const { Root, Watcher, MarkedPanel, First, Second } = globalThis.parts;
    const create = (Part, ...children) => {
      const name = `x-${Part.name.toLowerCase()}`;
      customElements.define(name, Part);
      const element = document.createElement(name);
      element.append(...children);
      return element;
    };
    const watcher = create(Watcher, 'Watcher');
    const panel = create(MarkedPanel, 'Panel');
    const second = create(Second);
    document.body.append(create(Root, watcher, create(First, panel), second));
    const read = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      const id = watcher.getAttribute('aria-describedby');
      return Boolean(id) && document.getElementById(id) === panel;
    };
    const before = await read();
    second.append(panel);
    const after = await read();
    let resets = 0;
    new MutationObserver(() => {
      if (watcher.getAttribute('aria-describedby') === 'script' || resets === 1000) return;
      resets++;
      watcher.setAttribute('aria-describedby', 'script');
    }).observe(watcher, { attributes: true });
    watcher.setAttribute('aria-describedby', 'script');
    await read();
    return { before, after, gaveWay: resets < 1000 };
  });
  assert.deepEqual(seen, { before: true, after: true, gaveWay: true });
});
