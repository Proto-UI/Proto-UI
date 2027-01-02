import assert from 'node:assert/strict';
import test from 'node:test';
import { PROTO_TARGETS } from '../src/ir.ts';
import { childScope, endsAfter } from '../src/targets/validation/behavior-context.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';

const source = { file: 'ir-narrowing-and-rejection', start: 4, end: 12 };
const binding = (id, type) => ({ id, name: id, type, source });
const number = (bits = '3ff0000000000000') => ({ kind: 'lit', value: { kind: 'number', bits } });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const bool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const local = (id) => ({ kind: 'ref', id });
const field = (value, name) => ({ kind: 'field', value, field: name });
const stmt = (kind, rest = {}) => ({ kind, ...rest, source });
const returns = (value) => stmt('return', value === undefined ? {} : { value });
const behavior = (id, type, phase, body, params = []) => ({
  binding: binding(id, type),
  phase,
  body,
  params,
  dependencies: [],
});

function fixture(body = []) {
  return {
    version: 6,
    id: 'narrowing',
    name: 'Narrowing',
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [binding('changed', 'number')],
    fields: [{ kind: 'state', binding: binding('count', 'number'), init: 'initial' }],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [{ name: 'run', fn: 'run' }],
    behaviors: [
      behavior('initial', 'number', 'init', [returns(number())]),
      behavior('run', 'unit', 'action', body),
    ],
    view: { kind: 'element', tag: 'span', children: [], source },
  };
}

function taggedFixture() {
  const ir = fixture();
  ir.types.push(
    {
      kind: 'record',
      fields: [
        { name: 'code', type: 'number', source },
        { name: 'value', type: 'number', source },
      ],
      source,
    },
    {
      kind: 'record',
      fields: [
        { name: 'code', type: 'number', source },
        { name: 'note', type: 'text', source },
      ],
      source,
    },
    { kind: 'record', fields: [{ name: 'error', type: 'text', source }], source },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'ok', payload: 'data:0', source },
        { tag: 'warn', payload: 'data:1', source },
        { tag: 'err', payload: 'data:2', source },
      ],
      source,
    },
    { kind: 'presence', value: 'number', source },
    { kind: 'text-literal', value: 'ready', source }
  );
  return ir;
}

function rejects(ir, code, pattern, options) {
  assert.throws(
    () => validateComponent(ir, options),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, code, error.message);
      assert.equal(error.category, 'invalid-ir');
      assert.deepEqual(error.source, source);
      if (pattern) assert.match(error.message, pattern);
      return true;
    }
  );
}

test('scope joins retain first in-scope path identity and completing branch tag order', () => {
  const state = { ir: taggedFixture() };
  const path = (key, root = 'parent', type = 'data:3') => ({ key, root, type });
  const parentPath = path('parent-value');
  const conflict = path('conflicting');
  const retired = path('retired', 'branch-local');
  const scope = {
    locals: new Map([['parent', 'data:3']]),
    paths: new Map([parentPath, conflict, retired].map((p) => [p.key, p])),
    tags: new Map([
      [parentPath.key, new Set(['ok'])],
      [conflict.key, new Set(['ok'])],
      [retired.key, new Set(['ok'])],
    ]),
    discriminants: new Map(),
  };
  const left = childScope(scope);
  const right = childScope(scope);
  left.tags.set(parentPath.key, new Set(['warn']));
  right.tags.delete(parentPath.key); // a live unrestricted branch contributes every declared tag
  right.paths.set(conflict.key, path(conflict.key, 'parent', 'data:4'));
  const newPath = path('new-path');
  left.paths.set(newPath.key, newPath);
  right.paths.set(newPath.key, path(newPath.key));
  left.tags.set(newPath.key, new Set(['err']));
  right.tags.set(newPath.key, new Set(['ok']));
  left.paths.set('only-in-branch', path('only-in-branch', 'branch-local'));

  assert.equal(endsAfter(state, scope, [left, right]), false);
  assert.deepEqual(
    [...scope.paths.keys()],
    [parentPath.key, conflict.key, retired.key, newPath.key]
  );
  assert.equal(scope.paths.get(parentPath.key), parentPath);
  assert.equal(scope.paths.get(newPath.key), newPath);
  assert.equal(scope.paths.get(conflict.key), conflict);
  assert.deepEqual([...scope.tags.get(parentPath.key)], ['warn', 'ok', 'err']);
  assert.deepEqual([...scope.tags.get(newPath.key)], ['err', 'ok']);
  assert.equal(scope.tags.has(conflict.key), false);
  assert.equal(scope.tags.has(retired.key), false);
  assert.equal(scope.paths.has('only-in-branch'), false);
  assert.deepEqual([...left.tags.get(parentPath.key)], ['warn']);
  assert.equal(right.tags.has(parentPath.key), false);

  const before = [...scope.tags];
  assert.equal(endsAfter(state, scope, []), true);
  assert.deepEqual([...scope.tags], before);
});

