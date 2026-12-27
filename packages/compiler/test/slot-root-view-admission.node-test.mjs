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
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' }, source },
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

// A projection belongs to the explicit carrier; a slot is only its template content.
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
    view: { kind: 'slot', source },
  };
}

test('an explicit surface owns projections independently of a slot template on every DOM target', () => {
  const ir = slotRootComponent();
  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    const unit = analyzeComponent(ir, target);
    assert.equal(localModuleBlocker(unit), undefined, target);
    assert.equal(unit.bodies.get(ir.id).resolvedRootSurface.owner, 'root-surface');
  }
});
