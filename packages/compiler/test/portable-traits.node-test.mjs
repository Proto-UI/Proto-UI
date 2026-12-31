import { withLabelPair } from './fixtures/authoring-anatomy/label-pair.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { authoredHostBinding, authoredSource } from './fixtures/authoring-source.mjs';

const source = new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url);
test('标签配对保留角色信息，拒绝错误声明及伪造的角色', () => {
  const entry = new URL('./fixtures/authoring-anatomy/selector.proto.ts.txt', import.meta.url);
  const compile = (transform) =>
    authoredSource(entry, 'Selector', 'default', (text) => transform(withLabelPair(text)));
  const result = compile((text) => text);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = structuredClone(result.component);
  validateComponent(ir);
  const pair = (name) =>
    ir.components.find((c) => c.name === name).capabilities.find((c) => c.kind === 'control-label')
      .meta.pair;
  assert.deepEqual(pair('Choice'), {
    family: ir.families[0].id,
    labelRole: 'indicator',
    targetRole: 'choice',
  });
  assert.deepEqual(pair('Indicator'), pair('Choice'));
  const freezePair = (text) => {
    const frozen = text.replace(
      /const pair = (\{[^;]+\} as const);/,
      'const pair = Object.freeze($1);'
    );
    assert.notEqual(frozen, text);
    return frozen;
  };
  const frozen = compile(freezePair);
  assert.equal(frozen.status, 'produced', JSON.stringify(frozen.diagnostics));
  validateComponent(frozen.component);
  for (const name of ['Choice', 'Indicator']) {
    const part = frozen.component.components.find((component) => component.name === name);
    assert.deepEqual(
      part.capabilities.find((cap) => cap.kind === 'control-label').meta.pair,
      pair(name)
    );
  }
  const invalid = compile((text) =>
    freezePair(text).replace("targetRole: 'choice'", "targetRole: 'missing'")
  );
  assert.equal(invalid.status, 'unavailable');
  const lateFreeze = compile((text) =>
    text.replace('const selection =', 'Object.freeze(pair); const selection =')
  );
  assert.equal(lateFreeze.status, 'unavailable');
  assert.match(lateFreeze.diagnostics[0].message, /changes data/);
  for (const role of ['indicator', 'root', 'missing']) {
    const bad = compile((text) => text.replace("targetRole: 'choice'", `targetRole: '${role}'`));
    assert.equal(bad.status, 'unavailable');
    pair('Choice').targetRole = role;
    assert.throws(() => validateComponent(ir), /anatomy pair/);
  }
});

function controls() {
  const result = authoredSource(source, 'TraitControls');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return JSON.parse(JSON.stringify(result.component));
}

