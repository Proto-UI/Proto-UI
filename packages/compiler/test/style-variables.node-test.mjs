// Which exposed states a compiled part publishes for the styles that read `var(--pui-<state>)`.
// The Adapter comparison is in official-parts-live, and the layout in style-variables-browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { createParts, loadCompiled, mount, openDom, webEmitters } from './fixtures/web-hosts.mjs';

const { window } = openDom();
test.after(() => window.happyDOM.close());

const imports = `import { createAnatomyFamily, definePrototype, tw } from '@proto.ui/core/authoring';`;
/** A root with a number state from its `at` prop, exposed as \`stackIndex\`. */
const level = `
    const props = def.props.define({ at: { type: 'number', default: 0 } });
    const stackIndex = def.derive('stackIndex', (read) => read.get(props.at));
    def.expose.state('stackIndex', stackIndex);
    def.expose.state('unread', props.at);`;
const reader = `r.el('div', { style: tw('w-[calc(var(--pui-stack-index)*1px)] rounded-[var(--pui-radius-md)]') }, [r.slot()])`;
const single = (setup, view = reader) => `${imports}
export default definePrototype({
  name: 'level',
  setup(def) {${setup}
    return (r) => ${view};
  },
});`;
const component = createParts([], {
  'base/level-own': single(level),
  'base/level-slot': single(
    `${level}
    def.rule({ when: () => true, style: tw('w-[calc(var(--pui-stack-index)*1px)]') });`,
    'r.slot()'
  ),
  'base/level-hidden': single(`
    def.state.define<number>('stackIndex', { initialize: () => 0 });`),
  'base/level-flag': single(`
    const on = def.state.define<boolean>('on', { initialize: () => false });
    def.expose.state('stackIndex', on);`),
  'base/level-composed': `${imports}
const Inner = definePrototype({ name: 'inner', setup: () => (r) => ${reader} });
${single(level, `r.el('div', {}, [r.child(Inner, { key: 'inner', props: {} })])`).replace(imports, '')}`,
  'base/level-family': `${imports}
const FAMILY = createAnatomyFamily('level', {
  roles: { root: { states: { stackIndex: 'number' } }, group: {}, mark: {} },
  cardinality: { root: { min: 1, max: 1 } },
  relations: [
    { kind: 'contains', parent: 'root', child: 'group' },
    { kind: 'contains', parent: 'group', child: 'mark' },
  ],
});
export const Root = definePrototype({
  name: 'level-root',
  setup(def) {
    def.anatomy.claim(FAMILY, { role: 'root' });${level}
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export const Mark = definePrototype({
  name: 'level-mark',
  setup(def) {
    def.anatomy.claim(FAMILY, { role: 'mark' });
    return (r) => ${reader};
  },
});
export default definePrototype({
  name: 'level-shell',
  setup: () => (r) =>
    r.el('div', {}, [
      r.child(Root, { key: 'root', props: {} }),
      r.child(Mark, { key: 'mark', props: {} }),
    ]),
});`,
});
const located = (code) => (error) =>
  error instanceof ComponentIRDiagnostic && error.code === code && error.source?.start > 0;

test('a root publishes the number states that a style in or under it reads, and no other', async () => {
  for (const [id, name, inner] of [
    ['own', 'Part'],
    ['composed', 'Part', 'Inner'],
    ['family', 'Root', 'Mark'],
  ])
    for (const target of Object.keys(webEmitters)) {
      const at = `${id}, ${target}`;
      const module = loadCompiled(target, component(`base/level-${id}`));
      // A composed custom element needs a name before its parent draws it.
      if (id === 'composed' && target === 'web-components')
        window.customElements.define('level-inner', module[inner]);
      const children = id === 'family' ? [{ name: inner, use: module[inner] }] : [];
      const mounted = await mount(target, {
        name,
        use: module[name],
        props: { at: 2.5 },
        children,
      });
      // The root is a custom element itself, or an element that the host draws.
      const published = () =>
        [...mounted.host.querySelectorAll('*')].filter((el) => el.getAttribute('style'));
      const text = (value) => new RegExp(`^--pui-stack-index: ?${value};?$`);
      const [root, ...others] = published();
      assert.match(root.getAttribute('style'), text('2\\.5'), at);
      assert.equal(others.length, 0, at);
      assert.equal(root.childElementCount, inner ? 1 : 0, `${at}, not the inner part`);
      await mounted.setProps({ at: -0 });
      assert.match(root.getAttribute('style'), text('0'), `${at}, updated`);
      await mounted.dispose();
    }
});

test('a slot root publishes on the custom element, and Vue has no element for it', async () => {
  const ir = component('base/level-slot');
  const { Part } = loadCompiled('web-components', ir);
  const mounted = await mount('web-components', { name: 'Part', use: Part, props: { at: 3 } });
  const element = mounted.handle('Part');
  assert.equal(element.style.getPropertyValue('--pui-stack-index'), '3');
  await mounted.dispose();
  assert.equal(element.style.getPropertyValue('--pui-stack-index'), '');
  for (const target of ['react', 'vue3', 'vue2'])
    assert.throws(() => webEmitters[target](ir), located('host-lowering'), target);
});

test('a style that reads a state without a value has a located error', () => {
  for (const id of ['hidden', 'flag'])
    for (const [target, emit] of Object.entries({ ...webEmitters, gpui: emitGpui }))
      assert.throws(
        () => emit(component(`base/level-${id}`)),
        located('style-variable'),
        `${id}, ${target}`
      );
  for (const emit of [emitFlutter, emitGpui])
    assert.throws(() => emit(component('base/level-own')), located('host-lowering'));
});
