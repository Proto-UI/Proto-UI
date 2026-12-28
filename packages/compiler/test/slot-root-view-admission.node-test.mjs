import { numberBits } from '../src/ir.ts';
import { PartParticipant } from '@proto.ui/compiler/support/anatomy';
import { bindOwnerEpoch } from '@proto.ui/compiler/support/elements';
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

test('逻辑所有者允许暴露投影，物理能力仍需真实目标', () => {
  const ir = slotRootComponent();
  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    assert.equal(localModuleBlocker(analyzeComponent(ir, target)), undefined, target);
    if (target === 'web-components') continue;
    for (const kind of ['focus', 'geometry', 'accessible']) {
      const revision = read('revision', 'number', [], {
        kind: 'lit',
        value: { kind: 'number', bits: numberBits(1) },
      });
      const projection = kind === 'accessible' ? { meta: { role: 'region' } } : {};
      const inputs = kind === 'geometry' ? [{ name: 'revision', fn: 'revision', source }] : [];
      const mixed = {
        ...ir,
        behaviors: [...ir.behaviors, revision],
        capabilities: [{ kind, inputs, source, ...projection }],
      };
      if (kind === 'geometry') {
        assert.throws(
          () => analyzeComponent(mixed, target),
          /Presentation capability requires element root/,
          target
        );
        continue;
      }
      assert.equal(
        localModuleBlocker(analyzeComponent(mixed, target)),
        `${kind} on a root that is not an element`,
        target
      );
    }
  }
});

test('逻辑根可订阅和查询，重复挂载不会让旧的 abort 撤销当前角色', async () => {
  const root = new PartParticipant('root', true);
  const domain = root.domain;
  const child = new PartParticipant('child', false);
  child.bind(domain);
  const trace = [];
  const off = domain.subscribe('root', (parts) => trace.push(parts.map((read) => read().value)));
  const first = new AbortController();
  const next = new AbortController();
  const cancelled = new AbortController();
  cancelled.abort();
  root.attach(null, cancelled.signal, { value: 0 });
  assert.deepEqual(child.partsOf('root'), []);
  root.attach(null, first.signal, { value: 1 });
  await Promise.resolve();
  const [lease] = child.partsOf('root');
  assert.equal(lease().value, 1);
  assert.equal(root.idOfSelf(), lease.id);
  assert.deepEqual(domain.surfacesOf('root'), []);
  root.attach(null, next.signal, { value: 2 });
  first.abort();
  assert.throws(lease, { code: 'disposed' });
  assert.equal(child.partsOf('root')[0]().value, 2);
  await Promise.resolve();
  next.abort();
  assert.deepEqual(child.partsOf('root'), []);
  await Promise.resolve();
  off();
  assert.deepEqual(trace, [[1], [2], []]);
});

test('逻辑生命周期在同步重入时先清理旧代，再激活新代', () => {
  const log = [];
  const bind = bindOwnerEpoch(
    (node, signal) => {
      assert.equal(node, null);
      log.push('mount');
      signal.addEventListener('abort', () => log.push('abort'));
    },
    () => {
      log.push('dispose');
      if (log.length === 3) bind(true);
    }
  );
  bind(true);
  bind(true);
  bind(null);
  bind(null);
  bind(null);
  assert.deepEqual(log, ['mount', 'abort', 'dispose', 'mount', 'abort', 'dispose']);
});
