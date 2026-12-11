import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { affectedObservers, analyzeComponent } from '@proto.ui/compiler/middle';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { emitters } from './fixtures/input-consumer.mjs';

const fixture = new URL('./fixtures/authoring-ownership/owner.proto.ts.txt', import.meta.url);
const authored = authoredSource(fixture, 'OwnershipButton');
assert.equal(authored.status, 'produced', JSON.stringify(authored.diagnostics));
const ir = authored.component;
const file = fileURLToPath(fixture);
const source = readFileSync(file, 'utf8');
const project = fileURLToPath(new URL('tsconfig.json', fixture));
function fromSource(text) {
  const program = createProtoProgram({
    rootNames: [file],
    project,
    sourceOverrides: { [file]: text },
  });
  return produceComponentIR(program, { fileName: file, publicName: 'Changed' });
}

test('authored registration and IR validation preserve values, instances, action signatures, and policies', () => {
  assert.doesNotThrow(() => validateComponent(JSON.parse(JSON.stringify(ir))));
  assert.equal(ir.version, 6);
  assert.equal(ir.observers.length, 5);
  assert.equal(ir.unmounted.length, 2);
  const fixed = fromSource(
    source.replace(", controlMode: 'dynamic'", '').replace('request, active);', 'request);')
  );
  assert.equal(fixed.status, 'produced', JSON.stringify(fixed.diagnostics));
  assert.equal(fixed.component.props[0].controlMode, 'fixed-instance');
  for (const [before, after] of [
    ['[left, right], pair', '[], pair'],
    ['[left, right], pair', 'left, publish'],
    ['[left, right], pair', 'request, pair'],
    ['request, active);', 'request, left);'],
    ["controlMode: 'dynamic'", "controlMode: 'fixed-instance'"],
  ])
    assert.equal(fromSource(source.replace(before, after)).status, 'unavailable', after);
  for (const [code, mutate] of [
    [
      'ir-shape',
      (c) => {
        c.observers[0].watched = [];
      },
    ],
    [
      'invalid-phase',
      (c) => {
        c.observers[0].watched = [c.observers[0].fn];
      },
    ],
    [
      'wrong-arity',
      (c) => {
        c.unmounted = [c.actions.find((a) => a.name === 'publish').fn];
      },
    ],
    [
      'unknown-binding',
      (c) => {
        c.observers[0].fn = 'foreign';
      },
    ],
    [
      'type-mismatch',
      (c) => {
        c.controlled[0].local = c.fields.find((f) => f.binding.name === 'left').binding.id;
      },
    ],
    [
      'ir-shape',
      (c) => {
        c.props[0].controlMode = 'fixed-instance';
      },
    ],
    [
      'ir-shape',
      (c) => {
        c.props[1].controlMode = 'dynamic';
      },
    ],
  ]) {
    const copy = structuredClone(ir);
    mutate(copy);
    assert.throws(() => validateComponent(copy), { code });
  }
});

test('observer comparisons enter only matching publication points and default fixed ownership omits handoff code', () => {
  const plan = analyzeComponent(ir, 'react');
  const observers = plan.bodies.get(ir.id).observers;
  const field = (name) => ir.fields.find((f) => f.binding.name === name).binding.id;
  assert.deepEqual(affectedObservers(observers, [field('pressed')]), []);
  assert.deepEqual(
    affectedObservers(observers, [field('left'), field('right')]).map((o) => o.fn),
    ir.observers.slice(0, 2).map((o) => o.fn)
  );
  const legacy = structuredClone(ir);
  delete legacy.props[0].controlMode;
  delete legacy.controlled[0].local;
  delete legacy.observers;
  delete legacy.unmounted;
  delete legacy.connections;
  assert.equal(analyzeComponent(legacy, 'gpui').ir.props[0].controlMode, 'fixed-instance');
  for (const emit of Object.values(emitters)) {
    const output = emit(legacy);
    assert.match(output, /useFixedInputs|check\w*Fixed/);
    assert.doesNotMatch(
      output,
      /\b(?:observeCallback|previousInputs|bindInputView|bindViewEpoch|useInputPublication|watch|\$watch)\b/
    );
    const listenerOnly = emit({ ...legacy, connections: ir.connections });
    assert.match(listenerOnly, /\bbindInputView\b/);
    assert.doesNotMatch(listenerOnly, /\b(?:bindViewEpoch|dispatchViewCleanup)\b/);
  }
});

test('GPUI rejects unimplemented teardown and observers while retaining dynamic input lowering', () => {
  const teardown = ir.behaviors.find((behavior) => behavior.binding.id === ir.unmounted[0]);
  const rejected = (input, source, binding) =>
    assert.throws(
      () => emitGpui(input),
      (error) => {
        assert.equal(error.code, 'host-lowering');
        assert.equal(error.category, 'backend-missing');
        assert.deepEqual(error.source, source);
        assert.ok(error.bindings.includes(ir.id));
        if (binding) assert.ok(error.bindings.includes(binding));
        return true;
      }
    );
  rejected(ir, teardown.binding.source, teardown.binding.id);
  rejected({ ...ir, unmounted: [] }, ir.observers[0].source, ir.observers[0].fn);
  const supported = { ...ir, unmounted: [], observers: [] };
  delete supported.connections;
  const rust = emitGpui(supported);
  assert.match(rust, /was_present/);
  const bad = structuredClone(supported);
  bad.capabilities.push({ kind: 'preferences', inputs: [], source: ir.source });
  assert.throws(
    () => emitGpui(bad),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.equal(error.source.file, ir.source.file);
      assert.deepEqual(error.bindings, [ir.id]);
      return true;
    }
  );
});