test('negated, reversed and chained tag comparisons narrow common fields without over-narrowing', () => {
  const ir = taggedFixture();
  const codeRead = field(local('result'), 'code');
  const errRead = field(local('result'), 'error');
  const notErr = {
    kind: 'bin',
    op: 'neq',
    left: { kind: 'tag', value: local('result') },
    right: text('err'),
  };
  const probe = behavior(
    'probe',
    'number',
    'pure',
    [
      returns({
        kind: 'cond',
        test: notErr,
        then: codeRead,
        else: {
          kind: 'cond',
          test: { kind: 'bin', op: 'eq', left: errRead, right: text('boom') },
          then: number(),
          else: number(),
        },
      }),
    ],
    [binding('result', 'data:3')]
  );
  ir.behaviors.push(probe);

  const expressionTypes = new Map();
  assert.doesNotThrow(() => validateComponent(ir, { expressionTypes }));
  assert.equal(expressionTypes.get(codeRead), 'number');
  assert.equal(expressionTypes.get(errRead), 'text');

  probe.body[0].value.then = field(local('result'), 'value');
  rejects(ir, 'type-mismatch', /Field value requires a record or a narrowed tagged value/);
  probe.body[0].value.then = field(local('result'), 'error');
  rejects(ir, 'type-mismatch', /Field error requires a record or a narrowed tagged value/);

  const reversedValue = field(local('result'), 'value');
  probe.body = [
    stmt('let', { binding: binding('d1', 'text'), value: { kind: 'tag', value: local('result') } }),
    stmt('let', { binding: binding('d2', 'text'), value: local('d1') }),
    stmt('if', {
      test: { kind: 'bin', op: 'eq', left: text('ok'), right: local('d2') },
      then: [returns(reversedValue)],
      else: [returns(number())],
    }),
  ];
  const reversedTypes = new Map();
  assert.doesNotThrow(() => validateComponent(ir, { expressionTypes: reversedTypes }));
  assert.equal(reversedTypes.get(reversedValue), 'number');
  probe.body[2].else = [returns(field(local('result'), 'value'))];
  rejects(ir, 'type-mismatch');

  const negatedValue = field(local('result'), 'value');
  probe.body[2] = stmt('if', {
    test: {
      kind: 'unary',
      op: 'not',
      value: { kind: 'bin', op: 'neq', left: text('ok'), right: local('d2') },
    },
    then: [returns(negatedValue)],
    else: [returns(number())],
  });
  const negatedTypes = new Map();
  assert.doesNotThrow(() => validateComponent(ir, { expressionTypes: negatedTypes }));
  assert.equal(negatedTypes.get(negatedValue), 'number');
  probe.body[2].else = [returns(field(local('result'), 'value'))];
  rejects(ir, 'type-mismatch');
});

