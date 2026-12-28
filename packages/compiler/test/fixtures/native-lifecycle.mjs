import { lifecycleCounter } from './backend-programs.ts';
import assert from 'node:assert/strict';
import { authoredSource } from './authoring-source.mjs';

export function lifecycleProbe() {
  const source = new URL('./authoring-ownership/owner.proto.ts.txt', import.meta.url);
  const result = authoredSource(source, 'LifecycleProbe');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  delete ir.connections;
  const press = ir.behaviors.find((behavior) => behavior.binding.name === 'press');
  ir.actions.push({ name: 'press', fn: press.binding.id });
  ir.unmounted.push(
    ir.behaviors.find((behavior) => behavior.binding.name === 'levelChanged').binding.id
  );
  const created = { id: 'created', name: 'created', type: 'unit', source: ir.source };
  const births = { id: 'births', name: 'births', type: 'number', source: ir.source };
  ir.fields.push({ kind: 'state', binding: births, init: 'initial-births' });
  ir.behaviors.push(
    {
      binding: { ...births, id: 'initial-births' },
      phase: 'init',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'return',
          source: ir.source,
          value: { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } },
        },
      ],
    },
    {
      binding: { ...births, id: 'read-births' },
      phase: 'pure',
      params: [],
      dependencies: ['births'],
      body: [{ kind: 'return', source: ir.source, value: { kind: 'state', id: 'births' } }],
    }
  );
  ir.projections.push({ name: 'births', fn: 'read-births' });
  ir.behaviors.push({
    binding: created,
    phase: 'action',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'set',
        target: 'births',
        value: {
          kind: 'bin',
          op: 'add',
          left: { kind: 'state', id: 'births' },
          right: { kind: 'lit', value: { kind: 'number', bits: '3ff0000000000000' } },
        },
        source: ir.source,
      },
    ],
  });
  ir.created.push(created.id);
  return ir;
}

export function lifecycleTree() {
  const leaf = lifecycleProbe(),
    source = leaf.source;
  const bind = (id, type) => ({ id, name: id, type, source });
  const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
  return {
    version: 6,
    id: 'lifecycle-tree',
    name: 'LifecycleTree',
    source,
    types: leaf.types,
    keys: leaf.keys,
    externs: leaf.externs,
    components: [leaf],
    consumes: [],
    provides: [],
    props: [],
    capabilities: [],
    created: [],
    tasks: [],
    signals: [{ ...bind('parent-entry', 'text'), name: 'entry' }],
    fields: [{ kind: 'state', binding: bind('child-id', 'text'), init: 'initial-key' }],
    projections: [],
    actions: [{ name: 'replace', fn: 'replace-child' }],
    behaviors: [
      {
        binding: bind('initial-key', 'text'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [{ kind: 'return', value: text('A'), source }],
      },
      {
        binding: bind('child-key', 'text'),
        phase: 'pure',
        params: [],
        dependencies: ['child-id'],
        body: [{ kind: 'return', value: { kind: 'state', id: 'child-id' }, source }],
      },
      {
        binding: bind('replace-child', 'unit'),
        phase: 'action',
        params: [bind('next-key', 'text')],
        dependencies: [],
        body: [
          { kind: 'set', target: 'child-id', value: { kind: 'ref', id: 'next-key' }, source },
          { kind: 'emit', target: 'parent-entry', value: text('parent first'), source },
          { kind: 'emit', target: 'parent-entry', value: text('parent second'), source },
        ],
      },
    ],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [{ kind: 'child', component: leaf.id, key: 'child-key', props: [], source }],
    },
  };
}

export function confirmedLifecycleCounter() {
  const ir = lifecycleCounter();
  const cleanup = ir.behaviors.find((fn) => fn.binding.id === 'unmounted');
  for (const id of ['creation', 'confirmation']) {
    const hook = structuredClone(cleanup);
    hook.binding.id = hook.binding.name = id;
    hook.body[0].value.value.value = id;
    ir.behaviors.push(hook);
  }
  ir.created.push('creation');
  ir.mounted = ['confirmation'];
  return ir;
}
