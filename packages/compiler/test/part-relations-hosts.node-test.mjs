// A part names another part of its family, whatever the order in which the host attaches them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAccessiblePartRelations } from '@proto.ui/compiler/support/anatomy';
import {
  createParts,
  loadCompiled,
  loadSources,
  mount,
  openDom,
  webEmitters,
} from './fixtures/web-hosts.mjs';
import { partGroupSource } from './fixtures/part-group-relations.mjs';
import * as React from 'react';
import { NATIVE_TARGETS } from '../src/ir.ts';
import { assertTrackedNativeGap } from './fixtures/native-gap.mjs';
import { validateComponent } from '../src/targets/validate.ts';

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
  export default definePrototype({
    name: 'relation-shell',
    setup() {
      return (r) => r.el('div', {}, [
        r.child(Root, { key: 'root', props: {} }),
        r.child(Trigger, { key: 'trigger', props: {} }),
        r.child(Panel, { key: 'panel', props: {} }),
        r.child(Watcher, { key: 'watcher', props: {} }),
        r.child(KeyedPanel, { key: 'keyed', props: {} }),
        r.child(KeyedTrigger, { key: 'keyed-trigger', props: {} }),
      ]);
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

const groupComponent = createParts([], { 'base/part-group': partGroupSource });

async function checkGroup(target, parts) {
  const host = await mount(target, {
    name: 'Root',
    use: parts.Root,
    children: [
      {
        name: 'Cell',
        use: parts.Cell,
        props: { headers: ['second', 'first'] },
        children: ['GroupCell'],
      },
      { name: 'First', use: parts.Header, props: { name: 'first' }, children: ['FirstHeader'] },
      {
        name: 'Second',
        use: own(target, parts.Header),
        props: { name: 'second' },
        children: ['SecondHeader'],
      },
      {
        name: 'Twin',
        use: own(target, parts.Header),
        props: { name: 'other' },
        children: ['TwinHeader'],
      },
    ],
  });
  try {
    const cell = find(host.host, 'GroupCell');
    const first = find(host.host, 'FirstHeader'),
      second = find(host.host, 'SecondHeader');
    const read = () => cell.getAttribute('aria-labelledby');
    const set = (headers) => host.setProps({ headers }, 'Cell');
    assert.ok(first.id && second.id && first.id !== second.id);
    assert.equal(read(), second.id + ' ' + first.id);
    await set(['first', 'second']);
    assert.equal(read(), first.id + ' ' + second.id);
    await set(['first', 'missing']);
    assert.equal(read(), null);
    await set(['first', 'first']);
    assert.equal(read(), null);
    await set([]);
    assert.equal(read(), null);
    await set(['first', 'second']);
    assert.equal(read(), first.id + ' ' + second.id);
    await host.setProps({ name: 'first' }, 'Twin');
    assert.equal(read(), null);
    await host.setProps({ name: 'other' }, 'Twin');
    assert.equal(read(), first.id + ' ' + second.id);
    await host.setProps({ name: 'absent' }, 'Second');
    assert.equal(read(), null);
    await host.setProps({ name: 'second' }, 'Second');
    assert.equal(read(), first.id + ' ' + second.id);
    assert.equal(find(host.host, 'GroupCell'), cell);
  } finally {
    await host.dispose();
  }
}

for (const target of Object.keys(webEmitters)) {
  test(`${target}: ordered part group is atomic and follows current typed keys`, async () => {
    await checkGroup(target, loadCompiled(target, groupComponent('base/part-group')));
  });
}
test('Adapter: ordered part group is atomic and follows current typed keys', async () => {
  const source = await loadSources(
    partGroupSource + "\nexport {createReactAdapter} from './packages/adapters/react/src/index.ts';"
  );
  const adapt = source.createReactAdapter(React);
  const parts = Object.fromEntries(
    ['Root', 'Header', 'Cell'].map((name) => [
      name,
      adapt(source[name], { schedule: (task) => task() }),
    ])
  );
  await checkGroup('adapter', parts);
});
test('ordered part groups retain their text-list binding', () => {
  const component = groupComponent('base/part-group');
  const group = component.components
    .find((part) => part.name === 'Cell')
    .capabilities.find((cap) => cap.kind === 'accessible').meta.relationGroups[0];
  assert.equal(group.key, 'labelledBy');
});

test('tracked native diagnostic: ordered and self-labelled part groups', () => {
  const plain = groupComponent('base/part-group');
  const selfSource = partGroupSource.replace(
    'keys:props.headers',
    'keys:props.headers,includeSelf:true'
  );
  const selfId = 'base/group-self-native-gap';
  const self = createParts([], { [selfId]: selfSource })(selfId);
  for (const ir of [plain, self])
    assertTrackedNativeGap(ir, 'accessible.partGroup', 'github:Proto-UI/Proto-UI#3899');
});
for (const target of NATIVE_TARGETS)
  test.skip(`${target}: ordered and self-labelled part group behavior (#3899)`, () => {});

test('group source and checked IR reject scalar readers, mixed declarations and malformed carriers', () => {
  const scalar = partGroupSource.replace(
    "type:'string-list',default:['first','second']",
    "type:'string',default:'first'"
  );
  const replace = partGroupSource.replace(
    'keys:props.headers}});',
    "keys:props.headers},mode:'replace'});"
  );
  const mixed = partGroupSource.replace(
    'keys:props.headers}});',
    "keys:props.headers}}); asAccessible().relation('labelledBy',{target:{kind:'part',family:FAMILY,role:'headerCell',key:'first'}});"
  );
  for (const [name, source, code] of [
    ['scalar', scalar, 'PUI_TYPESCRIPT_2322'],
    ['replace', replace, 'PUI_A11Y_RELATION'],
    ['mixed', mixed, 'PUI_A11Y_RELATION'],
  ]) {
    const id = 'base/part-group-invalid-' + name;
    const produce = createParts([], { [id]: source });
    assert.throws(() => produce(id), new RegExp(code));
  }

  for (const corrupt of [
    (cap, group) => {
      group.key = 'activeDescendant';
    },
    (cap, group) => {
      group.keys = { fn: 'nonexistent' };
    },
    (cap, group) => {
      group.mode = 'replace';
    },
    (cap, group) => {
      cap.meta.relations = [{ key: group.key, target: 'host-id' }];
    },
  ]) {
    const ir = structuredClone(groupComponent('base/part-group'));
    const cap = ir.components
      .find((part) => part.name === 'Cell')
      .capabilities.find((cap) => cap.kind === 'accessible');
    corrupt(cap, cap.meta.relationGroups[0]);
    assert.throws(
      () => validateComponent(ir),
      (error) => !!error.source
    );
  }
});

test('self-labelled group admission is literal, label-only and claimed', () => {
  const source = partGroupSource.replace(
    'keys:props.headers',
    'keys:props.headers,includeSelf:true'
  );
  const id = 'base/group-self-admission',
    valid = createParts([], { [id]: source })(id);
  const group = valid.components
    .find((p) => p.name === 'Cell')
    .capabilities.find((c) => c.kind === 'accessible').meta.relationGroups[0];
  assert.equal(group.includeSelf, true);
  for (const [name, invalid, code] of [
    [
      'relation',
      source.replace("relation('labelledBy'", "relation('controls'"),
      'PUI_A11Y_RELATION',
    ],
    ['false', source.replace('includeSelf:true', 'includeSelf:false'), 'PUI_TYPESCRIPT_2322'],
    [
      'unclaimed',
      source.replace("def.anatomy.claim(FAMILY,{role:'cell'});", ''),
      'PUI_A11Y_RELATION',
    ],
  ]) {
    const id = 'base/group-self-invalid-' + name;
    assert.throws(() => createParts([], { [id]: invalid })(id), new RegExp(code));
  }
  for (const change of [
    (group) => {
      group.includeSelf = false;
    },
    (group) => {
      group.key = 'controls';
    },
    (group, cell) => {
      cell.capabilities = cell.capabilities.filter((c) => c.kind !== 'anatomy');
    },
  ]) {
    const ir = structuredClone(valid),
      cell = ir.components.find((p) => p.name === 'Cell');
    change(cell.capabilities.find((c) => c.kind === 'accessible').meta.relationGroups[0], cell);
    assert.throws(
      () => validateComponent(ir),
      (e) => !!e.source
    );
  }
});
