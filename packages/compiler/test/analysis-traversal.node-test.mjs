import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { planTask } from '@proto.ui/compiler/middle';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { collectUndrawnInputs } from '../src/middle/body-selection.ts';

const source = { file: 'analysis-traversal.proto.ts', start: 0, end: 1 };
const binding = (id, type = 'text') => ({ id, name: id, type, source });
const field = (name, type) => ({ name, type, source });
let shared;

function sharedTypes() {
  if (!shared) {
    const entry = fileURLToPath(
      new URL('./fixtures/authoring-equals/parity.proto.ts.txt', import.meta.url)
    );
    const project = fileURLToPath(
      new URL('./fixtures/authoring-equals/tsconfig.json', import.meta.url)
    );
    const types = [
      'type T0 = { readonly value: number };',
      ...Array.from(
        { length: 8 },
        (_, i) => `type T${i + 1} = { readonly a: T${i}; readonly b: T${i} };`
      ),
    ];
    const text = `
      import { definePrototype } from '@proto.ui/core/authoring';
      ${types.join('\n')}
      export default definePrototype({ name: 'shared-types', setup(def) {
        const accept = def.action<[T8], void>('accept', (run, value) => {});
        def.expose.action('accept', accept);
        return view => view.el('span', {}, []);
      } });
    `;
    const program = createProtoProgram({
      rootNames: [entry],
      project,
      sourceOverrides: { [entry]: text },
    });
    const result = produceComponentIR(program, { fileName: entry, publicName: 'SharedTypes' });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    shared = result.component;
  }
  return structuredClone(shared);
}

function wrapped(ir) {
  const action = ir.behaviors.find((fn) => fn.binding.id === ir.actions[0].fn);
  const root = action.params[0].type;
  const next = ir.types.length;
  ir.types.push(
    { kind: 'presence', value: root, source },
    { kind: 'record', fields: [field('value', `data:${next}`)], source },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [{ tag: 'ok', payload: `data:${next + 1}`, source }],
      source,
    }
  );
  const type = `data:${next + 2}`;
  action.params[0].type = type;
  return { action, type };
}

test('public value validation accepts a shared type DAG and keeps nested part values private', () => {
  const valid = sharedTypes();
  wrapped(valid);
  assert.deepEqual(validateComponent(valid), []);

  const surfaces = [
    ['Public prop payload', (ir, action, type) => ir.props.push(binding('payload', type))],
    ['Public signal payload', (ir, action, type) => ir.signals.push(binding('payload', type))],
    [
      'Public projection payload',
      (ir, action, type) => {
        action.binding.type = type;
        action.phase = 'pure';
        action.params = [];
        ir.projections.push({ name: 'payload', fn: action.binding.id });
      },
    ],
    [
      'Public action payload',
      (ir, action) => ir.actions.push({ name: 'payload', fn: action.binding.id }),
    ],
    [
      'Public action result',
      (ir, action, type) => {
        action.params = [];
        action.binding.type = type;
        ir.actions.push({ name: 'result', fn: action.binding.id });
      },
    ],
    [
      'Context provider',
      (ir, action, type) => {
        action.binding.type = type;
        action.phase = 'pure';
        action.params = [];
        ir.keys.push({ binding: binding('payload', type), debugName: 'payload' });
        ir.provides.push({ key: 'payload', fn: action.binding.id, source });
      },
    ],
  ];
  for (const kind of ['part', 'parts']) {
    const privateValue = sharedTypes();
    wrapped(privateValue);
    privateValue.types[0] = { kind, family: 'items', role: 'item', source };
    privateValue.actions = [];
    assert.deepEqual(validateComponent(privateValue), []);

    for (const [label, expose] of surfaces) {
      const ir = sharedTypes();
      const { action, type } = wrapped(ir);
      ir.types[0] = { kind, family: 'items', role: 'item', source };
      ir.actions = [];
      action.binding.source = source;
      expose(ir, action, type);
      assert.throws(
        () => validateComponent(ir),
        (error) => {
          assert.equal(error.code, 'type-mismatch');
          assert.deepEqual(error.source, source);
          assert.deepEqual(error.bindings, [ir.id]);
          assert.ok(error.message.endsWith(`${label} cannot expose part.`), error.message);
          return true;
        },
        `${kind}: ${label}`
      );
    }
  }
});