test('short-circuit or and negated presence checks narrow locals without narrowing props', () => {
  const ir = fixture();
  ir.types.push({ kind: 'presence', value: 'number', source });
  ir.props.push(binding('propMaybe', 'data:0'));

  const firstVal = field(local('first'), 'value');
  const missing = (id) => ({
    kind: 'unary',
    op: 'not',
    value: { kind: 'hasValue', value: local(id) },
  });
  const check = behavior(
    'check',
    'number',
    'pure',
    [
      returns({
        kind: 'cond',
        test: {
          kind: 'bin',
          op: 'or',
          left: missing('first'),
          right: { kind: 'bin', op: 'eq', left: firstVal, right: number() },
        },
        then: number(),
        else: number(),
      }),
    ],
    [binding('first', 'data:0'), binding('second', 'data:0')]
  );
  ir.behaviors.push(check);

  const orTypes = new Map();
  assert.doesNotThrow(() => validateComponent(ir, { expressionTypes: orTypes }));
  assert.equal(orTypes.get(firstVal), 'number');

  const sum = {
    kind: 'bin',
    op: 'add',
    left: field(local('first'), 'value'),
    right: field(local('second'), 'value'),
  };
  const eitherMissing = { kind: 'bin', op: 'or', left: missing('first'), right: missing('second') };
  check.body = [returns({ kind: 'cond', test: eitherMissing, then: number(), else: sum })];
  const deMorganTypes = new Map();
  assert.doesNotThrow(() => validateComponent(ir, { expressionTypes: deMorganTypes }));
  assert.equal(deMorganTypes.get(sum), 'number');

  check.body = [returns({ kind: 'cond', test: eitherMissing, then: sum, else: number() })];
  rejects(ir, 'type-mismatch');

  const survivingVal = field(local('first'), 'value');
  check.body = [
    stmt('if', { test: missing('first'), then: [returns(number())], else: [] }),
    returns(survivingVal),
  ];
  const survivingTypes = new Map();
  assert.doesNotThrow(() => validateComponent(ir, { expressionTypes: survivingTypes }));
  assert.equal(survivingTypes.get(survivingVal), 'number');

  const propRead = { kind: 'prop', id: 'propMaybe' };
  check.body = [
    returns({
      kind: 'cond',
      test: { kind: 'hasValue', value: propRead },
      then: field(propRead, 'value'),
      else: number(),
    }),
  ];
  rejects(ir, 'type-mismatch');

  const snapshotVal = field(local('snapshot'), 'value');
  check.body = [
    stmt('let', { binding: binding('snapshot', 'data:0'), value: propRead }),
    returns({
      kind: 'cond',
      test: { kind: 'hasValue', value: local('snapshot') },
      then: snapshotVal,
      else: number(),
    }),
  ];
  const snapshotTypes = new Map();
  assert.doesNotThrow(() => validateComponent(ir, { expressionTypes: snapshotTypes }));
  assert.equal(snapshotTypes.get(snapshotVal), 'number');
});

test('partial match fallthrough, scope exits and text-literal conditionals keep exact narrowing', () => {
  const matchIr = taggedFixture();
  const sharedCode = field(local('result'), 'code');
  const afterMatch = behavior(
    'afterMatch',
    'number',
    'pure',
    [
      stmt('match', {
        mode: 'tagged',
        value: local('result'),
        cases: [{ tag: 'err', body: [returns(number())] }],
      }),
      returns(sharedCode),
    ],
    [binding('result', 'data:3')]
  );
  matchIr.behaviors.push(afterMatch);
  const matchTypes = new Map();
  assert.doesNotThrow(() => validateComponent(matchIr, { expressionTypes: matchTypes }));
  assert.equal(matchTypes.get(sharedCode), 'number');

  afterMatch.body[1] = returns(field(local('result'), 'value'));
  rejects(matchIr, 'type-mismatch');
  afterMatch.body[1] = returns(sharedCode);
  afterMatch.body[0].cases[0].body = [];
  rejects(matchIr, 'type-mismatch');

  const presenceIr = taggedFixture();
  const presentValue = field(local('maybe'), 'value');
  const afterPresence = behavior(
    'afterPresence',
    'number',
    'pure',
    [
      stmt('match', {
        mode: 'presence',
        value: local('maybe'),
        cases: [{ tag: 'omitted', body: [returns(number())] }],
      }),
      returns(presentValue),
    ],
    [binding('maybe', 'data:4')]
  );
  presenceIr.behaviors.push(afterPresence);
  const presenceTypes = new Map();
  assert.doesNotThrow(() => validateComponent(presenceIr, { expressionTypes: presenceTypes }));
  assert.equal(presenceTypes.get(presentValue), 'number');
  afterPresence.body[0].cases[0].body = [];
  rejects(presenceIr, 'type-mismatch');

  const scopeIr = taggedFixture();
  const okValue = field(local('result'), 'value');
  scopeIr.behaviors[1].params = [binding('result', 'data:3')];
  scopeIr.behaviors[1].body = [
    stmt('scope', {
      label: 'helper',
      body: [
        stmt('if', {
          test: {
            kind: 'bin',
            op: 'eq',
            left: { kind: 'tag', value: local('result') },
            right: text('ok'),
          },
          then: [stmt('exit', { label: 'helper' })],
          else: [returns()],
        }),
      ],
    }),
    stmt('set', { target: 'count', value: okValue }),
  ];
  const scopeTypes = new Map();
  assert.doesNotThrow(() =>
    validateComponent(scopeIr, { expanded: true, expressionTypes: scopeTypes })
  );
  assert.equal(scopeTypes.get(okValue), 'number');
  scopeIr.behaviors[1].body[0].body[0].else = [];
  rejects(scopeIr, 'type-mismatch', undefined, { expanded: true });

  const literalIr = taggedFixture();
  const status = behavior('status', 'data:5', 'pure', [
    returns({ kind: 'cond', test: bool(true), then: text('ready'), else: text('ready') }),
  ]);
  const widen = behavior(
    'widen',
    'text',
    'pure',
    [returns(local('fixed'))],
    [binding('fixed', 'data:5')]
  );
  literalIr.behaviors.push(status, widen);
  assert.doesNotThrow(() => validateComponent(literalIr));
  status.body[0].value.else = text('idle');
  rejects(literalIr, 'type-mismatch');
  status.body[0].value.else = text('ready');
  literalIr.behaviors.push(
    behavior('narrowFail', 'data:5', 'pure', [returns(local('raw'))], [binding('raw', 'text')])
  );
  rejects(literalIr, 'type-mismatch');
});

