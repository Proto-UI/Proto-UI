import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { planComponentPasses } from '../src/passes.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';

const source = { file: 'effect-slot-validation', start: 0, end: 1 };
const binding = (id, type = 'number') => ({ id, name: id, type, source });
const number = { kind: 'lit', value: { kind: 'number', bits: '3ff0000000000000' } };
const bool = { kind: 'lit', value: { kind: 'bool', value: true } };
const text = { kind: 'lit', value: { kind: 'text', value: 'wrong' } };
const stmt = (kind, rest = {}) => ({ kind, ...rest, source });
const slot = (id = 'delivery', operands = ['number']) =>
  stmt('effect-slot', { id, name: id, operands });
const prepare = (id = 'delivery', values = [number]) => stmt('prepare', { slot: id, values });
const prepared = (slot = 'delivery', index = 0) => ({ kind: 'prepared', slot, index });
const emit = (value = prepared(), guard = 'delivery') =>
  stmt('emit', { target: 'changed', value, ...(guard === null ? {} : { guard }) });
const commit = (...effects) => stmt('commit', { fields: [], effects });
const scope = (body, label = 'helper') => stmt('scope', { label, body });
const exit = (label = 'helper') => stmt('exit', { label });
const local = (id = 'value') => stmt('let', { binding: binding(id), value: number });
const returned = (value) => stmt('return', value === undefined ? {} : { value });
function fixture(body = []) {
  return {
    version: 6,
    id: 'validation',
    name: 'Validation',
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    capabilities: [],
    tasks: [],
    created: [],
    signals: [binding('changed')],
    fields: [],
    projections: [],
    actions: [{ name: 'run', fn: 'run' }],
    behaviors: [
      { binding: binding('run', 'unit'), phase: 'action', params: [], dependencies: [], body },
    ],
    view: { kind: 'element', tag: 'span', children: [], source },
  };
}
function rejects(ir, code = 'ir-shape', options = { realized: true }) {
  assert.throws(
    () => validateComponent(ir, options),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, code, error.message);
      assert.equal(error.category, 'invalid-ir');
      assert.deepEqual(error.source, source);
      return true;
    }
  );
}

test('lexical helper exits are admitted only after expansion and end their own scope', () => {
  const ir = fixture([
    scope([stmt('if', { test: bool, then: [exit()], else: [local()] })]),
    returned(number),
  ]);
  ir.behaviors[0].binding.type = 'number';
  rejects(ir, 'ir-shape', {});
  assert.doesNotThrow(() => validateComponent(ir, { expanded: true }));
  assert.doesNotThrow(() => validateComponent(ir, { realized: true }));
  assert.doesNotThrow(() =>
    validateComponent(fixture([scope([scope([exit('outer')], 'inner')], 'outer')]), {
      expanded: true,
    })
  );
  rejects(fixture([exit()]), 'unknown-binding', { expanded: true });
  rejects(fixture([scope([scope([], 'helper')])]), 'ir-shape', { expanded: true });
  rejects(fixture([scope([], '')]), 'ir-shape', { expanded: true });
  rejects(
    fixture([
      scope([local()]),
      stmt('emit', { target: 'changed', value: { kind: 'ref', id: 'value' } }),
    ]),
    'unknown-binding',
    { expanded: true }
  );
  const noReturn = fixture([scope([exit()])]);
  noReturn.behaviors[0].binding.type = 'number';
  rejects(noReturn, 'type-mismatch', { expanded: true });
});

test('an inline action scope cannot suspend or be introduced in a pure behavior', () => {
  const task = fixture([scope([stmt('await', { extern: 'unused', args: [] })])]);
  task.actions = [];
  task.behaviors[0].phase = 'task';
  task.tasks = [{ fn: 'run', policy: 'latest', source }];
  rejects(task, 'invalid-phase', { expanded: true });
  task.tasks = [];
  task.behaviors[0].phase = 'pure';
  task.behaviors[0].body = [scope([exit()])];
  rejects(task, 'illegal-effect', { expanded: true });
});

test('fixed slots type their prepared operands inside the matching committed guard', () => {
  const value = prepared();
  const ir = fixture([
    slot(),
    stmt('if', { test: bool, then: [prepare()], else: [] }),
    commit(emit(value)),
  ]);
  const expressionTypes = new Map();
  assert.doesNotThrow(() => validateComponent(ir, { realized: true, expressionTypes }));
  assert.equal(expressionTypes.get(value), 'number');
  rejects(ir, 'ir-shape', {});
  rejects(ir, 'ir-shape', { expanded: true });
  assert.doesNotThrow(() =>
    validateComponent(
      fixture([slot('delivery', []), prepare('delivery', []), commit(emit(number))]),
      { realized: true }
    )
  );
});

