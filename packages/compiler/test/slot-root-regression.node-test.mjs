import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';

const source = { file: 'slot-root-regression.proto.ts', start: 0, end: 1 };
const bind = (id, type, name = id) => ({ id, name, type, source });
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

// A projection needs an owner, and a root slot has no element to hold one.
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
      read('projectedLabel', 'text', [], ref('prop', 'label')),
    ],
    projections: [{ ...bind('projectedLabel', 'text'), fn: 'projectedLabel' }],
    view: {
      kind: 'slot',
      source,
      children: [{ kind: 'text', value: 'labelText', source }],
    },
  };
}

test('only a target whose slot root can own a view admits a projection there', () => {
  const ir = slotRootComponent();
  for (const [target, admitted] of [
    ['react', false],
    ['vue3', true],
    ['vue2', true],
    ['web-components', true],
  ])
    assert.equal(localModuleBlocker(analyzeComponent(ir, target)) === undefined, admitted, target);
});