test('a focus call continues to the next statement, so narrowing looks past it', () => {
  const calls = [
    { kind: 'focus', op: 'focusSelf' },
    { kind: 'focusRoving', op: 'focusFirst' },
  ];
  /** Sets `count` from the result after a check that treats `err` apart from the rest. */
  const readAfterCheck = ({ kind, op }, onErr, otherwise) => {
    const focus = stmt('call', { effect: 'cap', cap: kind, op, args: [] });
    const statements = { focus, return: returns() };
    const ir = taggedFixture();
    ir.capabilities.push({ kind, inputs: [], source });
    ir.behaviors.push(
      behavior(
        'read',
        'unit',
        'action',
        [
          stmt('if', {
            test: {
              kind: 'bin',
              op: 'eq',
              left: { kind: 'tag', value: local('result') },
              right: text('err'),
            },
            then: [statements[onErr]],
            else: [statements[otherwise]],
          }),
          stmt('set', { target: 'count', value: field(local('result'), 'code') }),
        ],
        [binding('result', 'data:3')]
      )
    );
    return ir;
  };
  for (const call of calls) {
    validateComponent(readAfterCheck(call, 'return', 'focus'));
    rejects(readAfterCheck(call, 'focus', 'focus'), 'type-mismatch', /narrowed tagged value/);
  }
});

test('invalid IR version, malformed type declarations and duplicate binding ids are rejected', () => {
  const emptyRecord = { kind: 'record', fields: [], source };
  const okArm = { tag: 'ok', payload: 'data:0', source };
  const cases = [
    [(ir) => void (ir.version = 5), /Unsupported IR version 5/],
    [(ir) => void (ir.version = 7), /Unsupported IR version 7/],
    [(ir) => ir.props.push(binding('', 'text')), /Prop binding requires a nonempty id/],
    [(ir) => ir.props.push(binding('count', 'number')), /Duplicate binding count/],
    [(ir) => ir.types.push({ kind: 'tuple', source }), /Unknown data type tuple/],
    [
      (ir) => ir.types.push({ kind: 'text-literal', value: '\ud800', source }),
      /Invalid text literal type/,
    ],
    [
      (ir) =>
        ir.types.push({
          kind: 'record',
          fields: [{ name: '\udfff', type: 'text', source }],
          source,
        }),
      /Invalid record field name/,
    ],
    [
      (ir) => ir.types.push({ kind: 'tagged', discriminant: 'kind', cases: [], source }),
      /A tagged type requires a discriminant and at least one case/,
    ],
    [
      (ir) =>
        ir.types.push(emptyRecord, {
          kind: 'tagged',
          discriminant: '\ud800',
          cases: [okArm],
          source,
        }),
      /A tagged type requires a discriminant and at least one case/,
    ],
    [
      (ir) =>
        ir.types.push(emptyRecord, {
          kind: 'tagged',
          discriminant: 'kind',
          cases: [{ tag: '\ud800', payload: 'data:0', source }],
          source,
        }),
      /Invalid tag text/,
    ],
    [
      (ir) =>
        ir.types.push(emptyRecord, {
          kind: 'tagged',
          discriminant: 'kind',
          cases: [okArm, okArm],
          source,
        }),
      /Duplicate tag ok/,
    ],
    [
      (ir) =>
        ir.types.push(
          { kind: 'presence', value: 'number', source },
          { kind: 'tagged', discriminant: 'kind', cases: [okArm], source }
        ),
      /Tagged arm ok requires record payload/,
    ],
  ];

  for (const [mutate, pattern] of cases) {
    const ir = fixture();
    mutate(ir);
    rejects(ir, 'ir-shape', pattern);
  }
});

