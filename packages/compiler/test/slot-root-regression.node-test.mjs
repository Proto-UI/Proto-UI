import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';

const source = { file: 'slot-root-regression.proto.ts', start: 0, end: 1 };
const bind = (id, type, name = id) => ({ id, name, type, source });
const litText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const litBool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const ref = (kind, id) => ({ kind, id });
const ret = (value) => ({ kind: 'return', value, source });
const beh = (id, type, phase, dependencies, body, params = []) => ({
  binding: bind(id, type),
  phase,
  dependencies,
  body,
  params,
});
const read = (id, type, dependencies, value, phase = 'pure') =>
  beh(id, type, phase, dependencies, [ret(value)]);

const emptyBase = {
  version: 6,
  source,
  props: [],
  consumes: [],
  provides: [],
  fields: [],
  signals: [],
  capabilities: [],
  tasks: [],
  created: [],
  projections: [],
  actions: [],
  types: [],
  keys: [],
  externs: [],
  components: [],
};

// Component with a SLOT view that has PROJECTIONS - this disqualifies it from restrictedSlotRoot
// but it would still qualify for admittedSlotRoot if slotRoot were true
function slotRootComponent() {
  return {
    ...emptyBase,
    id: 'slot-root-component',
    name: 'SlotRootComponent',
    props: [{ ...bind('label', 'text'), default: { kind: 'text', value: 'default' } }],
    fields: [],
    signals: [],
    behaviors: [
      read('labelText', 'text', ['label'], ref('prop', 'label')),
      read('projectedLabel', 'text', [], ref('prop', 'label')), // Pure function for projection
    ],
    // Add a projection - this disqualifies from restrictedSlotRoot but NOT from admittedSlotRoot
    // The projection needs a `fn` field pointing to a pure behavior
    projections: [{ ...bind('projectedLabel', 'text'), fn: 'projectedLabel' }],
    view: {
      kind: 'slot',
      source,
      children: [{ kind: 'text', value: 'labelText', source }],
    },
  };
}

test('slotRoot is NOT enabled by keyedChildren alone', () => {
  const ir = slotRootComponent();
  const unit = analyzeComponent(ir, 'react');

  // Without any options - should not admit (no keyedChildren, no slotRoot)
  assert.equal(supportsLocalModule(unit), false);

  // With keyedChildren: true ONLY - should NOT admit because slotRoot defaults to false
  // This is the regression test for #2753: keyedChildren should not implicitly enable slotRoot
  assert.equal(supportsLocalModule(unit, { keyedChildren: true }), false);

  // With explicit slotRoot: true - SHOULD admit (via admittedSlotRoot path)
  assert.equal(supportsLocalModule(unit, { keyedChildren: true, slotRoot: true }), true);

  // With slotRoot: false explicitly - should NOT admit
  assert.equal(supportsLocalModule(unit, { keyedChildren: true, slotRoot: false }), false);
});

test('slotRoot requires explicit opt-in, not implied by keyedChildren', () => {
  const ir = slotRootComponent();
  const unit = analyzeComponent(ir, 'react');

  // Test the exact scenario from #2753: React opts into keyedChildren for native binding
  // but does NOT opt into slotRoot - slotRoot should remain false
  const reactNativeOptions = { keyedChildren: true, elementActivate: false };
  assert.equal(supportsLocalModule(unit, reactNativeOptions), false);

  // Only when explicitly opting into slotRoot should it work
  const withSlotRoot = { keyedChildren: true, slotRoot: true };
  assert.equal(supportsLocalModule(unit, withSlotRoot), true);
});
