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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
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
const Inner = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'inner', setup: () => (r) => ${reader} });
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
export const Root = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'level-root',
  setup(def) {
    def.anatomy.claim(FAMILY, { role: 'root' });${level}
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export const Mark = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'level-mark',
  setup(def) {
    def.anatomy.claim(FAMILY, { role: 'mark' });
    return (r) => ${reader};
  },
});
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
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
      assert.equal(root.childElementCount, 1, `${at}, retained TemplateChildren wrapper`);
      assert.ok(
        root.hasAttribute('data-pui-root-layout'),
        `${at}, explicit carrier owns publication`
      );
      await mounted.setProps({ at: -0 });
      assert.match(root.getAttribute('style'), text('0'), `${at}, updated`);
      await mounted.dispose();
    }
});

test('slot-only TemplateChildren retain an embodied publishing carrier on every DOM target', async () => {
  const ir = component('base/level-slot');
  for (const target of Object.keys(webEmitters)) {
    const { Part } = loadCompiled(target, ir);
    const mounted = await mount(target, { name: 'Part', use: Part, props: { at: 3 } });
    const root = mounted.host.firstElementChild;
    assert.equal(root.style.getPropertyValue('--pui-stack-index'), '3', target);
    assert.equal(root.getAttribute('data-pui-root-layout'), 'block', target);
    await mounted.dispose();
    if (target === 'web-components')
      assert.equal(root.style.getPropertyValue('--pui-stack-index'), '');
  }
});

test('a style that reads a state without a value has a located error', () => {
  for (const id of ['hidden', 'flag'])
    for (const [target, emit] of Object.entries({ ...webEmitters, gpui: emitGpui }))
      assert.throws(
        () => emit(component(`base/level-${id}`)),
        located('style-variable'),
        `${id}, ${target}`
      );
  const flutter = emitFlutter(component('base/level-own'));
  assert.match(flutter, /protoStyleTokens/);
  assert.match(flutter, /protoFormatNumber/);
  const gpui = emitGpui(component('base/level-own'));
  assert.match(gpui, /p::style_tokens_vars/);
  assert.match(gpui, /p::format_number/);
});

test('M-EXPOSE-STATE-WEB-0001-G: compiled roots emit style-read CSS variables and no data-* mirrors', async () => {
  // The Root Surface layout marker is identity/layout metadata, not a State mirror.
  const compiledProfileDataAttrs = (el) =>
    el
      .getAttributeNames()
      .filter((name) => name.startsWith('data-') && name !== 'data-pui-root-layout');
  const fixture = createParts([], {
    'base/profile-vars': single(
      `const props = def.props.define({
      at: { type: 'number', default: 0 },
      ratio: { type: 'number', default: 0.5 },
      enabled: { type: 'boolean', default: true },
      label: { type: 'string', default: 'ready' },
    });
    def.expose.state('stackIndex', props.at);
    def.expose.state('levelRatio', props.ratio);
    def.expose.state('unreadGain', props.ratio);
    def.expose.state('enabled', props.enabled);
    def.expose.state('labelText', props.label);`,
      `r.el('div', { style: tw('w-[calc(var(--pui-stack-index)*1px)] h-[calc(var(--pui-level-ratio)*1px)] rounded-[var(--pui-radius-md)]') }, [])`
    ),
  });
  const ir = fixture('base/profile-vars');
  for (const target of Object.keys(webEmitters)) {
    const code = webEmitters[target](ir);
    assert.ok(code.includes('--pui-stack-index'), `${target} emits the style-read variable`);
    for (const absent of [
      '--pui-unread-gain',
      'data-stack-index',
      'data-level-ratio',
      'data-unread-gain',
      'data-enabled',
      'data-label-text',
    ])
      assert.ok(!code.includes(absent), `${target} omits ${absent}`);

    const mounted = await mount(target, {
      name: 'Part',
      use: loadCompiled(target, ir).Part,
      props: { at: 2.5, ratio: 0.25, enabled: true, label: 'alpha' },
    });
    const div = mounted.host.firstElementChild;
    assert.equal(div.style.getPropertyValue('--pui-stack-index'), '2.5', target);
    assert.equal(div.style.getPropertyValue('--pui-level-ratio'), '0.25', target);
    assert.equal(div.style.getPropertyValue('--pui-unread-gain'), '', target);
    assert.equal(div.style.getPropertyValue('--pui-enabled'), '', target);
    assert.equal(div.style.getPropertyValue('--pui-label-text'), '', target);
    // A theme variable read by the style is not backed by an exposed state here, so the part leaves it to inherit.
    assert.equal(div.style.getPropertyValue('--pui-radius-md'), '', target);
    assert.deepEqual(compiledProfileDataAttrs(div), [], target);
    assert.equal(div.hasAttribute('enabled'), false, target);

    await mounted.setProps({ at: 7, ratio: 0.75, enabled: false, label: 'beta' });
    assert.equal(div.style.getPropertyValue('--pui-stack-index'), '7', target);
    assert.equal(div.style.getPropertyValue('--pui-level-ratio'), '0.75', target);
    assert.equal(div.style.getPropertyValue('--pui-unread-gain'), '', target);
    assert.deepEqual(compiledProfileDataAttrs(div), [], target);
    await mounted.dispose();
  }
});