test('intrinsic delay externs validate their full signature and reject malformed intrinsics', () => {
  const unitDelay = fixture();
  unitDelay.externs.push({
    intrinsic: 'delay',
    binding: binding('tick', 'unit'),
    name: 'delay',
    params: [],
    effect: 'after-state-commit',
    lifetime: 'task',
    async: true,
    targets: ['react'],
  });
  assert.deepEqual(validateComponent(unitDelay), []);

  const typedDelay = fixture();
  typedDelay.types.push(
    { kind: 'record', fields: [], source },
    { kind: 'text-literal', value: 'invalid-duration', source },
    { kind: 'record', fields: [{ name: 'reason', type: 'data:1', source }], source },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'ok', payload: 'data:0', source },
        { tag: 'err', payload: 'data:2', source },
      ],
      source,
    }
  );
  typedDelay.externs.push({
    intrinsic: 'delay',
    binding: binding('wait', 'data:3'),
    name: 'delay',
    params: [binding('ms', 'number')],
    effect: 'after-state-commit',
    lifetime: 'task',
    async: true,
    targets: [...PROTO_TARGETS],
  });
  assert.deepEqual(validateComponent(typedDelay), []);

  const invalid = [
    [(ir) => void (ir.externs[0].intrinsic = 'sleep'), /Unknown intrinsic sleep/],
    [(ir) => void (ir.externs[0].params[0].type = 'text'), /Invalid intrinsic delay signature/],
    [
      (ir) => ir.externs[0].params.push(binding('extra', 'number')),
      /Invalid intrinsic delay signature/,
    ],
    [
      (ir) => void (ir.externs[0].targets = PROTO_TARGETS.slice(0, 1)),
      /Invalid intrinsic delay signature/,
    ],
    [(ir) => void (ir.externs[0].binding.type = 'number'), /Invalid intrinsic delay signature/],
    [
      (ir) => void (ir.types[1] = { kind: 'text-literal', value: 'timeout', source }),
      /Invalid intrinsic delay signature/,
    ],
  ];

  for (const [mutate, pattern] of invalid) {
    const copy = structuredClone(typedDelay);
    mutate(copy);
    rejects(copy, 'ir-shape', pattern);
  }
});

