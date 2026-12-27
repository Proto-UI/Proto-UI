import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { bindContentSlot } from '@proto.ui/compiler/support/elements';

const require = createRequire(import.meta.url);
const source = { file: 'wc-native-slot.proto.ts', start: 0, end: 1 };
const bind = (id, type = 'text', extra = {}) => ({ id, name: id, type, source, ...extra });
const textLit = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const boolLit = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const ret = (value) =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const beh = (id, type, phase, dependencies, body) => ({
  binding: bind(id, type),
  phase,
  params: [],
  dependencies,
  body,
});
const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

const baseIR = {
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' }, source },
  version: 6,
  source,
  types: [],
  keys: [],
  externs: [],
  components: [],
  consumes: [],
  provides: [],
  capabilities: [],
  tasks: [],
  created: [],
};

function slotInputIR() {
  return {
    ...baseIR,
    id: 'slot-input',
    name: 'SlotInput',
    props: [bind('label', 'text')],
    fields: [],
    signals: [],
    actions: [],
    projections: [],
    behaviors: [],
    view: { kind: 'slot', source },
  };
}

function statelessFrameIR() {
  return {
    ...baseIR,
    id: 'slot-frame',
    name: 'SlotFrame',
    props: [bind('caption', 'text', { default: { kind: 'text', value: 'pre:' } })],
    fields: [],
    signals: [],
    actions: [],
    projections: [],
    behaviors: [
      beh('readCaption', 'text', 'pure', ['caption'], [ret({ kind: 'prop', id: 'caption' })]),
    ],
    view: {
      kind: 'element',
      tag: 'section',
      source,
      children: [
        { kind: 'text', value: 'readCaption', source },
        {
          kind: 'element',
          tag: 'div',
          source,
          children: [{ kind: 'slot', source }],
        },
      ],
    },
  };
}