test('同一 Hook 经别名和组合只展开一次，焦点和有序规则引用同一实例', () => {
  const authored = controls();
  validateComponent(authored);
  const ir = analyzeComponent(authored, 'react').ir;
  const toggle = ir.components.find((body) => body.name === 'Toggle');
  const button = ir.components.find((body) => body.name === 'Button');
  const capOf = (body, kind) => body.capabilities.find((c) => c.kind === kind);
  const focus = capOf(toggle, 'focus');
  const buttonFocus = capOf(button, 'focus');
  const focusFields = (body) =>
    body.behaviors
      .find((fn) => fn.binding.id === capOf(body, 'focus').meta.publish)
      .body.filter((statement) => statement.kind === 'set')
      .map((statement) => statement.target);
  const [toggleFocused, toggleFocusVisible] = focusFields(toggle);
  const [buttonFocused] = focusFields(button);
  assert.notStrictEqual(focus, buttonFocus);
  assert.deepEqual(focus.source, buttonFocus.source);
  assert.equal(focus.meta.command, 'focusSelf');
  assert.deepEqual(
    toggle.fields.map((f) => f.binding.name),
    ['focused', 'focusVisible', 'active', 'pressed', 'ended']
  );
  assert.deepEqual(
    toggle.fields.slice(0, 2).map((f) => f.binding.id),
    [toggleFocused, toggleFocusVisible]
  );
  const behavior = (id) => toggle.behaviors.find((fn) => fn.binding.id === id);
  const rules = toggle.capabilities.filter((c) => c.kind === 'style-rule');
  assert.deepEqual(
    rules.map((r) => behavior(r.inputs.find((i) => i.name === 'when').fn).dependencies),
    [[toggleFocused], [toggleFocusVisible], [toggle.controlled[0].local]]
  );
  assert.deepEqual(
    rules.map(
      (r) => behavior(r.inputs.find((i) => i.name === 'style').fn).body[0].value.value.values
    ),
    [
      ['bg-blue-500', 'focused'],
      ['bg-green-500', 'visible'],
      ['bg-red-500', 'active'],
    ]
  );
  const accessible = capOf(toggle, 'accessible');
  const controlLabel = capOf(toggle, 'control-label');
  assert.equal(accessible.callback, controlLabel.callback);
  assert.equal(accessible.callback, toggle.connections.find((c) => c.event === 'press.commit').fn);
  for (const [code, modify, site] of [
    [
      'unknown-binding',
      (body, other) => {
        const pub = body.behaviors.find(
          (fn) => fn.binding.id === capOf(body, 'focus').meta.publish
        );
        pub.body[0].target = other.fields.at(-1).binding.id;
      },
      'focus',
    ],
    [
      'wrong-arity',
      (body) => {
        capOf(body, 'focus').meta.publish = capOf(body, 'accessible').callback;
      },
      'focus',
    ],
    [
      'illegal-effect',
      (body) => {
        const pub = body.behaviors.find(
          (fn) => fn.binding.id === capOf(body, 'focus').meta.publish
        );
        pub.body[1].target = pub.body[0].target;
      },
      'focus',
    ],
    [
      'type-mismatch',
      (body) => {
        const r = body.capabilities.find((c) => c.kind === 'style-rule');
        r.inputs.find((i) => i.name === 'when').fn = r.inputs.find((i) => i.name === 'style').fn;
      },
      'rule',
    ],
  ]) {
    const copy = structuredClone(ir);
    const body = copy.components.find((c) => c.id === toggle.id);
    modify(
      body,
      copy.components.find((c) => c.name === 'Button')
    );
    assert.throws(
      () => validateComponent(copy, { realized: true }),
      (err) => {
        assert.equal(err.code, code);
        assert.deepEqual(err.source, site === 'focus' ? focus.source : rules[0].source);
        assert.ok(err.bindings.includes(toggle.id));
        return true;
      }
    );
  }
});

