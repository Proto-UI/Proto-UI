// A part names another part of its family, whatever the order in which the host attaches them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createParts, loadCompiled, mount, openDom, webEmitters } from './fixtures/web-hosts.mjs';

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
const relation = (key, role) => `accessible.relation('${key}', {
        target: { kind: 'part', family: FAMILY, role: '${role}', key: '${role}' },
      });`;
const component = createParts([], {
  'base/live-relations': `
  import { asAccessible, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
  const FAMILY = createAnatomyFamily('relation-family', {
    roles: { root: {}, trigger: {}, panel: {} },
    cardinality: {
      root: { min: 1, max: 1 },
      trigger: { min: 0, max: 1 },
      panel: { min: 0, max: 1 },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'trigger' },
      { kind: 'contains', parent: 'root', child: 'panel' },
    ],
  });
  ${part('Root', 'root', `accessible.role('group');`)}
  ${part('Trigger', 'trigger', `accessible.part(FAMILY, { key: 'trigger' }); ${relation('controls', 'panel')}`)}
  ${part('Panel', 'panel', `accessible.part(FAMILY, { key: 'panel' }); ${relation('labelledBy', 'trigger')}`)}
  export default definePrototype({
    name: 'relation-shell',
    setup() {
      return (r) => r.el('div', {}, [
        r.child(Root, { key: 'root', props: {} }),
        r.child(Trigger, { key: 'trigger', props: {} }),
        r.child(Panel, { key: 'panel', props: {} }),
      ]);
    },
  });`,
});

for (const target of Object.keys(webEmitters))
  test(`${target}: parts of a family name each other`, async () => {
    for (const names of [
      ['Trigger', 'Panel'],
      ['Panel', 'Trigger'],
    ]) {
      const parts = loadCompiled(target, component('base/live-relations'));
      const children = names.map((name) => ({ name, use: parts[name], children: [name] }));
      const mounted = await mount(target, { name: 'Root', use: parts.Root, children });
      const find = (text) =>
        [...mounted.host.querySelectorAll('div')].findLast((el) => el.textContent === text);
      const [from, to] = [find('Trigger'), find('Panel')];
      assert.ok(from.id && to.id && from.id !== to.id, 'both parts have an id');
      assert.equal(from.getAttribute('aria-controls'), to.id);
      assert.equal(to.getAttribute('aria-labelledby'), from.id);
      await mounted.dispose();
    }
  });
