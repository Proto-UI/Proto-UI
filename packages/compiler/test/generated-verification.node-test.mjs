import assert from 'node:assert/strict';
import test from 'node:test';
import { ComponentIRDiagnostic, validateComponent } from '@proto.ui/compiler/targets/validate';
import { authoredSource } from './fixtures/authoring-source.mjs';

test('authored examples verify cleanly under validateComponent with accurate extern reachability', () => {
  const examples = [
    ['readonly-badge.proto.ts.txt', 'AuthoringBadge', 'default', []],
    ['controlled-toggle.proto.ts.txt', 'ControlledToggle', 'default', []],
    ['context-owned-async-tabs.proto.ts.txt', 'AuthoringTabs', 'default', ['authoring.load-tab']],
    [
      'context-owned-async-tabs.proto.ts.txt',
      'AsyncTabPanel',
      'AsyncTabPanel',
      ['authoring.load-tab'],
    ],
  ];
  for (const [file, name, exportName, expectedExterns] of examples) {
    const result = authoredSource(file, name, exportName);
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const reached = validateComponent(result.component);
    assert.deepEqual(
      reached.map((r) => r.extern.name),
      expectedExterns,
      file
    );
  }
});

test('validateComponent rejects unknown bindings, invalid phases, wrong arity, and empty collections', () => {
  const base = authoredSource(
    'controlled-toggle.proto.ts.txt',
    'ControlledToggle',
    'default'
  ).component;
  const corrupt = (mutate, code) => {
    const copy = structuredClone(base);
    mutate(copy);
    assert.throws(
      () => validateComponent(copy),
      (err) => {
        assert.ok(err instanceof ComponentIRDiagnostic);
        assert.equal(err.code, code, err.message);
        return true;
      }
    );
  };

  corrupt((ir) => {
    ir.connections = [];
  }, 'ir-shape');
  corrupt((ir) => {
    ir.unmounted = ['missing_action'];
  }, 'unknown-binding');
  corrupt((ir) => {
    const pureFn = ir.behaviors.find((b) => b.phase === 'pure');
    ir.unmounted = [pureFn.binding.id];
  }, 'invalid-phase');
  corrupt((ir) => {
    ir.observers = [
      {
        watched: [ir.behaviors.find((b) => b.phase === 'pure').binding.id],
        fn: ir.behaviors.find((b) => b.phase === 'action').binding.id,
        source: ir.source,
      },
    ];
    const fn = ir.behaviors.find((b) => b.binding.id === ir.observers[0].fn);
    fn.params = [{ id: 'extra', name: 'extra', type: 'text', source: ir.source }];
  }, 'wrong-arity');
  corrupt((ir) => {
    const tabs = authoredSource(
      'context-owned-async-tabs.proto.ts.txt',
      'AsyncTabPanel',
      'AsyncTabPanel'
    ).component;
    Object.assign(ir, structuredClone(tabs));
    const aw = ir.behaviors.flatMap((b) => b.body).find((s) => s.kind === 'await');
    if (aw) aw.extern = 'unknown_ext';
    else
      ir.externs = [
        {
          intrinsic: 'bogus',
          binding: { id: 'x', name: 'x', type: 'unit', source: ir.source },
          name: 'x',
          params: [],
          effect: 'after-state-commit',
          lifetime: 'task',
          async: true,
          targets: ['react'],
        },
      ];
  }, ir_extern_code(base));
});

function ir_extern_code(base) {
  const tabs = authoredSource(
    'context-owned-async-tabs.proto.ts.txt',
    'AsyncTabPanel',
    'AsyncTabPanel'
  ).component;
  const hasAwait = tabs.behaviors.flatMap((b) => b.body).some((s) => s.kind === 'await');
  return hasAwait ? 'unknown-binding' : 'ir-shape';
}

test('validateComponent enforces controlled-prop and capability invariants with exact diagnostic codes', () => {
  const traits = authoredSource(
    new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url),
    'Toggle',
    'Toggle'
  ).component;
  const check = (mutate, code) => {
    const copy = structuredClone(traits);
    mutate(copy);
    assert.throws(
      () => validateComponent(copy),
      (err) => {
        assert.ok(err instanceof ComponentIRDiagnostic);
        assert.equal(err.code, code, err.message);
        return true;
      }
    );
  };

  check((ir) => {
    ir.controlled[0].prop = 'missing_prop';
  }, 'unknown-binding');
  check((ir) => {
    ir.controlled[0].signal = 'missing_sig';
  }, 'unknown-binding');
  check((ir) => {
    const st = ir.fields.find((f) => f.binding.id === ir.controlled[0].local);
    st.binding.type = 'text';
  }, 'type-mismatch');
  check((ir) => {
    delete ir.controlled[0].local;
  }, 'ir-shape');
  check((ir) => {
    ir.capabilities.push({ kind: 'nonexistent', inputs: [], source: ir.source });
  }, 'ir-shape');
  check((ir) => {
    ir.capabilities.push({ kind: 'focus', inputs: [], source: ir.source });
    ir.capabilities.push({ kind: 'focus', inputs: [], source: ir.source });
  }, 'ir-shape');
  check((ir) => {
    ir.capabilities.push({
      kind: 'focusScope',
      inputs: [],
      policies: { entry: 'invalid' },
      source: ir.source,
    });
  }, 'ir-shape');
});
