// A part names another part of its family, whatever the order in which the host attaches them.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import {
  createParts,
  loadCompiled,
  mount,
  openDom,
  repoRoot,
  webEmitters,
} from './fixtures/web-hosts.mjs';

const { window } = openDom();
test.after(() => window.happyDOM.close());

const part = (name, role, facts) => `
  export const ${name} = definePrototype({
    name: 'relation-${role}',
    setup(def) {
      def.anatomy.claim(FAMILY, { role: '${role}' });
      const accessible = asAccessible();
      ${facts}
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });`;
const relation = (key, role, mode = 'append') => `accessible.relation('${key}', {
        target: { kind: 'part', family: FAMILY, role: '${role}', key: '${role}' },
        mode: '${mode}',
      });`;
const component = createParts([], {
  'base/live-relations': `
  import { asAccessible, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
  const FAMILY = createAnatomyFamily('relation-family', {
    roles: { root: {}, trigger: {}, panel: {}, watcher: {} },
    cardinality: {
      root: { min: 1, max: 1 },
      trigger: { min: 0, max: 1 },
      panel: { min: 0, max: 1 },
      watcher: { min: 0, max: 1 },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'trigger' },
      { kind: 'contains', parent: 'root', child: 'panel' },
      { kind: 'contains', parent: 'root', child: 'watcher' },
    ],
  });
  const GROUP = createAnatomyFamily('group-family', {
    roles: { root: {}, mark: {} },
    cardinality: { root: { min: 1, max: 1 }, mark: { min: 0, max: 1 } },
    relations: [{ kind: 'contains', parent: 'root', child: 'mark' }],
  });
  ${part('Root', 'root', `accessible.role('group');`)}
  ${part('Trigger', 'trigger', `accessible.part(FAMILY, { key: 'trigger' }); ${relation('controls', 'panel')}`)}
  ${part('Panel', 'panel', `accessible.part(FAMILY, { key: 'panel' }); ${relation('labelledBy', 'trigger')}`)}
  ${part('Watcher', 'watcher', relation('describedBy', 'panel', 'replace'))}
  ${part(
    'KeyedPanel',
    'panel',
    `const props = def.props.define({ name: { type: 'string', default: 'panel' } });
      accessible.part(FAMILY, { key: props.name });`
  )}
  ${part(
    'MarkedPanel',
    'panel',
    `accessible.part(FAMILY, { key: 'panel' });
      def.anatomy.claim(GROUP, { role: 'mark' });
      def.lifecycle.onUnmounted(def.action('noop', () => {}));`
  )}
  ${['First', 'Second']
    .map(
      (name) => `
  export const ${name} = definePrototype({
    name: 'relation-${name}',
    setup(def) {
      def.anatomy.claim(GROUP, { role: 'root' });
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });`
    )
    .join('')}
  export default definePrototype({
    name: 'relation-shell',
    setup() {
      return (r) => r.el('div', {}, [
        r.child(Root, { key: 'root', props: {} }),
        r.child(Trigger, { key: 'trigger', props: {} }),
        r.child(Panel, { key: 'panel', props: {} }),
        r.child(Watcher, { key: 'watcher', props: {} }),
        r.child(KeyedPanel, { key: 'keyed', props: {} }),
        r.child(MarkedPanel, { key: 'marked', props: {} }),
        r.child(First, { key: 'first', props: {} }),
        r.child(Second, { key: 'second', props: {} }),
      ]);
    },
  });`,
});

const find = (host, text) =>
  [...host.querySelectorAll('div')].findLast((el) => el.textContent === text);

for (const target of Object.keys(webEmitters)) {
  test(`${target}: parts of a family name each other`, async () => {
    for (const names of [
      ['Trigger', 'Panel'],
      ['Panel', 'Trigger'],
    ]) {
      const parts = loadCompiled(target, component('base/live-relations'));
      const children = names.map((name) => ({ name, use: parts[name], children: [name] }));
      const mounted = await mount(target, { name: 'Root', use: parts.Root, children });
      const [from, to] = [find(mounted.host, 'Trigger'), find(mounted.host, 'Panel')];
      assert.ok(from.id && to.id && from.id !== to.id, 'both parts have an id');
      assert.equal(from.getAttribute('aria-controls'), to.id);
      assert.equal(to.getAttribute('aria-labelledby'), from.id);
      await mounted.dispose();
    }
  });

  test(`${target}: a part without a key of its own follows the key of another`, async () => {
    const parts = loadCompiled(target, component('base/live-relations'));
    const mounted = await mount(target, {
      name: 'Root',
      use: parts.Root,
      children: [
        { name: 'Watcher', use: parts.Watcher, children: ['Watcher'] },
        { name: 'Panel', use: parts.KeyedPanel, children: ['Panel'] },
      ],
    });
    const watcher = find(mounted.host, 'Watcher');
    const described = () => watcher.getAttribute('aria-describedby');
    const { id } = find(mounted.host, 'Panel');
    assert.ok(id && described() === id, 'the panel describes the watcher');
    await mounted.setProps({ name: 'other' }, 'Panel');
    assert.equal(described(), null, 'no part has the key');
    // The relation replaces the value of the page's author while it holds.
    watcher.setAttribute('aria-describedby', 'author');
    await mounted.setProps({ name: 'panel' }, 'Panel');
    assert.equal(described(), find(mounted.host, 'Panel').id);
    await mounted.setProps({ name: 'other' }, 'Panel');
    assert.equal(described(), 'author', 'the value of the author is back');
    await mounted.setProps({ name: 'panel' }, 'Panel');
    await mounted.dispose();
    assert.equal(described(), 'author', 'the value of the author is back after unmount');
  });
}

test('web-components: a move in one family keeps the relation in another', async (t) => {
  const { outputFiles } = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: webEmitters['web-components'](component('base/live-relations')),
      resolveDir: import.meta.dirname,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'parts',
  });
  // happy-dom connects a moved element before its descendants, so this case needs a browser.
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
      const id = watcher.querySelector('[aria-describedby]')?.getAttribute('aria-describedby');
      return Boolean(id) && document.getElementById(id) === panel.firstElementChild;
    };
    const before = await read();
    second.firstElementChild.append(panel);
    return [before, await read()];
  });
  assert.deepEqual(seen, [true, true], 'the panel describes the watcher before and after the move');
});
