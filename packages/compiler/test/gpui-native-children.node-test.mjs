// Native GPUI lowering for multi-body keyed child composition: scoped lifecycle,
// duplicate-key conflict emission, prop forwarding, bottom-up style resolver
// propagation, retirement guards on child entries, and fail-closed controls.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { nativeBoxProgram } from './fixtures/native-box-program.mjs';
import { numberBits } from '@proto.ui/compiler/ir';

const source = { file: 'gpui-native-children.proto.ts', start: 0, end: 1 };
const span = (start, end) => ({ file: source.file, start, end });
const litNum = (n) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(n) } });
const litText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const litBool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const litTokens = (values) => ({ kind: 'lit', value: { kind: 'tokens', values } });

const pure = (id, type, value, dependencies = []) => ({
  binding: { id, name: id, type, source },
  phase: 'pure',
  params: [],
  dependencies,
  body: [{ kind: 'return', value, source }],
});

const init = (id, type, value, dependencies = []) => ({
  binding: { id, name: id, type, source },
  phase: 'init',
  params: [],
  dependencies,
  body: [{ kind: 'return', value, source }],
});

/**
 * Two-slot keyed parent composing an interactive child with shared record,
 * presence, text-literal, defaulted, and direct-action/press-commit features.
 */
function keyedPairUnit() {
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: 'KeyedPair',
    name: 'KeyedPair',
    source,
    types: [
      { kind: 'presence', value: 'text', source }, // data:0 -> Option<String>
      { kind: 'text-literal', value: 'solid', source }, // data:1 -> KeyedPairData1
      {
        kind: 'record',
        fields: [{ name: 'tag', type: 'text', source }],
        source,
      }, // data:2 -> KeyedPairData2
    ],
    keys: [],
    externs: [],
    props: [
      {
        id: 'p_first',
        name: 'first',
        type: 'text',
        default: { kind: 'text', value: 'A' },
        source,
      },
      {
        id: 'p_second',
        name: 'second',
        type: 'text',
        default: { kind: 'text', value: 'B' },
        source,
      },
      {
        id: 'p_note',
        name: 'note',
        type: 'data:0',
        source,
      },
      {
        id: 'p_tone',
        name: 'tone',
        type: 'data:1',
        source,
      },
    ],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    behaviors: [
      pure('k0', 'text', { kind: 'prop', id: 'p_first' }, ['p_first']),
      pure('k1', 'text', { kind: 'prop', id: 'p_second' }, ['p_second']),
      pure('passNote', 'data:0', { kind: 'prop', id: 'p_note' }, ['p_note']),
      pure('passTone', 'data:1', { kind: 'prop', id: 'p_tone' }, ['p_tone']),
      pure(
        'passMeta',
        'data:2',
        { kind: 'record', type: 'data:2', fields: [{ name: 'tag', value: litText('pair') }] },
        []
      ),
    ],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [
        {
          kind: 'child',
          component: 'CounterLeaf',
          key: 'k0',
          props: [
            { name: 'label', fn: 'k0', source },
            { name: 'note', fn: 'passNote', source },
            { name: 'tone', fn: 'passTone', source },
            { name: 'meta', fn: 'passMeta', source },
          ],
          source: span(10, 40),
        },
        {
          kind: 'child',
          component: 'CounterLeaf',
          key: 'k1',
          props: [
            { name: 'label', fn: 'k1', source },
            { name: 'tone', fn: 'passTone', source },
            { name: 'meta', fn: 'passMeta', source },
          ],
          source: span(50, 80),
        },
      ],
    },
    components: [
      {
        rootSurface: {
          resolution: { kind: 'host' },
          layout: {
            kind: 'explicit',
            targets: {
              react: 'block',
              vue3: 'block',
              vue2: 'block',
              'web-components': 'block',
              gpui: 'box',
              flutter: 'box',
            },
          },
          source,
        },
        id: 'CounterLeaf',
        name: 'CounterLeaf',
        source,
        props: [
          { id: 'cp_label', name: 'label', type: 'text', source },
          { id: 'cp_note', name: 'note', type: 'data:0', source },
          { id: 'cp_tone', name: 'tone', type: 'text', source },
          { id: 'cp_meta', name: 'meta', type: 'data:2', source },
          {
            id: 'cp_step',
            name: 'step',
            type: 'number',
            default: { kind: 'number', bits: numberBits(1) },
            source,
          },
          {
            id: 'cp_disabled',
            name: 'disabled',
            type: 'bool',
            default: { kind: 'bool', value: false },
            source,
          },
        ],
        consumes: [],
        provides: [],
        fields: [
          {
            kind: 'state',
            binding: { id: 'st_count', name: 'count', type: 'number', source },
            init: 'initCount',
          },
        ],
        signals: [],
        capabilities: [
          { kind: 'accessible', inputs: [{ name: 'disabled', fn: 'isDisabled', source }], source },
        ],
        behaviors: [
          init('initCount', 'number', litNum(0)),
          pure('projCount', 'number', { kind: 'state', id: 'st_count' }, ['st_count']),
          pure('projLabel', 'text', { kind: 'prop', id: 'cp_label' }, ['cp_label']),
          pure('isDisabled', 'bool', { kind: 'prop', id: 'cp_disabled' }, ['cp_disabled']),
          {
            binding: { id: 'act_bump', name: 'bump', type: 'unit', source },
            phase: 'action',
            params: [],
            dependencies: ['st_count', 'cp_step'],
            body: [
              {
                kind: 'set',
                target: 'st_count',
                value: {
                  kind: 'bin',
                  op: 'add',
                  left: { kind: 'state', id: 'st_count' },
                  right: { kind: 'prop', id: 'cp_step' },
                },
                source,
              },
            ],
          },
          {
            binding: { id: 'act_read', name: 'read', type: 'number', source },
            phase: 'action',
            params: [],
            dependencies: ['st_count'],
            body: [{ kind: 'return', value: { kind: 'state', id: 'st_count' }, source }],
          },
        ],
        tasks: [],
        created: [],
        projections: [
          { name: 'count', fn: 'projCount' },
          { name: 'label', fn: 'projLabel' },
        ],
        actions: [
          { name: 'bump', fn: 'act_bump' },
          { name: 'read', fn: 'act_read' },
        ],
        connections: [{ event: 'press.commit', fn: 'act_bump', source }],
        view: {
          kind: 'element',
          tag: 'button',
          disabled: 'isDisabled',
          source,
          children: [{ kind: 'text', value: 'projLabel', source }],
        },
      },
    ],
  };
}