test('malformed tagged, match, expression and statement IR nodes fail closed', () => {
  const base = fixture();
  base.types.push(
    { kind: 'record', fields: [{ name: 'value', type: 'number', source }], source },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [{ tag: 'ok', payload: 'data:0', source }],
      source,
    },
    { kind: 'presence', value: 'number', source }
  );
  base.behaviors[1].params = [
    binding('taggedVal', 'data:1'),
    binding('presVal', 'data:2'),
    binding('recVal', 'data:0'),
  ];
  base.tasks.push({ fn: 'work', policy: 'latest', source });
  base.behaviors.push(behavior('work', 'unit', 'task', []));
  assert.doesNotThrow(() => validateComponent(base));

  const typedEq = structuredClone(base);
  typedEq.behaviors[1].body = [
    stmt('if', {
      test: {
        kind: 'bin',
        op: 'eq',
        operandType: 'data:0',
        left: local('recVal'),
        right: local('recVal'),
      },
      then: [],
      else: [],
    }),
  ];
  assert.doesNotThrow(() => validateComponent(typedEq));

  const runBody = (statement, code, pattern) => [
    (ir) => void (ir.behaviors[1].body = [statement]),
    code,
    pattern,
  ];
  const ifTest = (testExpr, code, pattern) =>
    runBody(stmt('if', { test: testExpr, then: [], else: [] }), code, pattern);
  const letVal = (type, value, code, pattern) =>
    runBody(stmt('let', { binding: binding('x', type), value }), code, pattern);

  const invalid = [
    runBody(stmt('set', { target: 'count', value: null }), 'ir-shape', /Expected an expression/),
    runBody(
      stmt('set', { target: 'count', value: { kind: 'unary', op: 'bitnot', value: number() } }),
      'ir-shape',
      /Unknown unary operator bitnot/
    ),
    runBody(
      stmt('set', {
        target: 'count',
        value: { kind: 'bin', op: 'pow', left: number(), right: number() },
      }),
      'ir-shape',
      /Unknown binary operator pow/
    ),
    ifTest(
      { kind: 'bin', op: 'eq', left: local('recVal'), right: local('recVal') },
      'type-mismatch',
      /Composite equality requires an operand type/
    ),
    ifTest(
      { kind: 'bin', op: 'lt', left: number(), right: text('1') },
      'type-mismatch',
      /Comparison requires operands from one ordered domain/
    ),
    ifTest(
      { kind: 'bin', op: 'lt', left: bool(false), right: bool(true) },
      'type-mismatch',
      /Comparison requires operands from one ordered domain/
    ),
    letVal(
      'text',
      { kind: 'bin', op: 'concat', left: text('a'), right: number() },
      'type-mismatch',
      /Concatenation requires text operands/
    ),
    letVal(
      'data:2',
      { kind: 'tagged', type: 'data:2', tag: 'maybe', payload: number() },
      'ir-shape',
      /Unknown presence tag maybe/
    ),
    letVal(
      'data:1',
      { kind: 'tagged', type: 'data:1', tag: 'missing', payload: local('recVal') },
      'ir-shape',
      /Unknown tag missing/
    ),
    letVal(
      'text',
      { kind: 'tagged', type: 'text', tag: 'ok', payload: text('a') },
      'type-mismatch',
      /Tagged construction requires a tagged or presence type/
    ),
    letVal(
      'text',
      { kind: 'tag', value: number() },
      'type-mismatch',
      /Tag access requires a tagged or presence value/
    ),
    letVal(
      'text',
      { kind: 'tag', value: local('taggedVal'), discriminant: 'type' },
      'ir-shape',
      /Unknown discriminant type/
    ),
    letVal(
      'text',
      { kind: 'tag', value: local('presVal'), discriminant: 'status' },
      'ir-shape',
      /Unknown discriminant status/
    ),
    runBody(
      stmt('match', { mode: 'enum', value: local('taggedVal'), cases: [] }),
      'ir-shape',
      /Unknown match mode enum/
    ),
    runBody(
      stmt('match', { mode: 'presence', value: local('taggedVal'), cases: [] }),
      'type-mismatch',
      /Match presence requires a presence value/
    ),
    runBody(
      stmt('match', { mode: 'tagged', value: local('taggedVal'), discriminant: 'type', cases: [] }),
      'ir-shape',
      /Unknown match discriminant type/
    ),
    runBody(
      stmt('match', {
        mode: 'tagged',
        value: local('taggedVal'),
        cases: [{ tag: 'missing', body: [] }],
      }),
      'ir-shape',
      /Invalid or duplicate match tag missing/
    ),
    runBody(
      stmt('match', {
        mode: 'tagged',
        value: local('taggedVal'),
        cases: [
          { tag: 'ok', body: [] },
          { tag: 'ok', body: [] },
        ],
      }),
      'ir-shape',
      /Invalid or duplicate match tag ok/
    ),
    runBody(
      stmt('match', {
        mode: 'tagged',
        value: local('taggedVal'),
        cases: [{ tag: 'ok', binding: binding('payload', 'text'), body: [] }],
      }),
      'type-mismatch',
      /ok payload type mismatch/
    ),
    runBody(stmt('fail', { reason: '\ud800' }), 'ir-shape', /Failure reason requires text/),
    [
      (ir) =>
        ir.behaviors.push(behavior('badPure', 'unit', 'pure', [stmt('fail', { reason: 'nope' })])),
      'illegal-effect',
      /fail is not allowed in pure behavior badPure/,
    ],
    [
      (ir) =>
        ir.behaviors.push(
          behavior('badClock', 'number', 'pure', [
            returns({ kind: 'capOp', cap: 'clock', op: 'now', args: [] }),
          ])
        ),
      'illegal-effect',
      /Clock access is not allowed in pure\/init phase/,
    ],
    runBody(
      stmt('call', {
        fn: 'run',
        effect: 'bogus',
        args: [local('taggedVal'), local('presVal'), local('recVal')],
      }),
      'ir-shape',
      /Unknown call effect bogus/
    ),
    runBody(
      stmt('call', { fn: 'work', effect: 'invoke', args: [] }),
      'invalid-phase',
      /Task work requires start or cancel/
    ),
    [(ir) => void (ir.tasks[0].policy = 'debounce'), 'ir-shape', /Invalid task policy debounce/],
  ];

  for (const [mutate, code, pattern] of invalid) {
    const copy = structuredClone(base);
    mutate(copy);
    rejects(copy, code, pattern);
  }
});