test('M-EXPOSE-STATE-WEB-0001-G: styleVariables publishes only style-read exposed numbers supplied by parts', async () => {
  // The Root Surface layout marker is identity/layout metadata, not a State mirror.
  const compiledProfileDataAttrs = (el) =>
    el
      .getAttributeNames()
      .filter((name) => name.startsWith('data-') && name !== 'data-pui-root-layout');
  const { styleVariables } = await import('../src/style-variables.ts');
  const fixture = createParts([], {
    'base/profile-reads': single(
      `const props = def.props.define({ at: { type: 'number', default: 1 } });
    def.expose.state('stackIndex', props.at);
    def.expose.state('unreadGain', props.at);
    def.expose.state('ghost', props.at);
    const ghostCopy = def.derive('ghostCopy', () => 'var(--pui-ghost)');
    def.expose.state('ghostCopyText', ghostCopy);`,
      `r.el('div', { style: tw('w-[calc(var(--pui-stack-index)*1px)] rounded-[var(--pui-radius-md)]') }, [])`
    ),
    'base/profile-string-var': single(
      `const props = def.props.define({ label: { type: 'string', default: 'a' } });
    def.expose.state('modeLabel', props.label);`,
      `r.el('div', { style: tw('w-[var(--pui-mode-label)]') }, [])`
    ),
  });
  const ir = fixture('base/profile-reads');
  // All three number projections are exposed, yet only stackIndex is read from style tokens.
  assert.deepEqual(
    ir.projections.map((p) => p.name),
    ['stackIndex', 'unreadGain', 'ghost', 'ghostCopyText']
  );
  const published = [...styleVariables(ir).values()].flat().map((item) => item.name);
  assert.deepEqual(published, ['--pui-stack-index']);

  for (const target of Object.keys(webEmitters)) {
    const mounted = await mount(target, {
      name: 'Part',
      use: loadCompiled(target, ir).Part,
      props: { at: 5 },
    });
    const div = mounted.host.firstElementChild;
    assert.equal(div.style.getPropertyValue('--pui-stack-index'), '5', target);
    assert.equal(div.style.getPropertyValue('--pui-unread-gain'), '', target);
    // A plain text literal 'var(--pui-ghost)' outside style tokens or painted SVG text is not a style read.
    assert.equal(div.style.getPropertyValue('--pui-ghost'), '', target);
    assert.equal(div.getAttribute('data-ghost'), null, target);
    await mounted.dispose();

    // Non-number exposed states are never stringified into custom properties even if a style reads them.
    assert.throws(
      () => webEmitters[target](fixture('base/profile-string-var')),
      located('style-variable'),
      target
    );
  }
});

