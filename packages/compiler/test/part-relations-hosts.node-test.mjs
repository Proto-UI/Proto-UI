// A part names another part of its family, whatever the order in which the host attaches them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAccessiblePartRelations } from '@proto.ui/compiler/support/anatomy';
import { createParts, loadCompiled, mount, openDom, webEmitters } from './fixtures/web-hosts.mjs';

const { window } = openDom();
test.after(() => window.happyDOM.close());

const part = (name, role, facts) => `
  export const ${name} = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
    name: 'relation-${role}',
    setup(def) {
      def.anatomy.claim(FAMILY, { role: '${role}' });
      const accessible = asAccessible();
      ${facts}
      return (r) => r.slot();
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
      trigger: { min: 0, max: 100 },
      panel: { min: 0, max: 100 },
      watcher: { min: 0, max: 1 },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'trigger' },
      { kind: 'contains', parent: 'root', child: 'panel' },
      { kind: 'contains', parent: 'root', child: 'watcher' },
    ],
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
    'KeyedTrigger',
    'trigger',
    `const props = def.props.define({ name: { type: 'string', default: 'panel' } });
      accessible.part(FAMILY, { key: props.name });
      accessible.relation('controls', {
        target: { kind: 'part', family: FAMILY, role: 'panel', key: props.name },
      });`
  )}
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'relation-shell',
    setup() {
      return (r) => [
        r.child(Root, { key: 'root', props: {} }),
        r.child(Trigger, { key: 'trigger', props: {} }),
        r.child(Panel, { key: 'panel', props: {} }),
        r.child(Watcher, { key: 'watcher', props: {} }),
        r.child(KeyedPanel, { key: 'keyed', props: {} }),
        r.child(KeyedTrigger, { key: 'keyed-trigger', props: {} }),
      ];
    },
  });`,
});

const find = (host, text) =>
  [...host.querySelectorAll('*')].findLast((el) => el.textContent === text);

/** A custom element class has one name, so each element needs a class of its own. */
const own = (target, Part) => (target === 'web-components' ? class extends Part {} : Part);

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
        {
          name: 'Twin',
          use: own(target, parts.KeyedPanel),
          props: { name: 'other' },
          children: ['Twin'],
        },
      ],
    });
    const watcher = find(mounted.host, 'Watcher');
    const described = () => watcher.getAttribute('aria-describedby');
    const { id } = find(mounted.host, 'Panel');
    assert.ok(id && described() === id, 'the panel describes the watcher');
    await mounted.setProps({ name: 'other' }, 'Panel');
    assert.equal(described(), null, 'no part has the key');
    await mounted.setProps({ name: 'panel' }, 'Twin');
    assert.equal(described(), find(mounted.host, 'Twin').id);
    await mounted.setProps({ name: 'panel' }, 'Panel');
    assert.equal(described(), null, 'two parts have the key');
    await mounted.setProps({ name: 'other' }, 'Twin');
    assert.equal(described(), id, 'one part has the key again');
    await mounted.setProps({ name: 'other' }, 'Panel');
    // The relation replaces the value of the page's author while it holds.
    watcher.setAttribute('aria-describedby', 'author');
    await mounted.setProps({ name: 'panel' }, 'Panel');
    assert.equal(described(), find(mounted.host, 'Panel').id);
    await mounted.setProps({ name: 'other' }, 'Panel');
    assert.equal(described(), 'author', 'the value of the author is back');
    await mounted.setProps({ name: 'panel' }, 'Panel');
    await mounted.run(() => (find(mounted.host, 'Panel').id = 'my id'));
    assert.equal(described(), 'author', 'an id with white space names no element');
    await mounted.run(() => (find(mounted.host, 'Panel').id = 'mine'));
    assert.equal(described(), 'mine', 'the relation follows an id that the author changes');
    await mounted.run(() => watcher.setAttribute('aria-describedby', 'later'));
    assert.equal(described(), 'mine', 'the relation still holds after the author writes');
    await mounted.setProps({ name: 'other' }, 'Panel');
    assert.equal(described(), 'later', 'the last value of the author is back');
    await mounted.setProps({ name: 'panel' }, 'Panel');
    await mounted.dispose();
    assert.equal(described(), 'later', 'the value of the author is back after unmount');
  });

  test(`${target}: the work to mount grows with the number of parts, not its square`, async () => {
    const count = async (pairs) => {
      const children = [];
      const parts = loadCompiled(target, component('base/live-relations'));
      for (let i = 0; i < pairs; i++)
        for (const [name, Part] of [
          ['Trigger', parts.KeyedTrigger],
          ['Panel', parts.KeyedPanel],
        ]) {
          const use = own(target, Part);
          children.push({ name: `${name}${i}`, use, props: { name: `key${i}` }, children: [name] });
        }
      let calls = 0;
      const { prototype } = window.Element;
      const methods = ['getAttribute', 'setAttribute', 'removeAttribute'];
      const originals = methods.map((name) => prototype[name]);
      for (const [at, name] of methods.entries())
        prototype[name] = function (...args) {
          calls += /^(id|aria-controls)$/.test(args[0]) ? 1 : 0;
          return originals[at].apply(this, args);
        };
      const mounted = await mount(target, { name: 'Root', use: parts.Root, children });
      for (const [at, name] of methods.entries()) prototype[name] = originals[at];
      assert.equal(mounted.host.querySelectorAll('[aria-controls]').length, pairs);
      await mounted.dispose();
      return calls / pairs;
    };
    const [few, many] = [await count(10), await count(40)];
    assert.ok(many <= few * 1.2, `${few} attribute calls per pair for 10 pairs, ${many} for 40`);
  });
}

test('the end of an earlier view keeps the relations of the current one', () => {
  const relations = createAccessiblePartRelations();
  const element = window.document.createElement('div');
  const [first, second] = [new AbortController(), new AbortController()];
  relations.sync(undefined, [
    { kind: 'id', attribute: 'aria-controls', targetId: 'panel', mode: 'append' },
  ]);
  relations.attach(undefined, element, first.signal);
  relations.attach(undefined, element, second.signal);
  first.abort();
  assert.equal(element.getAttribute('aria-controls'), 'panel');
  second.abort();
  assert.equal(element.getAttribute('aria-controls'), null);
});