function statefulShellIR() {
  return {
    ...baseIR,
    id: 'slot-shell',
    name: 'SlotShell',
    props: [bind('label', 'text', { default: { kind: 'text', value: 'before:' } })],
    fields: [{ kind: 'state', binding: bind('active', 'bool'), init: 'initActive' }],
    signals: [bind('toggled', 'bool')],
    projections: [{ name: 'active', fn: 'readActive' }],
    actions: [{ name: 'toggle', fn: 'toggle' }],
    behaviors: [
      beh('initActive', 'bool', 'init', [], [ret(boolLit(false))]),
      beh('readActive', 'bool', 'pure', ['active'], [ret({ kind: 'state', id: 'active' })]),
      beh('readLabel', 'text', 'pure', ['label'], [ret({ kind: 'prop', id: 'label' })]),
      beh(
        'readSuffix',
        'text',
        'pure',
        ['active'],
        [
          ret({
            kind: 'cond',
            test: { kind: 'state', id: 'active' },
            then: textLit(':on'),
            else: textLit(':off'),
          }),
        ]
      ),
      beh(
        'toggle',
        'unit',
        'action',
        ['active'],
        [
          {
            kind: 'set',
            target: 'active',
            value: { kind: 'unary', op: 'not', value: { kind: 'state', id: 'active' } },
            source,
          },
          {
            kind: 'emit',
            target: 'toggled',
            value: { kind: 'state', id: 'active' },
            source,
          },
          ret(),
        ]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'section',
      source,
      children: [
        { kind: 'text', value: 'readLabel', source },
        {
          kind: 'element',
          tag: 'div',
          source,
          children: [{ kind: 'slot', source }],
        },
        { kind: 'text', value: 'readSuffix', source },
      ],
    },
  };
}

function rootSlotWithActionIR() {
  return {
    ...baseIR,
    id: 'slot-owner',
    name: 'SlotOwner',
    props: [],
    fields: [],
    signals: [],
    projections: [],
    actions: [{ name: 'toggle', fn: 'toggle' }],
    behaviors: [beh('toggle', 'unit', 'action', [], [ret()])],
    view: { kind: 'slot', source },
  };
}

function assertSynthesized(file) {
  const visit = (node) => {
    assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retains a parsed position`);
    assert.ok(node.flags & ts.NodeFlags.Synthesized, `${ts.SyntaxKind[node.kind]} was parsed`);
    ts.forEachChild(node, visit);
  };
  visit(file);
}

function loadElement(code, exportName, window) {
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  new Function(
    'require',
    'module',
    'exports',
    'HTMLElement',
    'document',
    'CustomEvent',
    outputText
  )(require, module, module.exports, window.HTMLElement, window.document, window.CustomEvent);
  return module.exports[exportName];
}

test('native Web Components lower explicit hosts with direct and nested light-DOM slots', async (t) => {
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');

  const { analyzeComponent } = await import('../src/middle.ts');
  const { lowerLocalModule } = await import('../src/emit/typescript-local.ts');
  const { printFile } = await import('../src/emit/typescript-ast.ts');
  const { webComponentsBlocker, webComponentsLocalBinding } =
    await import('../src/hosts/web-components.ts');
  const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');

  const onlyContentIR = { ...slotInputIR(), id: 'only-content', name: 'OnlyContent', props: [] };
  const contentIR = { ...slotInputIR(), id: 'content', name: 'Content', props: [] };
  const slotInput = slotInputIR();
  const frame = statelessFrameIR();
  const shell = statefulShellIR();

  const emitted = {};
  for (const ir of [onlyContentIR, contentIR, slotInput, frame, shell]) {
    const unit = analyzeComponent(ir, 'web-components');
    assert.equal(webComponentsBlocker(unit), undefined, `${ir.name} should be admitted natively`);
    const output = emitWebComponents(ir);
    const file = lowerLocalModule(unit, webComponentsLocalBinding);
    assert.ok(file, `${ir.name} returned a synthesized AST`);
    assertSynthesized(file);
    assert.equal(output, printFile(file), `${ir.name} public entrypoint matches native AST`);
    emitted[ir.name] = output;
  }
  // Direct slots retain caller nodes within their declared host carrier.
  assert.match(emitted.OnlyContent, /class OnlyContent/);
  assert.match(emitted.Content, /class Content/);
  assert.match(emitted.SlotInput, /upgradeProperties\(this, \["label"\]\)/);
  assert.match(emitted.SlotInput, /missingInput\("SlotInput\.label"\)/);
  assert.match(emitted.SlotFrame, /bindContentSlot\(this, _root, slotStart, slotEnd\)/);
  assert.match(emitted.SlotShell, /bindContentSlot\(this, _root, slotStart, slotEnd\)/);

  // Root-slot components with a public owner are admitted by the native lifecycle.
  const ownerSlot = rootSlotWithActionIR();
  const ownerUnit = analyzeComponent(ownerSlot, 'web-components');
  assert.equal(webComponentsBlocker(ownerUnit), undefined);
  const ownerOutput = emitWebComponents(ownerSlot);
  assert.match(ownerOutput, /class SlotOwner/);

  typecheckNativeModule([...Object.values(emitted), ownerOutput], 'web-components');

  const window = new Window();
  t.after(() => window.happyDOM.close());
  const doc = window.document;
  const host = doc.body.appendChild(doc.createElement('main'));
  const aside = doc.body.appendChild(doc.createElement('aside'));

  await t.test(
    'public-owner root slots preserve light-DOM children across lifecycle transitions',
    async () => {
      const SlotOwner = loadElement(ownerOutput, 'SlotOwner', window);
      window.customElements.define('proto-slot-owner', SlotOwner);

      const owner = doc.createElement('proto-slot-owner');
      const child = doc.createElement('span');
      child.textContent = 'owned';
      owner.append(child);

      host.append(owner);
      await flush();
      assert.deepEqual([...owner.children], [child]);

      aside.append(owner);
      await flush();
      assert.deepEqual([...owner.children], [child]);

      owner.remove();
      await flush();
      assert.deepEqual([...owner.children], [child]);

      host.append(owner);
      await flush();
      assert.deepEqual([...owner.children], [child]);
    }
  );

  await t.test(
    'transparent root slots keep light-DOM children intact across lifecycle transitions',
    async () => {
      const OnlyContent = loadElement(emitted.OnlyContent, 'OnlyContent', window);
      const SlotInput = loadElement(emitted.SlotInput, 'SlotInput', window);
      window.customElements.define('proto-only-content', OnlyContent);
      window.customElements.define('proto-slot-input', SlotInput);

      const content = doc.createElement('proto-only-content');
      const a = doc.createElement('u');
      const b = doc.createElement('u');
      a.textContent = 'alpha';
      b.textContent = 'beta';
      content.append(a, b);
      host.append(content);
      await flush();
      assert.deepEqual([...content.children], [a, b]);
      assert.equal(content.textContent, 'alphabeta');

      aside.append(content);
      await flush();
      assert.deepEqual([...content.children], [a, b]);

      content.remove();
      await flush();
      assert.deepEqual([...content.children], [a, b]);

      host.append(content);
      await flush();
      assert.deepEqual([...content.children], [a, b]);
      content.remove();

      const valid = doc.createElement('proto-slot-input');
      const child = doc.createElement('em');
      child.textContent = 'kept';
      valid.label = 'ok';
      valid.append(child);
      host.append(valid);
      await flush();
      assert.deepEqual([...valid.children], [child]);
      valid.remove();

      const missing = doc.createElement('proto-slot-input');
      let caught;
      const onError = (event) => {
        caught = event.error;
        event.preventDefault();
      };
      window.addEventListener('error', onError);
      try {
        host.append(missing);
      } catch (error) {
        caught = error;
      } finally {
        window.removeEventListener('error', onError);
        missing.remove();
      }
      assert.equal(caught?.code, 'invalid-host-value');
    }
  );

  await t.test(
    'stateless element-nested slots project light DOM, survive moves, and restore on retirement',
    async () => {
      const SlotFrame = loadElement(emitted.SlotFrame, 'SlotFrame', window);
      window.customElements.define('proto-slot-frame', SlotFrame);

      const el = doc.createElement('proto-slot-frame');
      el.caption = 'head:';
      const a = doc.createElement('span');
      a.textContent = 'A';
      el.append(a);

      host.append(el);
      await flush();
      const firstSection = el.querySelector('section');
      assert.ok(firstSection);
      assert.deepEqual([...firstSection.querySelector('div').children], [a]);
      assert.equal(el.textContent, 'head:A');

      el.caption = 'next:';
      await flush();
      assert.equal(el.textContent, 'next:A');
      assert.deepEqual([...firstSection.querySelector('div').children], [a]);

      const b = doc.createElement('b');
      b.textContent = 'B';
      el.append(b);
      await flush();
      assert.deepEqual([...firstSection.querySelector('div').children], [a, b]);
      assert.equal(el.textContent, 'next:AB');

      aside.append(el);
      await flush();
      assert.equal(el.querySelector('section'), firstSection);
      assert.deepEqual([...firstSection.querySelector('div').children], [a, b]);

      el.remove();
      await flush();
      assert.equal(el.querySelector('section'), null);
      assert.deepEqual([...el.children], [a, b]);

      host.append(el);
      await flush();
      const secondSection = el.querySelector('section');
      assert.ok(secondSection && secondSection !== firstSection);
      assert.deepEqual([...secondSection.querySelector('div').children], [a, b]);
      assert.equal(el.textContent, 'next:AB');
      el.remove();
    }
  );

  await t.test(
    'public-owner element-nested slots defer projection until connection and restore before removal',
    async () => {
      const SlotShell = loadElement(emitted.SlotShell, 'SlotShell', window);
      window.customElements.define('proto-slot-shell', SlotShell);

      const el = doc.createElement('proto-slot-shell');
      const events = [];
      el.addEventListener('toggled', (event) => events.push(event.detail));
      el.label = 'head:';
      const a = doc.createElement('span');
      const b = doc.createElement('b');
      a.textContent = 'alpha';
      b.textContent = 'beta';
      el.append(a, b);

      // Pre-connection handle access opens the owner without prematurely projecting or mounting.
      assert.equal(el.active, false);
      assert.equal(el.toggle().status, 'committed');
      assert.equal(el.active, true);
      assert.deepEqual(events, [true]);
      assert.equal(el.querySelector('section'), null);
      assert.deepEqual([...el.children], [a, b]);

      host.append(el);
      await flush();
      const firstSection = el.querySelector('section');
      assert.ok(firstSection);
      assert.deepEqual([...firstSection.querySelector('div').children], [a, b]);
      assert.equal(el.textContent, 'head:alphabeta:on');

      el.label = 'live:';
      assert.equal(el.toggle().status, 'committed');
      await flush();
      assert.equal(el.textContent, 'live:alphabeta:off');
      assert.deepEqual(events, [true, false]);
      assert.deepEqual([...firstSection.querySelector('div').children], [a, b]);

      const c = doc.createElement('i');
      c.textContent = 'gamma';
      el.append(c);
      await flush();
      assert.deepEqual([...firstSection.querySelector('div').children], [a, b, c]);
      assert.equal(el.textContent, 'live:alphabetagamma:off');

      aside.append(el);
      await flush();
      assert.equal(el.querySelector('section'), firstSection);
      assert.equal(el.active, false);
      assert.deepEqual([...firstSection.querySelector('div').children], [a, b, c]);

      el.remove();
      await flush();
      assert.equal(el.querySelector('section'), null);
      assert.deepEqual([...el.children], [a, b, c]);
      assert.throws(() => el.active, { code: 'disposed' });
      assert.equal(el.toggle().status, 'disposed');

      const d = doc.createElement('u');
      d.textContent = 'delta';
      el.append(d);
      await flush();
      assert.deepEqual([...el.children], [a, b, c, d]);

      host.append(el);
      await flush();
      const secondSection = el.querySelector('section');
      assert.ok(secondSection && secondSection !== firstSection);
      assert.equal(el.active, false);
      assert.deepEqual([...secondSection.querySelector('div').children], [a, b, c, d]);
      assert.equal(el.textContent, 'live:alphabetagammadelta:off');
      el.remove();

      // Negative control: skipping view.unslot() before _root.remove() drops projected light DOM.
      const brokenCode = emitted.SlotShell.replace('view.unslot();', '');
      assert.notEqual(brokenCode, emitted.SlotShell, 'expected view.unslot() teardown call');
      const BrokenShell = loadElement(brokenCode, 'SlotShell', window);
      window.customElements.define('proto-slot-shell-broken', BrokenShell);
      const broken = doc.createElement('proto-slot-shell-broken');
      const lost = doc.createElement('span');
      lost.textContent = 'lost';
      broken.append(lost);
      host.append(broken);
      await flush();
      broken.remove();
      await flush();
      assert.equal(broken.children.length, 0);
    }
  );
});

test('bindContentSlot uses the host ownerDocument defaultView MutationObserver across realms', () => {
  const makeNode = (name, ownerDocument) => ({
    name,
    ownerDocument,
    parentNode: null,
    childNodes: [],
    get firstChild() {
      return this.childNodes[0] ?? null;
    },
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
    },
    insertBefore(child, ref) {
      if (child.parentNode) {
        const oldIdx = child.parentNode.childNodes.indexOf(child);
        if (oldIdx >= 0) child.parentNode.childNodes.splice(oldIdx, 1);
      }
      child.parentNode = this;
      const idx = ref ? this.childNodes.indexOf(ref) : -1;
      if (idx >= 0) this.childNodes.splice(idx, 0, child);
      else this.childNodes.push(child);
      return child;
    },
    append(child) {
      return this.insertBefore(child, null);
    },
  });

  let realmCallback = null;
  let realmObserved = 0;
  let realmDisconnected = 0;
  class RealmMutationObserver {
    constructor(cb) {
      realmCallback = cb;
    }
    observe() {
      realmObserved += 1;
    }
    disconnect() {
      realmDisconnected += 1;
    }
  }

  const prevGlobal = Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver');
  Object.defineProperty(globalThis, 'MutationObserver', {
    configurable: true,
    value: class {
      constructor() {
        throw new Error('global MutationObserver must not override the ownerDocument realm');
      }
    },
  });
  try {
    const foreignDoc = { defaultView: { MutationObserver: RealmMutationObserver } };
    const host = makeNode('host', foreignDoc);
    const root = makeNode('root', foreignDoc);
    const start = makeNode('start', foreignDoc);
    const end = makeNode('end', foreignDoc);
    const first = makeNode('first', foreignDoc);
    const later = makeNode('later', foreignDoc);
    root.append(start);
    root.append(end);
    host.append(first);
    host.append(root);

    const stop = bindContentSlot(host, root, start, end);
    assert.equal(realmObserved, 1);
    assert.deepEqual(
      root.childNodes.map((n) => n.name),
      ['start', 'first', 'end']
    );

    host.append(later);
    realmCallback();
    assert.deepEqual(
      root.childNodes.map((n) => n.name),
      ['start', 'first', 'later', 'end']
    );

    stop();
    assert.equal(realmDisconnected, 1);
    assert.deepEqual(
      host.childNodes.map((n) => n.name),
      ['first', 'later', 'root']
    );
  } finally {
    if (prevGlobal) Object.defineProperty(globalThis, 'MutationObserver', prevGlobal);
    else delete globalThis.MutationObserver;
  }
});

test('Web Components applies style-rule tokens directly to slot-root host, preserves consumer classes, and cleans up on disconnect', async () => {
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');

  const slotStyledIR = {
    ...baseIR,
    rootSurface: {
      resolution: { kind: 'host' },
      layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
      source,
    },
    id: 'styled-slot-surface',
    name: 'StyledSlotSurface',
    props: [
      {
        ...bind('variant', 'text', {
          empty: 'fallback',
          options: ['outline', 'solid'],
        }),
        default: { kind: 'text', value: 'outline' },
      },
      {
        ...bind('raised', 'bool', { empty: 'fallback' }),
        default: { kind: 'bool', value: false },
      },
    ],
    fields: [],
    signals: [],
    actions: [],
    projections: [],
    capabilities: [
      {
        kind: 'style-rule',
        source,
        inputs: [
          { name: 'when', fn: 'always' },
          { name: 'style', fn: 'baseTokens' },
        ],
      },
      {
        kind: 'style-rule',
        source,
        inputs: [
          { name: 'when', fn: 'isSolid' },
          { name: 'style', fn: 'solidTokens' },
        ],
      },
      {
        kind: 'style-rule',
        source,
        inputs: [
          { name: 'when', fn: 'isRaised' },
          { name: 'style', fn: 'raisedTokens' },
        ],
      },
    ],
    behaviors: [
      beh('always', 'bool', 'pure', [], [ret(boolLit(true))]),
      beh(
        'baseTokens',
        'tokens',
        'pure',
        [],
        [ret({ kind: 'lit', value: { kind: 'tokens', values: ['rounded-md', 'bg-background'] } })]
      ),
      beh(
        'isSolid',
        'bool',
        'pure',
        ['variant'],
        [
          ret({
            kind: 'bin',
            op: 'eq',
            operandType: 'text',
            left: { kind: 'prop', id: 'variant' },
            right: textLit('solid'),
          }),
        ]
      ),
      beh(
        'solidTokens',
        'tokens',
        'pure',
        [],
        [
          ret({
            kind: 'lit',
            value: { kind: 'tokens', values: ['bg-primary', 'text-primary-foreground'] },
          }),
        ]
      ),
      beh('isRaised', 'bool', 'pure', ['raised'], [ret({ kind: 'prop', id: 'raised' })]),
      beh(
        'raisedTokens',
        'tokens',
        'pure',
        [],
        [ret({ kind: 'lit', value: { kind: 'tokens', values: ['shadow-md'] } })]
      ),
    ],
    view: { kind: 'slot', source },
  };

  const code = emitWebComponents(slotStyledIR);
  typecheckNativeModule(code, 'web-components');

  const window = new Window();
  try {
    const Ctor = loadElement(code, 'StyledSlotSurface', window);
    window.customElements.define('pui-styled-slot-surface', Ctor);
    const el = window.document.createElement('pui-styled-slot-surface');
    el.className = 'consumer-owned custom-shell';
    const child = window.document.createElement('span');
    child.textContent = 'Passive content';
    el.append(child);
    window.document.body.append(el);
    await flush();

    // No extra wrapper <div>; consumer classes stay intact alongside rule tokens.
    assert.equal(el.firstElementChild, child);
    assert.equal(el.children.length, 1);
    assert.ok(el.classList.contains('consumer-owned'));
    assert.ok(el.classList.contains('custom-shell'));
    assert.ok(el.classList.contains('rounded-md'));
    assert.ok(el.classList.contains('bg-background'));
    assert.ok(!el.classList.contains('bg-primary'));

    // Activating higher-priority rules overrides bg-background via mergeTwTokensV0.
    el.setProps({ variant: 'solid', raised: true });
    await flush();
    assert.ok(el.classList.contains('consumer-owned'));
    assert.ok(el.classList.contains('bg-primary'));
    assert.ok(el.classList.contains('text-primary-foreground'));
    assert.ok(el.classList.contains('shadow-md'));
    assert.ok(!el.classList.contains('bg-background'));

    // Withdrawing rules restores earlier bg-background and drops solid/raised tokens.
    el.setProps({});
    await flush();
    assert.ok(el.classList.contains('consumer-owned'));
    assert.ok(el.classList.contains('bg-background'));
    assert.ok(!el.classList.contains('bg-primary'));
    assert.ok(!el.classList.contains('text-primary-foreground'));
    assert.ok(!el.classList.contains('shadow-md'));

    // Disconnect strips only owned style-rule tokens and preserves consumer classes.
    el.remove();
    await flush();
    assert.ok(el.classList.contains('consumer-owned'));
    assert.ok(el.classList.contains('custom-shell'));
    assert.ok(!el.classList.contains('rounded-md'));
    assert.ok(!el.classList.contains('bg-background'));
  } finally {
    await window.happyDOM.close();
  }
});

test('accessible slot children use the explicit carrier on every DOM target', async () => {
  const [{ emitReact }, { emitVue2 }, { emitVue3 }, { emitWebComponents }] = await Promise.all([
    import('@proto.ui/compiler/targets/react'),
    import('@proto.ui/compiler/targets/vue2'),
    import('@proto.ui/compiler/targets/vue3'),
    import('@proto.ui/compiler/targets/web-components'),
  ]);
  const ir = {
    ...baseIR,
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: { react: 'block', vue2: 'block', vue3: 'block', 'web-components': 'block' },
      },
      source,
    },
    id: 'named-slot',
    name: 'NamedSlot',
    props: [],
    fields: [],
    signals: [],
    actions: [],
    projections: [],
    capabilities: [
      {
        kind: 'accessible',
        source,
        inputs: [{ name: 'name', fn: 'label' }],
        meta: { role: 'region' },
      },
    ],
    behaviors: [beh('label', 'text', 'pure', [], [ret(textLit('Results'))])],
    view: { kind: 'slot', source },
  };
  assert.match(emitWebComponents(ir), /#hostRoot\.attribute\("aria-label", "Results"\)/);
  for (const emit of [emitReact, emitVue2, emitVue3]) {
    const output = emit(ir);
    assert.match(output, /aria-label/);
    assert.match(output, /Results/);
  }
});