test('M-EXPOSE-STATE-WEB-0001-G: compiled emit omits exposed-state data-* mirrors while preserving data-pui-a11y-actions', async () => {
  // The Root Surface layout marker is identity/layout metadata, not a State mirror.
  const compiledProfileDataAttrs = (el) =>
    el
      .getAttributeNames()
      .filter((name) => name.startsWith('data-') && name !== 'data-pui-root-layout');
  const a11yParts = createParts([], {
    'base/profile-a11y': `${imports}
import { asAccessible } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'profileA11y',
  setup(def) {
    const props = def.props.define({
      level: { type: 'number', default: 4 },
      selected: { type: 'boolean', default: true },
      label: { type: 'string', default: 'go' },
    });
    const pulse = def.state.define<boolean>('pulse', { initialize: () => false });
    const flip = def.action('flip', (run) => run.set(pulse, !run.get(pulse)));
    const accessible = asAccessible();
    accessible.role('button');
    accessible.action('activate', flip);
    def.expose.state('selected', props.selected);
    def.expose.state('levelValue', props.level);
    def.expose.state('labelText', props.label);
    return (r) => r.el('div', { style: tw('w-[calc(var(--pui-level-value)*1px)]') }, []);
  },
});`,
  });
  const ir = a11yParts('base/profile-a11y');
  for (const target of Object.keys(webEmitters)) {
    const code = webEmitters[target](ir);
    const dataTokens = [...new Set([...code.matchAll(/data-[a-z0-9-]+/gi)].map((m) => m[0]))];
    assert.deepEqual(dataTokens, ['data-pui-a11y-actions', 'data-pui-root-layout'], target);

    const mounted = await mount(target, {
      name: 'Part',
      use: loadCompiled(target, ir).Part,
      props: {},
    });
    const div = mounted.host.firstElementChild;
    assert.equal(div.getAttribute('role'), 'button', target);
    assert.equal(div.getAttribute('data-pui-a11y-actions'), 'activate', target);
    assert.deepEqual(compiledProfileDataAttrs(div), ['data-pui-a11y-actions'], target);
    assert.equal(div.hasAttribute('selected'), false, target);
    assert.equal(div.style.getPropertyValue('--pui-level-value'), '4', target);
    assert.equal(div.style.getPropertyValue('--pui-selected'), '', target);

    await mounted.setProps({ level: 8, selected: false, label: 'stop' });
    assert.equal(div.getAttribute('data-pui-a11y-actions'), 'activate', target);
    assert.deepEqual(compiledProfileDataAttrs(div), ['data-pui-a11y-actions'], target);
    assert.equal(div.hasAttribute('selected'), false, target);
    assert.equal(div.style.getPropertyValue('--pui-level-value'), '8', target);
    await mounted.dispose();
  }
});

test('M-EXPOSE-STATE-WEB-0001-G: public handle projections expose live read-only state without data-* mirrors', async () => {
  // The Root Surface layout marker is identity/layout metadata, not a State mirror.
  const compiledProfileDataAttrs = (el) =>
    el
      .getAttributeNames()
      .filter((name) => name.startsWith('data-') && name !== 'data-pui-root-layout');
  const fixture = createParts([], {
    'base/profile-handle': single(
      `const props = def.props.define({
      at: { type: 'number', default: 0 },
      selected: { type: 'boolean', default: true },
      label: { type: 'string', default: 'ready' },
    });
    const stackIndex = def.derive('stackIndex', (read) => read.get(props.at));
    def.expose.state('stackIndex', stackIndex);
    def.expose.state('unreadGain', props.at);
    def.expose.state('selected', props.selected);
    def.expose.state('labelText', props.label);`
    ),
  });
  const ir = fixture('base/profile-handle');
  for (const target of Object.keys(webEmitters)) {
    const code = webEmitters[target](ir);
    for (const field of ['stackIndex', 'unreadGain', 'selected', 'labelText'])
      assert.match(code, new RegExp(`readonly\\s+${field}\\b`), `${target} readonly ${field}`);
    assert.ok(!code.includes('data-stack-index') && !code.includes('data-unread-gain'), target);

    const mounted = await mount(target, {
      name: 'Part',
      use: loadCompiled(target, ir).Part,
      props: { at: 3, selected: true, label: 'alpha' },
    });
    const div = mounted.host.firstElementChild;
    const handle = mounted.handle('Part');
    assert.ok(handle, target);
    assert.equal(handle.stackIndex, 3, target);
    assert.equal(handle.unreadGain, 3, target);
    assert.equal(handle.selected, true, target);
    assert.equal(handle.labelText, 'alpha', target);
    assert.equal(handle.setStackIndex, undefined, target);

    await mounted.setProps({ at: 8, selected: false, label: 'omega' });
    assert.equal(handle.stackIndex, 8, target);
    assert.equal(handle.selected, false, target);
    assert.equal(handle.labelText, 'omega', target);
    assert.equal(div.style.getPropertyValue('--pui-stack-index'), '8', target);
    assert.equal(div.style.getPropertyValue('--pui-unread-gain'), '', target);
    assert.deepEqual(compiledProfileDataAttrs(div), [], target);
    await mounted.dispose();
  }
});