/**
 * Three-level composition (Root -> Branch -> StyledLeaf) where only the
 * grandchild declares styles, proving bottom-up reqStyle propagation and
 * scoped resolve_token / focus_handle lowering.
 */
function nestedStyledTree() {
  const styleSpan = span(120, 145);
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: 'StyledTree',
    name: 'StyledTree',
    source,
    types: [],
    keys: [],
    externs: [],
    props: [],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    behaviors: [pure('branchKey', 'text', litText('b0'))],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [{ kind: 'child', component: 'StyledBranch', key: 'branchKey', props: [], source }],
    },
    components: [
      {
        rootSurface: {
          resolution: { kind: 'host' },
          layout: {
            kind: 'explicit',
            targets: {
              react: 'block',
              vue3: 'block',
              vue2: 'block',
              'web-components': 'block',
              gpui: 'box',
              flutter: 'box',
            },
          },
          source,
        },
        id: 'StyledBranch',
        name: 'StyledBranch',
        source,
        props: [],
        consumes: [],
        provides: [],
        fields: [],
        signals: [],
        capabilities: [],
        behaviors: [pure('leafKey', 'text', litText('l0'))],
        tasks: [],
        created: [],
        projections: [],
        actions: [],
        view: {
          kind: 'element',
          tag: 'div',
          source,
          children: [{ kind: 'child', component: 'StyledLeaf', key: 'leafKey', props: [], source }],
        },
      },
      {
        rootSurface: {
          resolution: { kind: 'host' },
          layout: {
            kind: 'explicit',
            targets: {
              react: 'block',
              vue3: 'block',
              vue2: 'block',
              'web-components': 'block',
              gpui: 'box',
              flutter: 'box',
            },
          },
          source,
        },
        id: 'StyledLeaf',
        name: 'StyledLeaf',
        source,
        props: [],
        consumes: [],
        provides: [],
        fields: [],
        signals: [],
        capabilities: [{ kind: 'focus', inputs: [], source }],
        behaviors: [
          {
            binding: { id: 'leafStyle', name: 'leafStyle', type: 'tokens', source: styleSpan },
            phase: 'pure',
            params: [],
            dependencies: [],
            body: [{ kind: 'return', value: litTokens(['chip']), source: styleSpan }],
          },
          pure('leafText', 'text', litText('ok')),
        ],
        tasks: [],
        created: [],
        projections: [],
        actions: [],
        view: {
          kind: 'element',
          tag: 'span',
          style: 'leafStyle',
          source: styleSpan,
          children: [{ kind: 'text', value: 'leafText', source }],
        },
      },
    ],
  };
}