test('同一 Trigger 的第二个直接子 Trigger 产生可定位的源码诊断', () => {
  const result = authoredSource(source, 'Branched', 'Branched');
  assert.equal(result.status, 'unavailable');
  const [diagnostic] = result.diagnostics;
  assert.equal(diagnostic.code, 'trigger-branch');
  assert.equal(diagnostic.category, 'source-invalid');
  const line = readFileSync(source, 'utf8').split('\n')[diagnostic.location.line - 1];
  assert.match(
    line.slice(diagnostic.location.column - 1),
    /^view\.child\(Toggle, \{ key: 'second'/
  );
});

test('GPUI rejects a trigger that composes a trigger at its source, and lowers a single one', () => {
  const nativeSource = new URL(
    './fixtures/authoring-native-traits/traits.proto.ts.txt',
    import.meta.url
  );
  const single = authoredSource(nativeSource, 'NativeTrigger', 'NativeTrigger').component;
  assert.deepEqual(
    single.capabilities.map((cap) => cap.kind),
    ['trigger']
  );
  assert.ok(emitGpui(single).length > 0);
  const composed = controls();
  const outer = composed.components.find((body) => body.name === 'Button');
  assert.throws(
    () => emitGpui(composed),
    (error) => {
      assert.equal(error.code, 'host-lowering', error.message);
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(
        error.source,
        outer.capabilities.find((cap) => cap.kind === 'trigger').source
      );
      assert.equal(error.bindings[0], outer.id);
      return true;
    }
  );
});

test('GPUI rejects input that it would route to the wrong place, at its source', () => {
  const connection = (body) => body.connections[0].source;
  for (const [name, code, message, source] of [
    [
      'DeepTrigger',
      'host-lowering',
      /composes a trigger/,
      (body) => body.capabilities.find((cap) => cap.kind === 'trigger').source,
    ],
    ['KeyThief', 'host-lowering', /composes something that can, must be focusable/, connection],
    ['CancelResponse', 'host-lowering', /press\.cancel has no default/, connection],
    ['Dial', 'host-name', /DialActions/, undefined],
  ]) {
    const { status, component, diagnostics } = authoredHostBinding(name);
    assert.equal(status, 'produced', JSON.stringify(diagnostics));
    assert.throws(
      () => emitGpui(component),
      (error) => {
        assert.equal(error.code, code, error.message);
        assert.match(error.message, message);
        if (source) assert.deepEqual(error.source, source(component));
        return true;
      }
    );
  }
});

test('native hosts reject a control label whose text or press the target cannot take over', () => {
  const nativeSource = new URL(
    './fixtures/authoring-native-traits/traits.proto.ts.txt',
    import.meta.url
  );
  const label = (edit) => {
    const { component } = authoredSource(nativeSource, 'NativeControlLabel', 'NativeControlLabel');
    const ir = structuredClone(component);
    edit?.(ir.view, ir.view.source, ir);
    return ir;
  };
  const button = (view, source) =>
    view.children.push({ kind: 'element', tag: 'button', source, children: [...view.children] });
  const slot = (view, source) => view.children.push({ kind: 'slot', source });
  const pressed = (view) => (view.tag = 'button');
  const activated = (view, source, ir) => {
    ir.behaviors.push({
      binding: { id: 'activate', name: 'activate', type: 'unit', source },
      phase: 'action',
      params: [],
      dependencies: [],
      body: [{ kind: 'return', source }],
    });
    ir.capabilities.push({ kind: 'accessible', inputs: [], callback: 'activate', source });
  };
  const heading = (view, source, ir) =>
    ir.capabilities.push({ kind: 'accessible', inputs: [], meta: { role: 'heading' }, source });
  for (const [target, emit] of [
    ['GPUI', emitGpui],
    ['Flutter', emitFlutter],
  ]) {
    assert.doesNotThrow(() => emit(label()), target);
    for (const [edit, message] of [
      [
        slot,
        target === 'GPUI' && /a naming control label must render all of its own text; this slot/,
      ],
      [pressed, /an activating control label cannot also contain press input/],
      [activated, /an activating control label cannot also contain press input/],
      // Flutter's gesture arena already gives a nested press to the nested button alone.
      [button, target === 'GPUI' && /an activating control label cannot also contain press input/],
    ]) {
      if (!message) assert.doesNotThrow(() => emit(label(edit)), target);
      else
        assert.throws(
          () => emit(label(edit)),
          (error) => error.code === 'host-lowering' && message.test(error.message),
          `${target} ${message}`
        );
    }
  }
  // AccessKit reads the text of a label from its value, and of any other role from its name.
  assert.match(emitGpui(label()), /role\(g::Role::Label\)[^]*aria_value\(label_text/);
  assert.match(emitGpui(label(heading)), /role\(g::Role::Heading\)[^]*aria_label\(label_text/);
});

test('GPUI 保留原生焦点句柄与常量样式规则的独立支持范围', () => {
  const unit = authoredSource(source, 'Toggle', 'Toggle').component;
  const label = authoredSource(source, 'Label', 'Label').component;
  // A bare native focus handle and a constant rule have no unimplemented publisher,
  // callback or lifecycle contract. Keep that admitted slice independently covered.
  const supported = structuredClone(label);
  const rule = unit.capabilities.find((cap) => cap.kind === 'style-rule');
  const style = unit.behaviors.find(
    (behavior) => behavior.binding.id === rule.inputs.find((input) => input.name === 'style').fn
  );
  const when = {
    binding: { id: 'nativeRule', name: 'nativeRule', type: 'bool', source: rule.source },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'return',
        value: { kind: 'lit', value: { kind: 'bool', value: true } },
        source: rule.source,
      },
    ],
  };
  supported.behaviors.push(style, when);
  supported.capabilities = [
    { kind: 'focus', inputs: [], source: rule.source },
    {
      ...rule,
      inputs: rule.inputs.map((input) =>
        input.name === 'when' ? { ...input, fn: when.binding.id } : input
      ),
    },
  ];
  const rust = emitGpui(supported);
  assert.match(rust, /bg-blue-500/);
  assert.match(rust, /track_focus/);
});