test('slot declarations belong to one behavior entry and have checked identities and types', () => {
  rejects(fixture([slot(), slot()]));
  rejects(fixture([local(), slot()]));
  rejects(fixture([stmt('if', { test: bool, then: [slot()], else: [] })]));
  rejects(fixture([slot('', [])]));
  rejects(fixture([slot('delivery', ['data:99'])]));
  rejects(fixture([slot(), local('delivery')]));
  const parameterCollision = fixture([slot()]);
  parameterCollision.behaviors[0].params = [binding('delivery')];
  rejects(parameterCollision);
  const anotherBehavior = fixture([slot()]);
  anotherBehavior.behaviors.push({
    binding: binding('other', 'unit'),
    phase: 'action',
    params: [],
    dependencies: [],
    body: [prepare()],
  });
  rejects(anotherBehavior, 'unknown-binding');
});

test('preparation checks operand arity and types before target printing', () => {
  rejects(fixture([prepare()]), 'unknown-binding');
  rejects(fixture([slot(), prepare('delivery', [])]), 'wrong-arity');
  rejects(fixture([slot(), prepare('delivery', [text])]), 'type-mismatch');
  rejects(fixture([prepare()]), 'ir-shape', { expanded: true });
});

test('a prepared operand cannot escape or borrow a different effect guard', () => {
  rejects(fixture([slot(), local('value'), returned(prepared())]));
  rejects(fixture([slot(), commit(emit(prepared(), null))]));
  rejects(fixture([slot(), slot('other'), commit(emit(prepared(), 'other'))]));
  rejects(fixture([slot(), commit(emit(prepared(), 'missing'))]), 'unknown-binding');
  rejects(fixture([slot(), commit(emit(), emit())]));
  rejects(fixture([emit(number)]), 'ir-shape', {});
  for (const index of [-1, 1, 0.5, NaN, Infinity])
    rejects(fixture([slot(), commit(emit(prepared('delivery', index)))]));
});

test('the checked pass boundary admits scopes at expansion and slots only at realization', () => {
  const scoped = fixture([scope([exit()]), returned()]);
  const realized = fixture([slot(), prepare(), commit(emit())]);
  const passes = [
    { id: 'expand', requires: ['semantic'], produces: 'expanded', run: () => scoped },
    { id: 'realize', requires: ['expanded'], produces: 'segments', run: () => realized },
  ];
  const result = planComponentPasses(passes)(fixture([returned()]));
  assert.equal(result.passes.length, 2);
  assert.equal(
    result.expressionTypes.get(realized.behaviors[0].body[2].effects[0].value),
    'number'
  );
  assert.throws(
    () => planComponentPasses([{ ...passes[0], run: () => realized }])(fixture()),
    /realized/
  );
  const prematureCommit = {
    ...passes[0],
    run() {
      if (this !== undefined) this.realized = true;
      return realized;
    },
  };
  assert.throws(() => planComponentPasses([prematureCommit])(fixture()), /realized/);
  assert.throws(() => planComponentPasses([])(scoped), /expanded/);
});

test('only an effect that a later commit may not have reached gets a slot', () => {
  const ref = (id) => ({ kind: 'ref', id });
  const unit = analyzeComponent(
    {
      ...fixture(),
      actions: [{ name: 'run', fn: 'run' }],
      behaviors: [
        {
          binding: binding('run', 'unit'),
          phase: 'action',
          params: [binding('early', 'bool'), binding('extra', 'bool'), binding('amount')],
          dependencies: [],
          body: [
            stmt('if', { test: ref('early'), then: [returned()], else: [] }),
            stmt('if', { test: ref('extra'), then: [emit(ref('amount'), null)], else: [] }),
            emit(ref('amount'), null),
            returned(),
          ],
        },
      ],
    },
    'react'
  );
  const { body } = unit.ir.behaviors[0];
  assert.equal(body.filter((item) => item.kind === 'effect-slot').length, 1);
  assert.deepEqual(
    body
      .filter((item) => item.kind === 'commit')
      .map(({ effects }) => effects.map((effect) => effect.guard !== undefined)),
    [[true, false]]
  );
});
