import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { authoredSource } from './fixtures/authoring-source.mjs';

const source = new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url);
function controls() {
  const result = authoredSource(source, 'TraitControls');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return JSON.parse(JSON.stringify(result.component));
}

test('同一 Hook 经别名和组合只展开一次，焦点和有序规则引用同一实例', () => {
  const ir = controls();
  validateComponent(ir);
  const toggle = ir.components.find((body) => body.name === 'Toggle');
  const button = ir.components.find((body) => body.name === 'Button');
  const focus = toggle.traits.focus;
  assert.notEqual(focus.focused, button.traits.focus.focused);
  assert.deepEqual(focus.source, button.traits.focus.source);
  assert.equal(focus.command, 'focusSelf');
  assert.deepEqual(
    toggle.fields.map((f) => f.binding.name),
    ['focused', 'focusVisible', 'active', 'pressed', 'ended']
  );
  assert.deepEqual(
    toggle.fields.slice(0, 2).map((f) => f.binding.id),
    [focus.focused, focus.focusVisible]
  );
  const behavior = (id) => toggle.behaviors.find((fn) => fn.binding.id === id);
  assert.deepEqual(
    toggle.rules.map((r) => behavior(r.when).dependencies),
    [[focus.focused], [focus.focusVisible], [toggle.controlled[0].local]]
  );
  assert.deepEqual(
    toggle.rules.map((r) => behavior(r.style).blocks[0].end.value.values),
    [
      ['bg-blue-500', 'focused'],
      ['bg-green-500', 'visible'],
      ['bg-red-500', 'active'],
    ]
  );
  assert.equal(toggle.traits.accessible.activate, toggle.traits.controlLabel.activate);
  assert.equal(
    toggle.traits.accessible.activate,
    toggle.connections.find((c) => c.event === 'press.commit').fn
  );
  for (const [code, modify, site] of [
    [
      'unknown-binding',
      (body, other) => {
        body.traits.focus.focused = other.fields[0].binding.id;
      },
      'focus',
    ],
    [
      'wrong-arity',
      (body) => {
        body.traits.focus.publish = body.traits.accessible.activate;
      },
      'focus',
    ],
    [
      'illegal-effect',
      (body) => {
        const publish = body.behaviors.find((fn) => fn.binding.id === body.traits.focus.publish);
        const writes = publish.blocks[0].instructions;
        writes[1].value = writes[0].value;
      },
      'focus',
    ],
    [
      'type-mismatch',
      (body) => {
        body.rules[0].when = body.rules[0].style;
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
      () => validateComponent(copy),
      (err) => {
        assert.equal(err.code, code);
        assert.deepEqual(err.source, site === 'focus' ? focus.source : toggle.rules[0].source);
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

test('GPUI 从实际 wire 逐项拒绝未实现的原生能力并保留声明位置', async () => {
  const unit = authoredSource(source, 'Toggle', 'Toggle').component;
  const options = { generator: process.env.PROTO_UI_GPUI_GENERATOR };
  const check = (ir, at, capability) =>
    assert.rejects(emitGpui(ir, options), (error) => {
      assert.equal(error.code, 'host-lowering', error.message);
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, at);
      assert.equal(error.bindings[0], ir.id);
      assert.ok(error.message.includes(capability), error.message);
      return true;
    });
  await check(unit, unit.traits.focus.source, 'focus observation');
  for (const [key, capability] of [
    ['focus', 'focus observation'],
    ['accessible', 'accessibility projection'],
    ['trigger', 'trigger group'],
    ['controlLabel', 'control label association'],
    ['rules', 'ordered style rules'],
  ]) {
    const ir = structuredClone(unit);
    if (key === 'rules') delete ir.traits;
    else {
      ir.traits = { [key]: ir.traits[key] };
      delete ir.rules;
    }
    await check(ir, key === 'rules' ? ir.rules[0].source : ir.traits[key].source, capability);
  }
  const label = authoredSource(source, 'Label', 'Label').component;
  await check(label, label.traits.controlLabel.source, 'control label association');
});