test('M-EXPOSE-STATE-WEB-0001-G: publicAppearance styleProjection receives frozen state snapshots and updates cleanly', async () => {
  // The Root Surface layout marker is identity/layout metadata, not a State mirror.
  const compiledProfileDataAttrs = (el) =>
    el
      .getAttributeNames()
      .filter((name) => name.startsWith('data-') && name !== 'data-pui-root-layout');
  const fixture = createParts([], {
    'base/profile-appearance': single(
      `const props = def.props.define({
      at: { type: 'number', default: 0 },
      selected: { type: 'boolean', default: true },
      label: { type: 'string', default: 'ready' },
    });
    def.expose.state('stackIndex', props.at);
    def.expose.state('unreadGain', props.at);
    def.expose.state('selected', props.selected);
    def.expose.state('labelText', props.label);`,
      reader
    ),
  });
  const ir = fixture('base/profile-appearance');
  for (const target of Object.keys(webEmitters)) {
    const code = webEmitters[target](ir);
    assert.ok(code.includes('styleProjection'), target);
    assert.ok(code.includes('Object.freeze('), target);

    const snapshots = [];
    const styleProjection = (snapshot) => {
      snapshots.push({
        frozen: Object.isFrozen(snapshot),
        keys: Object.keys(snapshot).sort(),
        stackIndex: snapshot.stackIndex,
        selected: snapshot.selected,
        labelText: snapshot.labelText,
      });
      return { opacity: snapshot.selected ? 0.25 : 0.75 };
    };
    const mounted = await mount(target, {
      name: 'Part',
      use: loadCompiled(target, ir).Part,
      props: { at: 3, selected: true, label: 'first', styleProjection },
    });
    const div = mounted.host.firstElementChild;
    assert.equal(div.style.getPropertyValue('--pui-stack-index'), '3', target);
    assert.equal(div.style.getPropertyValue('opacity'), '0.25', target);
    assert.equal(div.style.getPropertyValue('--pui-unread-gain'), '', target);
    assert.equal(snapshots.at(-1).frozen, true, target);
    assert.deepEqual(
      snapshots.at(-1).keys,
      ['labelText', 'selected', 'stackIndex', 'unreadGain'],
      target
    );
    assert.equal(snapshots.at(-1).stackIndex, 3, target);
    assert.equal(snapshots.at(-1).selected, true, target);
    assert.equal(snapshots.at(-1).labelText, 'first', target);
    assert.deepEqual(compiledProfileDataAttrs(div), [], target);

    await mounted.setProps({ at: 6, selected: false, label: 'second', styleProjection });
    assert.equal(div.style.getPropertyValue('--pui-stack-index'), '6', target);
    assert.equal(div.style.getPropertyValue('opacity'), '0.75', target);
    assert.equal(div.style.getPropertyValue('--pui-unread-gain'), '', target);
    assert.equal(snapshots.at(-1).frozen, true, target);
    assert.equal(snapshots.at(-1).stackIndex, 6, target);
    assert.equal(snapshots.at(-1).selected, false, target);
    assert.equal(snapshots.at(-1).labelText, 'second', target);
    assert.deepEqual(compiledProfileDataAttrs(div), [], target);
    await mounted.dispose();
  }
});

test('M-EXPOSE-STATE-WEB-0001-G: compiled emit and updates are deterministic without adapter mirror imports', async () => {
  // The Root Surface layout marker is identity/layout metadata, not a State mirror.
  const compiledProfileDataAttrs = (el) =>
    el
      .getAttributeNames()
      .filter((name) => name.startsWith('data-') && name !== 'data-pui-root-layout');
  const fixture = createParts([], {
    'base/profile-determinism': single(
      `const props = def.props.define({
      at: { type: 'number', default: 2 },
      selected: { type: 'boolean', default: true },
    });
    def.expose.state('stackIndex', props.at);
    def.expose.state('unreadGain', props.at);
    def.expose.state('selected', props.selected);`
    ),
  });
  const ir = fixture('base/profile-determinism');
  for (const target of Object.keys(webEmitters)) {
    const first = webEmitters[target](ir);
    assert.equal(webEmitters[target](ir), first, `${target} emit is deterministic`);
    assert.ok(!first.includes('expose-state-web'), `${target} never imports expose-state-web`);
    assert.ok(!/^import\s+['"]/m.test(first), `${target} has no side-effect-only imports`);
    const specifiers = [...first.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    assert.ok(specifiers.length > 0, target);
    for (const specifier of specifiers)
      assert.ok(!specifier.includes('expose-state'), `${target} import ${specifier}`);

    // Sequential fresh mounts produce scoped custom properties and no mirror leakage.
    for (const round of [0, 1]) {
      const mounted = await mount(target, {
        name: 'Part',
        use: loadCompiled(target, ir).Part,
        props: { at: round === 0 ? 2 : 5 },
      });
      const div = mounted.host.firstElementChild;
      assert.equal(
        div.style.getPropertyValue('--pui-stack-index'),
        round === 0 ? '2' : '5',
        target
      );
      assert.equal(div.style.getPropertyValue('--pui-unread-gain'), '', target);
      assert.deepEqual(compiledProfileDataAttrs(div), [], target);
      assert.equal(mounted.host.getAttribute('style'), null, target);
      await mounted.dispose();
    }
  }
});