test('root view kind, duplicate slots, leaf SVG and geometry-choice bounds are enforced', () => {
  const validSvg = fixture();
  validSvg.props.push({ ...binding('icon', 'text'), options: ['a', 'b'] });
  validSvg.behaviors.push(
    behavior('label', 'text', 'pure', [returns(text('ok'))]),
    behavior('pathD', 'text', 'pure', [returns(text('M0 0 L1 1'))]),
    behavior('numD', 'number', 'pure', [returns(number())]),
    behavior('pickIcon', 'text', 'pure', [returns({ kind: 'prop', id: 'icon' })])
  );
  validSvg.view = {
    kind: 'svg',
    tag: 'svg',
    attributes: [],
    children: [
      {
        kind: 'geometry-choice',
        selector: 'pickIcon',
        cases: [
          {
            key: 'a',
            children: [
              {
                kind: 'svg',
                tag: 'path',
                attributes: [{ name: 'd', fn: 'pathD', source }],
                children: [],
                source,
              },
            ],
            source,
          },
          { key: 'b', children: [], source },
        ],
        source,
      },
    ],
    source,
  };
  assert.doesNotThrow(() => validateComponent(validSvg));

  const pathNode = (ir) => ir.view.children[0].cases[0].children[0];
  const invalid = [
    [
      (ir) => void (ir.view = { kind: 'text', value: 'label', source }),
      'ir-shape',
      /Invalid root view kind/,
    ],
    [
      (ir) =>
        void (ir.view = {
          kind: 'element',
          tag: 'span',
          children: [
            { kind: 'slot', source },
            { kind: 'slot', source },
          ],
          source,
        }),
      'ir-shape',
      /Duplicate slot node/,
    ],
    [
      (ir) => void (ir.view = { kind: 'svg', tag: 'script', attributes: [], children: [], source }),
      'ir-shape',
      /Invalid SVG tag script/,
    ],
    [
      (ir) =>
        pathNode(ir).children.push({
          kind: 'svg',
          tag: 'g',
          attributes: [],
          children: [],
          source,
        }),
      'ir-shape',
      /SVG path cannot have children/,
    ],
    [(ir) => void (pathNode(ir).attributes = []), 'ir-shape', /SVG path requires d/],
    [
      (ir) => pathNode(ir).attributes.push({ name: 'onclick', fn: 'pathD', source }),
      'type-mismatch',
      /Invalid SVG attr onclick/,
    ],
    [
      (ir) => void (pathNode(ir).attributes = [{ name: 'd', fn: 'numD', source }]),
      'type-mismatch',
      /Invalid SVG attr d/,
    ],
    [
      (ir) => void (ir.view.children[0].cases = []),
      'ir-shape',
      /Duplicate or empty geometry choice case/,
    ],
    [
      (ir) => void (ir.view.children[0].cases[1].key = 'a'),
      'ir-shape',
      /Duplicate or empty geometry choice case/,
    ],
    [
      (ir) => ir.view.children[0].cases.pop(),
      'ir-shape',
      /Geometry choice cases do not match selector values/,
    ],
  ];

  for (const [mutate, code, pattern] of invalid) {
    const copy = structuredClone(validSvg);
    mutate(copy);
    rejects(copy, code, pattern);
  }
});