test('invalid type declarations still precede public part diagnostics', () => {
  const ir = sharedTypes();
  wrapped(ir);
  ir.types[0] = { kind: 'part', family: 'items', role: 'item', source };
  const invalidSource = { ...source, start: 10, end: 20 };
  const next = ir.types.length;
  for (const [type, detail] of [
    [
      { kind: 'presence', value: `data:${next}`, source: invalidSource },
      `Invalid or forward type reference data:${next}.`,
    ],
    [
      { kind: 'presence', value: `data:${next + 1}`, source: invalidSource },
      `Invalid or forward type reference data:${next + 1}.`,
    ],
    [
      {
        kind: 'record',
        fields: [field('value', 'number'), field('value', 'text')],
        source: invalidSource,
      },
      'Duplicate field value.',
    ],
  ]) {
    assert.throws(
      () => validateComponent({ ...ir, types: [...ir.types, type] }),
      (error) => {
        assert.equal(error.code, 'ir-shape');
        assert.deepEqual(error.source, invalidSource);
        assert.ok(error.message.endsWith(detail), error.message);
        return true;
      }
    );
  }
});

test('long conditional tasks carry the original parameter up to its first read', (t) => {
  const ref = (id) => ({ kind: 'ref', id });
  const steps = Array.from({ length: 2048 }, (_, i) => ({
    kind: 'if',
    source,
    test: ref('active'),
    then: [
      { kind: 'await', extern: 'read', binding: binding(`answer${i}`), args: [], source },
      { kind: 'set', target: 'last', value: ref(`answer${i}`), source },
    ],
    else: [],
  }));
  const tail = { kind: 'return', value: ref('prefix'), source };
  planTask([...steps.slice(0, 128), tail]);
  for (const count of [128, 512, steps.length]) {
    const body = [...steps.slice(0, count), tail];
    let plan;
    const times = Array.from({ length: 3 }, () => {
      const start = performance.now();
      plan = planTask(body);
      return performance.now() - start;
    });
    const median = times.sort((a, b) => a - b)[1];
    t.diagnostic(
      `${count} conditional awaits, ${plan.resumes.size} resumes, ${plan.splits.size} joins, median plan ${median.toFixed(2)} ms`
    );
    assert.equal(plan.resumes.size, count);
    assert.equal(plan.splits.size, count);
    for (let i = 0; i < count; i++) {
      const step = body[i];
      const expected = i === count - 1 ? ['prefix'] : ['active', 'prefix'];
      const resume = plan.resumes.get(step.then[0]);
      const join = plan.splits.get(step);
      assert.deepEqual(resume.locals, expected);
      assert.deepEqual(join.locals, expected);
      assert.deepEqual(resume.body, [step.then[1]]);
      assert.equal(join.body.length, 1, 'no continuation retains the overlapping suffix');
      assert.equal(join.body[0], body[i + 1]);
    }
  }
});