function findRustfmt() {
  for (const bin of ['rustfmt', path.join(os.homedir(), '.cargo', 'bin', 'rustfmt')]) {
    if (spawnSync(bin, ['--version'], { encoding: 'utf8' }).status === 0) return bin;
  }
  return undefined;
}

test('multi-body keyed child composition lowers natively', async (t) => {
  const { analyzeComponent } = await import('@proto.ui/compiler/middle');
  const { emitGpui } = await import('@proto.ui/compiler/targets/gpui');
  const { supportsRustModule } = await import('../src/emit/rust-local.ts');
  const { MANIFEST } = await import('./golden/manifest.mjs');

  // 1. Corpus multi-body golden Panel-8f6f8a7f lowers natively.
  const panelEntry = MANIFEST.find((e) => e.id === 'virtual/producer/Panel-8f6f8a7f');
  const panelIr = (await nativeBoxProgram(panelEntry)).component;
  assert.equal(supportsRustModule(analyzeComponent(panelIr, 'gpui')), true);
  const panelRust = emitGpui(panelIr);
  assert.ok(panelRust.startsWith('#[allow(\n'));
  assert.ok(panelRust.includes('pub struct Panel {'));
  assert.ok(panelRust.includes('pub struct Inner {'));
  assert.ok(
    panelRust.includes('node = node.children(self.child_0.as_ref().map(|(_, c)| c.clone()));')
  );
  assert.ok(panelRust.includes('if moved {\n                self.__pui_children(cx);'));

  // 2. Dynamic multi-child pair with conflict check, prop forwarding, and interactive leaf.
  const pairIr = keyedPairUnit();
  assert.equal(supportsRustModule(analyzeComponent(pairIr, 'gpui')), true);
  const pairRust = emitGpui(pairIr);
  assert.ok(pairRust.startsWith('#[allow(\n'));
  assert.ok(pairRust.includes('pub struct ChildKeyConflict {'));
  assert.ok(pairRust.includes('impl g::EventEmitter<ChildKeyConflict> for KeyedPair {}'));
  assert.ok(pairRust.includes('keys.iter().take(i).any(|e| e.0 == k)'));
  assert.ok(pairRust.includes('let mut prev_1 = [self.child_0.take(), self.child_1.take()];'));
  assert.ok(pairRust.includes('note: (&self.props.note).clone(),'));
  assert.ok(
    !pairRust.includes('note: Some('),
    'presence prop is forwarded directly without double Some'
  );
  assert.ok(pairRust.includes('tone: String::from(self.props.tone.as_str()),'));
  assert.ok(pairRust.includes('note: None,'));
  assert.ok(pairRust.includes('step: 1.0,'));
  assert.ok(pairRust.includes('disabled: false,'));
  // Reactive parent calls __pui_children directly in __pui_refresh (not gated on `moved`).
  assert.match(
    pairRust,
    /fn __pui_refresh\(&mut self, moved: bool, cx: &mut Cx<Self>\) \{\s*if self\.retired \{\s*return;\s*\}\s*self\.__pui_children\(cx\);\s*\}/
  );
  // Leaf retirement guards across unit action, value action, queued submit, press, and set_props.
  assert.ok(pairRust.includes('!self.owner.retired'));
  assert.ok(
    pairRust.includes('if self.owner.retired {\n                return p::ValueOutcome::Disposed;')
  );
  assert.ok(
    pairRust.includes('if self.retired {\n                return ActionOutcome::Disposed;')
  );
  assert.ok(
    pairRust.includes('if self.retired {\n                return p::ValueCompletion::Disposed;')
  );
  assert.ok(pairRust.includes('reply.complete(p::ValueCompletion::Disposed);'));
  assert.ok(pairRust.includes('if view.retired || view.props.disabled {'));
  assert.ok(pairRust.includes('!view.retired'));

  // 3. 3-level nested styled tree propagates reqStyle from grandchild up to Root.
  const styledIr = nestedStyledTree();
  assert.equal(supportsRustModule(analyzeComponent(styledIr, 'gpui')), true);
  const styledRust = emitGpui(styledIr);
  assert.ok(styledRust.startsWith('#[allow(\n'));
  assert.ok(styledRust.includes('pub type ContextScope = pc::Scope<ContextSlots>;'));
  const support = readFileSync(new URL('../support/gpui/src/lib.rs', import.meta.url), 'utf8');
  assert.ok(
    support.includes('pub type Token = Rc<dyn Fn(&str, &mut StyleRefinement)>;'),
    'the shared runtime owns the scope style resolver type'
  );
  assert.ok(support.includes('Rc::ptr_eq(a, b)'));
  assert.ok(support.includes('Rc::strong_count(&r) == 1'));
  assert.ok(support.includes('release_after_update(cx, r)'));
  assert.ok(styledRust.includes('self.scope.resolve_token.as_deref()'));
  assert.ok(styledRust.includes('focus_handle: cx.focus_handle(),'));
  // Every body (Root, Branch, Leaf) checks resolve_token in both mount and rebind -> 6 checks.
  assert.equal(
    styledRust.match(/if scope\.resolve_token\.is_none\(\)/g)?.length,
    6,
    'bottom-up reqStyle preflight runs in mount and rebind on Root, Branch, and StyledLeaf'
  );
  assert.ok(
    !styledRust.includes('resolve_token: Box<dyn Fn'),
    'scoped entities keep resolver in scope'
  );

  // 4. Child body named __pui_generated shifts generated module name cleanly.
  const colliding = nestedStyledTree();
  colliding.components[1].name = '__pui_generated';
  const collidingRust = emitGpui(colliding);
  assert.ok(collidingRust.includes('mod __pui_generated_ {'));
  assert.ok(collidingRust.includes('pub use self::__pui_generated_::*;'));

  // 5. rustfmt --edition 2021 --check stability on every emitted multi-body module.
  const rustfmt = findRustfmt();
  if (rustfmt) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'gpui-native-children-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const [name, code] of [
      ['panel', panelRust],
      ['pair', pairRust],
      ['styled', styledRust],
      ['colliding', collidingRust],
    ]) {
      const file = path.join(dir, `${name}.rs`);
      writeFileSync(file, code);
      const res = spawnSync(rustfmt, ['--edition', '2021', '--check', file], { encoding: 'utf8' });
      assert.equal(res.status, 0, `${name}.rs failed rustfmt --check:\n${res.stdout}${res.stderr}`);
    }
  }

  // 6. Stateful serialized multi-body parent now lowers natively via PublicationQueue.
  const reentrantParent = keyedPairUnit();
  reentrantParent.fields.push({
    kind: 'state',
    binding: { id: 'st_flag', name: 'flag', type: 'bool', source },
    init: 'initFlag',
  });
  reentrantParent.behaviors.push(init('initFlag', 'bool', litBool(false)), {
    binding: { id: 'act_flip', name: 'flip', type: 'unit', source },
    phase: 'action',
    params: [],
    dependencies: ['st_flag'],
    body: [{ kind: 'set', target: 'st_flag', value: litBool(true), source }],
  });
  reentrantParent.actions.push({ name: 'flip', fn: 'act_flip' });
  assert.equal(supportsRustModule(analyzeComponent(reentrantParent, 'gpui')), true);
  assert.match(emitGpui(reentrantParent), /PublicationQueue/);

  // Negative controls: unsupported multi-body shapes fail closed with host-lowering diagnostics,
  // while context keys, created hooks, and unmounted hooks lower natively.
  const missingRequiredProp = keyedPairUnit();
  missingRequiredProp.view.children[0].props = missingRequiredProp.view.children[0].props.filter(
    (p) => p.name !== 'label'
  );
  assert.equal(supportsRustModule(analyzeComponent(missingRequiredProp, 'gpui')), false);
  assert.throws(
    () => emitGpui(missingRequiredProp),
    (err) => err?.code === 'host-lowering' && /does not lower this component/.test(err.message)
  );

  const withContextKey = keyedPairUnit();
  withContextKey.keys.push({
    binding: { id: 'ctx_k', name: 'k', type: 'text', source },
    debugName: 'k',
    exportName: 'K',
  });
  assert.equal(supportsRustModule(analyzeComponent(withContextKey, 'gpui')), true);
  assert.match(emitGpui(withContextKey), /pub const K:/);

  const withCreated = keyedPairUnit();
  withCreated.behaviors.push({
    binding: { id: 'created_fn', name: 'onCreated', type: 'unit', source },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [],
  });
  withCreated.created.push('created_fn');
  assert.equal(supportsRustModule(analyzeComponent(withCreated, 'gpui')), true);
  assert.match(emitGpui(withCreated), /weak\.upgrade\(\)/);

  const withUnmounted = keyedPairUnit();
  withUnmounted.behaviors.push({
    binding: { id: 'unmounted_fn', name: 'onUnmounted', type: 'unit', source },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [],
  });
  withUnmounted.unmounted = ['unmounted_fn'];
  assert.equal(supportsRustModule(analyzeComponent(withUnmounted, 'gpui')), true);
  const unmountedRust = emitGpui(withUnmounted);
  assert.ok(unmountedRust.startsWith('#[allow(\n'));
  assert.match(unmountedRust, /view_epoch/);
  assert.match(unmountedRust, /cleanup_pending/);
});
