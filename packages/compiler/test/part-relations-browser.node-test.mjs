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
    name: 'moved-${name}',
    setup(def) {
      ${facts}
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });`
    )
    .join('')}
  export default definePrototype({
    name: 'moved-shell',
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

test('a generated ID cannot publish a stale keyed relation after synchronous duplicate or rekey', async (t) => {
  const { outputFiles } = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents:
        "export { PartDomain, createAccessiblePartRelations } from '@proto.ui/compiler/support/anatomy';",
      resolveDir: import.meta.dirname,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'relations',
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addScriptTag({ content: outputFiles[0].text });
  const actual = await page.evaluate(async () => {
    const { PartDomain, createAccessiblePartRelations } = window.relations;
    const run = async (mode) => {
      const domain = new PartDomain();
      const root = document.body.appendChild(document.createElement('main'));
      const life = new AbortController();
      const headerLife = new AbortController();
      const duplicateLife = new AbortController();
      const own = { family: 'table', role: 'headerCell' };
      const makeOwner = (element, key, controllerLife) => {
        const controller = createAccessiblePartRelations();
        controller.sync(key, []);
        controller.join('table', domain);
        controller.attach(own, element, controllerLife.signal);
        return controller;
      };
      let originalController, duplicateController, duplicate, source;
      let handled = false;
      const tag = 'test-header-reentry-' + mode;
      class ReentrantHeader extends HTMLElement {
        static observedAttributes = ['id'];
        attributeChangedCallback(_name, _old, value) {
          if (!value?.startsWith('pui-a11y-part-') || handled) return;
          handled = true;
          if (mode === 'duplicate') {
            duplicate = root.appendChild(document.createElement('div'));
            duplicateController = makeOwner(duplicate, 'header', duplicateLife);
          } else if (mode === 'rekey') {
            originalController.sync('other', []);
          } else if (mode === 'connect-duplicate') {
            root.append(duplicate);
          } else {
            this.remove();
          }
        }
      }
      customElements.define(tag, ReentrantHeader);
      const header = root.appendChild(document.createElement(tag));
      originalController = makeOwner(header, 'header', headerLife);
      if (mode === 'connect-duplicate') {
        duplicate = document.createElement('div');
        duplicateController = makeOwner(duplicate, 'header', duplicateLife);
      }
      source = root.appendChild(document.createElement('div'));
      const follower = createAccessiblePartRelations();
      follower.sync(undefined, [
        {
          kind: 'part',
          family: 'table',
          role: 'headerCell',
          attribute: 'aria-labelledby',
          targetKey: 'header',
          mode: 'replace',
        },
      ]);
      follower.join('table', domain);
      follower.attach(undefined, source, life.signal);
      // Capture before MutationObserver or the next view commit can repair it.
      const immediate = source.getAttribute('aria-labelledby');
      await Promise.resolve();
      const afterMicrotask = source.getAttribute('aria-labelledby');
      if (duplicateController) duplicateController.sync('other', []);
      else {
        if (!header.isConnected) root.append(header);
        originalController.sync('other', []);
        originalController.sync('header', []);
      }
      const restored = source.getAttribute('aria-labelledby');
      const restoredMatches = restored !== null && document.getElementById(restored) === header;
      life.abort();
      headerLife.abort();
      duplicateLife.abort();
      const afterRetire = source.getAttribute('aria-labelledby');
      root.remove();
      return { mode, handled, immediate, afterMicrotask, restoredMatches, afterRetire };
    };
    return [
      await run('duplicate'),
      await run('rekey'),
      await run('connect-duplicate'),
      await run('disconnect'),
    ];
  });
  assert.deepEqual(errors, []);
  for (const result of actual) {
    assert.deepEqual(
      result,
      {
        mode: result.mode,
        handled: true,
        immediate: null,
        afterMicrotask: null,
        restoredMatches: true,
        afterRetire: null,
      },
      result.mode
    );
  }
});