test('task plans retain first-use carries through sequential awaits, if arms and match arms', () => {
  const ref = (id) => ({ kind: 'ref', id });
  const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
  const local = (id, value) => ({ kind: 'let', binding: binding(id), value, source });
  const use = (...ids) => ({ kind: 'call', fn: 'use', args: ids.map(ref), source });
  const wait = (id, arg) => ({
    kind: 'await',
    extern: 'read',
    args: [ref(arg)],
    ...(id ? { binding: binding(id) } : {}),
    source,
  });
  const first = wait('first', 'seed'),
    left = wait('left', 'local'),
    right = wait('right', 'branch');
  const present = wait(undefined, 'payload'),
    last = wait('last', 'local');
  const conditional = {
    kind: 'if',
    test: ref('flag'),
    source,
    then: [left, use('left', 'seed')],
    else: [local('branch', ref('local')), right, use('right', 'outer')],
  };
  const match = {
    kind: 'match',
    mode: 'presence',
    value: ref('choice'),
    source,
    cases: [
      { tag: 'present', binding: binding('payload'), body: [present, use('payload', 'local')] },
      { tag: 'omitted', body: [use('outer')] },
    ],
  };
  const plain = { kind: 'if', test: ref('flag'), then: [use('seed')], else: [], source };
  const body = [
    local('seed', text('seed')),
    local('outer', text('outer')),
    plain,
    first,
    local('local', { kind: 'bin', op: 'concat', left: ref('first'), right: ref('outer') }),
    conditional,
    match,
    last,
    use('last', 'seed', 'outer'),
  ];
  const before = structuredClone(body);
  const plan = planTask(body);
  assert.deepEqual([...plan.splits.keys()], [conditional, match]);
  assert.ok(plan.splits.has(conditional));
  assert.ok(plan.splits.has(match));
  assert.deepEqual(plan.resumes.get(first).body, [body[4], conditional]);
  assert.equal(plan.resumes.get(first).body[1], conditional);
  assert.deepEqual(plan.splits.get(conditional).body, [match]);
  assert.deepEqual(plan.splits.get(match).body, [last]);
  assert.deepEqual(plan.resumes.get(last).body, [body[8]]);
  assert.deepEqual(plan.resumes.get(left).body, [conditional.then[1]]);
  assert.deepEqual(plan.resumes.get(right).body, [conditional.else[2]]);
  assert.deepEqual(plan.resumes.get(present).body, [match.cases[0].body[1]]);
  for (const wait of [first, left, right, present, last]) assert.ok(plan.resumes.has(wait));
  assert.deepEqual(
    [...plan.resumes].map(([statement, next]) => [statement, next.locals]),
    [
      [first, ['outer', 'flag', 'seed', 'choice']],
      [left, ['seed', 'choice', 'local', 'outer']],
      [right, ['outer', 'choice', 'local', 'seed']],
      [present, ['payload', 'local', 'seed', 'outer']],
      [last, ['seed', 'outer']],
    ]
  );
  assert.deepEqual(body, before);
  const synchronous = [
    ...Array.from({ length: 256 }, (_, i) => local(`item${i}`, text('value'))),
    plain,
  ];
  const withoutAwaits = planTask(synchronous);
  assert.equal(withoutAwaits.splits.size, 0);
  assert.equal(withoutAwaits.resumes.size, 0);
});

test('shared view reads visit each behavior once and retain conditional input dependencies', () => {
  const byId = new Map();
  const state = (id) => ({ kind: 'state', id });
  const derived = (id) => ({ kind: 'derived', id });
  const define = (id, value) => byId.set(id, { body: [{ kind: 'return', value, source }] });
  define('level0', state('count'));
  for (let i = 1; i <= 12; i++) {
    const previous = `level${i - 1}`;
    define(`level${i}`, {
      kind: 'bin',
      op: 'add',
      left: derived(previous),
      right: derived(previous),
    });
  }
  // The helper body is shared, but each call still evaluates its own argument.
  define('helper', { kind: 'ref', id: 'arg' });
  const call = (id) => ({ kind: 'call', fn: 'helper', args: [state(id)] });
  define('conditional', {
    kind: 'cond',
    test: { kind: 'bin', op: 'eq', left: call('left'), right: call('right') },
    then: state('sometimes'),
    else: state('otherwise'),
  });
  const ids = ['count', 'left', 'right', 'sometimes', 'otherwise'];
  for (const id of ids) define(id, state(id));
  const body = {
    consumes: [],
    capabilities: [{ kind: 'axis', inputs: ids.map((fn) => ({ fn })) }],
    view: {
      kind: 'element',
      children: ['level12', 'conditional'].map((value) => ({ kind: 'text', value })),
    },
  };
  const facts = new Map(ids.map((id) => [id, { reads: new Set([id]) }]));
  const visits = [];
  const inputs = collectUndrawnInputs(body, facts, new Set(ids), {
    get(id) {
      visits.push(id);
      return byId.get(id);
    },
  });
  assert.deepEqual(inputs, ['sometimes', 'otherwise']);
  assert.equal(visits.length, new Set(visits).size);
});
