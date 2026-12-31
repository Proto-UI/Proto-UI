import assert from 'node:assert/strict';
import test from 'node:test';
import { lowerDomains, materializeBodyDeclarations } from '../src/domains.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';

const source = { file: 'strict-ir-validation', start: 4, end: 12 };
const binding = (id, type) => ({ id, name: id, type, source });
const number = (bits = '3ff0000000000000') => ({ kind: 'lit', value: { kind: 'number', bits } });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const bool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const local = (id) => ({ kind: 'ref', id });
const stmt = (kind, rest = {}) => ({ kind, ...rest, source });
const returns = (value) => stmt('return', value ? { value } : {});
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
    id: 'strict',
    name: 'Strict',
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

function rejects(ir, code = 'unknown-binding', options) {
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

/** A behavior that calls one anatomy operation, with the family and types it needs. */
function anatomyCall(ir, op, args, type = 'data:1') {
  const field = (name) => ({ name, type: name === 'valid' ? 'bool' : 'number', source });
  const role = (name, states) => ({ name, states, actions: [], focusSelf: false, source });
  ir.types.push(
    { kind: 'parts', family: 'grid', role: 'cell', source },
    {
      kind: 'record',
      source,
      fields: [
        'columnCount',
        'columnIndex',
        'columnSpan',
        'rowCount',
        'rowIndex',
        'rowSpan',
        'valid',
      ].map(field),
    }
  );
  ir.families = [
    {
      id: 'grid',
      debugName: 'grid',
      source,
      roles: [role('row', []), role('cell', [{ name: 'row', type: 'text', source }])],
    },
  ];
  ir.capabilities.push({
    kind: 'anatomy',
    inputs: [],
    meta: { family: 'grid', role: 'row' },
    source,
  });
  const value = { kind: 'capOp', cap: 'anatomy', op, args, source };
  const call = stmt('let', { binding: binding('result', type), value });
  return [behavior('call', 'unit', 'action', [call], [binding('cells', 'data:0')])];
}
const tableCell = [
  text('grid'),
  text('row'),
  text('cell'),
  text('row'),
  text(''),
  text(''),
  number(),
];

test('malformed top-level containers fail closed with located IR diagnostics', () => {
  assert.throws(
    () => validateComponent(null),
    (error) =>
      error instanceof ComponentIRDiagnostic &&
      error.code === 'ir-shape' &&
      error.category === 'invalid-ir' &&
      /Component IR root must be an object/.test(error.message)
  );

  const requiredRoot = ['types', 'keys', 'externs', 'components'];
  const requiredBody = [
    'props',
    'consumes',
    'provides',
    'fields',
    'signals',
    'capabilities',
    'behaviors',
    'tasks',
    'projections',
    'actions',
    'created',
  ];
  for (const key of [...requiredRoot, ...requiredBody]) {
    const ir = fixture();
    delete ir[key];
    rejects(ir, 'ir-shape');
    assert.throws(
      () => validateComponent(ir),
      (error) =>
        error instanceof ComponentIRDiagnostic &&
        error.code === 'ir-shape' &&
        new RegExp(`${key} must be an array`).test(error.message) &&
        error.source?.file === source.file
    );
  }

  for (const key of [
    'families',
    'domains',
    'controlled',
    'observers',
    'connections',
    'unmounted',
  ]) {
    const ir = fixture();
    ir[key] = {};
    rejects(ir, 'ir-shape');
  }

  for (const key of requiredRoot) {
    const ir = fixture();
    ir[key].push(null);
    rejects(ir, 'ir-shape');
  }

  const missingView = fixture();
  delete missingView.view;
  rejects(missingView, 'ir-shape');

  const malformedChild = fixture();
  malformedChild.components.push({ id: 'child', source });
  rejects(malformedChild, 'ir-shape');
});

test('malformed nested IR containers fail closed instead of throwing TypeError', () => {
  const cases = [
    ['record fields', (ir) => ir.types.push({ kind: 'record', source }), /fields must be an array/],
    [
      'tagged cases',
      (ir) => ir.types.push({ kind: 'tagged', discriminant: 'kind', source }),
      /cases must be an array/,
    ],
    [
      'extern params',
      (ir) =>
        ir.externs.push({
          binding: binding('ext', 'unit'),
          name: 'ext',
          effect: 'after-state-commit',
          lifetime: 'task',
          async: true,
          targets: ['react'],
          source,
        }),
      /params must be an array/,
    ],
    [
      'extern targets',
      (ir) =>
        ir.externs.push({
          binding: binding('ext', 'unit'),
          name: 'ext',
          effect: 'after-state-commit',
          lifetime: 'task',
          async: true,
          params: [],
          source,
        }),
      /targets must be an array/,
    ],
    [
      'extern binding',
      (ir) => ir.externs.push({ name: 'ext', params: [], targets: [], source }),
      /Extern requires a binding/,
    ],
    [
      'context key binding',
      (ir) => ir.keys.push({ debugName: 'level', source }),
      /Context key requires a binding/,
    ],
    [
      'field binding',
      (ir) => ir.fields.push({ kind: 'state', init: 'initial', source }),
      /Field requires a binding object/,
    ],
    [
      'context read binding',
      (ir) => ir.consumes.push({ key: 'level', source }),
      /Context read requires a binding object/,
    ],
    ['behavior params', (ir) => (ir.behaviors[1].params = undefined), /params must be an array/],
    ['behavior body', (ir) => (ir.behaviors[1].body = undefined), /body must be an array/],
    [
      'capability inputs',
      (ir) => ir.capabilities.push({ kind: 'focus', source }),
      /inputs must be an array/,
    ],
    [
      'observer watched',
      (ir) => (ir.observers = [{ fn: 'initial', source }]),
      /watched must be an array/,
    ],
    [
      'preference entries',
      (ir) => (ir.domains = [{ kind: 'preferences', source }]),
      /entries must be an array/,
    ],
    [
      'capability operation named by an array',
      (ir) =>
        ir.behaviors.push(
          ...anatomyCall(ir, ['step'], [local('cells'), ...['a', 'b', 'c'].map(text)], 'number')
        ),
      /requires a capability and a name/,
    ],
    [
      'table state whose first declaration has another type',
      (ir) => {
        ir.behaviors.push(...anatomyCall(ir, 'tableCell', tableCell));
        ir.families[0].roles[1].states.unshift({ name: 'row', type: 'number', source });
      },
      /state/,
    ],
    [
      'table coordinates packed into one field name',
      (ir) => {
        ir.behaviors.push(...anatomyCall(ir, 'tableCell', tableCell));
        const { fields } = ir.types[1];
        const name = fields.map((field) => `${field.name}:${field.type}`).join();
        ir.types[1].fields = [{ name: name.slice(0, -':bool'.length), type: 'bool', source }];
      },
      /no matching record type/,
    ],
    ...[
      ['attributes', { kind: 'svg', tag: 'g', children: [] }],
      ['props', { kind: 'child', component: 'strict', key: 'initial' }],
      ['cases', { kind: 'geometry-choice', selector: 'initial' }],
    ].map(([key, view]) => [
      `sparse view ${key}`,
      (ir) => ir.view.children.push({ ...view, [key]: new Array(1), source }),
      /Invalid (svg attribute|child prop|geometry-choice case)/,
    ]),
  ];
  const valid = fixture();
  valid.behaviors.push(...anatomyCall(valid, 'tableCell', tableCell));
  validateComponent(valid);
  for (const [label, mutate, pattern] of cases) {
    const ir = fixture();
    mutate(ir);
    assert.throws(
      () => validateComponent(ir),
      (error) =>
        error instanceof ComponentIRDiagnostic &&
        error.code === 'ir-shape' &&
        error.category === 'invalid-ir' &&
        pattern.test(error.message) &&
        error.source?.file === source.file,
      label
    );
  }
});

test('all direct compile entries reject malformed IR with a located diagnostic', () => {
  const invalid = { version: 6, source };
  const emitters = [
    ['analyze', (ir) => analyzeComponent(ir, 'react')],
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
    ['web-components', emitWebComponents],
    ['gpui', emitGpui],
    ['flutter', emitFlutter],
  ];
  for (const [name, emit] of emitters) {
    assert.throws(
      () => emit(invalid),
      (error) =>
        error instanceof ComponentIRDiagnostic &&
        error.code === 'ir-shape' &&
        error.category === 'invalid-ir' &&
        error.source?.file === source.file,
      name
    );
  }
});

test('overlay anchor is optional but must name a role in the selected family', () => {
  const ir = fixture();
  const role = (name) => ({ name, states: [], actions: [], focusSelf: false, source });
  ir.families = [
    { id: 'menu', debugName: 'Menu', roles: [role('button'), role('target')], source },
    { id: 'other', debugName: 'Other', roles: [role('elsewhere')], source },
  ];
  ir.behaviors.push(behavior('isOpen', 'bool', 'pure', [returns(bool(true))]));
  const regions = { family: 'menu', trigger: 'button' };
  ir.capabilities.push({
    kind: 'overlay',
    inputs: [{ name: 'open', fn: 'isOpen', source }],
    meta: { regions },
    source,
  });
  assert.doesNotThrow(() => validateComponent(ir));
  regions.anchor = 'target';
  assert.doesNotThrow(() => validateComponent(ir));
  for (const invalid of ['elsewhere', 'unknown', '', null, false, 0, {}, []]) {
    regions.anchor = invalid;
    rejects(ir, 'ir-shape');
  }
});

test('axis regions name declared roles of a declared family', () => {
  const ir = fixture();
  const role = (name) => ({ name, states: [], actions: [], focusSelf: false, source });
  ir.families = [
    { id: 'slider', debugName: 'Slider', roles: [role('root'), role('thumb')], source },
    { id: 'other', debugName: 'Other', roles: [role('elsewhere')], source },
  ];
  ir.behaviors.push(behavior('sample', 'unit', 'action', []));
  const axis = {
    kind: 'axis',
    mode: 'horizontal',
    inputs: [],
    callback: 'sample',
    source,
  };
  ir.capabilities.push(axis);
  const validate = (regions) => {
    axis.meta = { regions };
    validateComponent(ir);
  };
  validate({ family: 'slider' });
  validate({ family: 'slider', inputRole: 'root', geometryRole: 'root', travelRole: 'thumb' });
  const located = (message) => (error) =>
    error instanceof ComponentIRDiagnostic &&
    error.code === 'ir-shape' &&
    error.source?.file === source.file &&
    message.test(error.message);
  assert.throws(() => validate({ family: 'unknown' }), located(/Axis regions .* family/));
  for (const name of ['inputRole', 'geometryRole', 'travelRole'])
    for (const invalid of ['elsewhere', 'unknown', '', null])
      assert.throws(
        () => validate({ family: 'slider', [name]: invalid }),
        located(new RegExp(`Axis ${name} .* role`))
      );
});

for (const kind of ['ref', 'prop', 'state', 'capture', 'context', 'derived']) {
  test(`unknown ${kind} references fail before code generation`, () => {
    rejects(fixture([stmt('set', { target: 'count', value: { kind, id: 'missing' } })]));
  });
}

test('unknown expression calls, statement calls, signals and views are rejected', () => {
  rejects(
    fixture([stmt('set', { target: 'count', value: { kind: 'call', fn: 'missing', args: [] } })])
  );
  rejects(fixture([stmt('call', { fn: 'missing', args: [], effect: 'invoke' })]));
  rejects(fixture([stmt('emit', { target: 'missing', value: number() })]));
  const ir = fixture();
  ir.view.children.push({ kind: 'text', value: 'missing', source });
  rejects(ir);
  ir.view.children = [];
  ir.view.tag = 'script';
  rejects(ir, 'ir-shape');
});

test('malformed SVG children are rejected with their own source span', () => {
  const ir = fixture();
  const childSource = { ...source, start: 30, end: 38 };
  ir.view = {
    kind: 'svg',
    tag: 'svg',
    attributes: [],
    children: [{ kind: 'text', source: childSource }],
    source,
  };
  assert.throws(
    () => validateComponent(ir),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, 'ir-shape');
      assert.deepEqual(error.source, childSource);
      assert.match(error.message, /Invalid SVG child text/);
      return true;
    }
  );

  const cycle = { kind: 'svg', tag: 'svg', attributes: [], children: [], source };
  cycle.children.push(cycle);
  ir.view = cycle;
  assert.throws(
    () => validateComponent(ir),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, 'ir-shape');
      assert.deepEqual(error.source, source);
      assert.match(error.message, /Cyclic view node/);
      return true;
    }
  );
});

test('malformed nested view traversal is rejected as invalid IR', () => {
  const ir = fixture();
  ir.view = { kind: 'svg', tag: 'svg', attributes: [], children: [null], source };
  assert.throws(
    () => validateComponent(ir),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, 'ir-shape');
      assert.deepEqual(error.source, source);
      assert.match(error.message, /Invalid view node/);
      return true;
    }
  );

  ir.view = {
    kind: 'svg',
    tag: 'svg',
    attributes: [],
    children: [{ kind: 'svg', tag: 'g', attributes: [], source }],
    source,
  };
  assert.throws(
    () => validateComponent(ir),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, 'ir-shape');
      assert.deepEqual(error.source, source);
      assert.match(error.message, /Invalid svg children/);
      return true;
    }
  );

  const hostileKind = Object.create(null);
  ir.view = {
    kind: 'svg',
    tag: 'svg',
    attributes: [],
    children: [{ kind: hostileKind, source }],
    source,
  };
  assert.throws(
    () => validateComponent(ir),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, 'ir-shape');
      assert.deepEqual(error.source, source);
      assert.match(error.message, /Invalid SVG child <object>/);
      return true;
    }
  );
});

test('pure cycles report the closing use and the exact active binding path', () => {
  const ir = fixture();
  const derived = (id) => ({ kind: 'derived', id });
  const closing = { ...source, start: 24, end: 39 };
  const leaf = behavior('shared', 'number', 'pure', [
    returns(number()),
    returns(derived('shared')),
  ]);
  const outer = behavior('outer', 'number', 'pure', [returns(derived('left'))]);
  const left = behavior('left', 'number', 'pure', [
    returns({
      kind: 'bin',
      op: 'add',
      left: derived('shared'),
      right: { kind: 'call', fn: 'right', args: [] },
    }),
  ]);
  const right = behavior('right', 'number', 'pure', [
    { ...stmt('call', { effect: 'invoke', fn: 'left', args: [] }), source: closing },
    returns(derived('shared')),
  ]);
  ir.behaviors.push(outer, leaf, left, right);
  ir.projections.push({ name: 'value', fn: 'outer' });
  assert.throws(
    () => validateComponent(ir),
    (error) => {
      assert.equal(error.code, 'pure-cycle');
      assert.deepEqual(error.source, closing);
      assert.deepEqual(error.bindings, [ir.id, 'left', 'right', 'left']);
      return true;
    }
  );
  right.body.shift();
  const analysis = analyzeComponent(ir, 'react').bodies.get(ir.id);
  assert.deepEqual(analysis.behaviors.get('left').calls, new Set(['shared', 'right']));
  leaf.body[0] = returns(derived('shared'));
  rejects(ir, 'pure-cycle');
});

test('recursive helpers retain the dependency path back to a derivation', () => {
  const ir = fixture();
  const call = (fn) => ({ kind: 'call', fn, args: [number()] });
  const read = (id) => ({ kind: 'derived', id });
  const helper = (id, param, value) =>
    behavior(id, 'number', 'pure', [returns(value)], [binding(param, 'number')]);
  const first = helper('first', 'x', {
    kind: 'bin',
    op: 'add',
    left: call('second'),
    right: read('total'),
  });
  const second = helper('second', 'y', call('first'));
  const total = behavior('total', 'number', 'pure', [returns(call('second'))]);
  ir.behaviors.push(
    behavior('outer', 'number', 'pure', [returns(call('first'))]),
    first,
    second,
    total
  );
  ir.projections.push({ name: 'value', fn: 'outer' });
  assert.throws(
    () => validateComponent(ir),
    (error) => {
      assert.equal(error.code, 'pure-cycle');
      assert.deepEqual(error.bindings, [ir.id, 'total', 'second', 'first', 'total']);
      return true;
    }
  );
});

test('enum selection follows the returned prop through helpers, independent of dependency hints', () => {
  const ir = fixture();
  ir.props.push({ ...binding('choice', 'text'), options: ['a', 'b'] });
  const read = behavior('read', 'text', 'pure', [returns({ kind: 'prop', id: 'choice' })]);
  ir.behaviors.push(
    read,
    behavior('select', 'text', 'pure', [returns({ kind: 'derived', id: 'read' })])
  );
  ir.view.children.push({
    kind: 'geometry-choice',
    selector: 'select',
    source,
    cases: ['a', 'b'].map((key) => ({ key, children: [], source })),
  });
  const analysis = analyzeComponent(ir, 'react').bodies.get(ir.id);
  assert.deepEqual([...analysis.behaviors.get('select').reads], ['choice']);
  ir.behaviors.at(-1).dependencies = ['choice'];
  const remap = {
    kind: 'cond',
    test: { kind: 'bin', op: 'eq', left: { kind: 'prop', id: 'choice' }, right: text('a') },
    then: text('b'),
    else: text('a'),
  };
  read.body = [returns(remap)];
  assert.deepEqual(
    [...analyzeComponent(ir, 'react').bodies.get(ir.id).behaviors.get('select').reads],
    ['choice']
  );
  remap.else = text('outside');
  rejects(ir, 'ir-shape');
  read.body = [returns(text('outside'))];
  rejects(ir, 'ir-shape');
});

test('a branch keeps sequential locals and does not leak them into siblings or the parent', () => {
  const then = [
    stmt('let', { binding: binding('candidate', 'number'), value: number() }),
    stmt('set', { target: 'count', value: local('candidate') }),
  ];
  const branch = stmt('if', { test: bool(true), then, else: [] });
  assert.doesNotThrow(() => validateComponent(fixture([branch])));
  then[0].binding.type = 'text';
  then[0].value = text('wrong');
  rejects(fixture([branch]), 'type-mismatch');
  then[0].binding.type = 'number';
  then[0].value = number();
  branch.else.push(stmt('set', { target: 'count', value: local('candidate') }));
  rejects(fixture([branch]));
  branch.else = [];
  rejects(fixture([branch, stmt('set', { target: 'count', value: local('candidate') })]));
});

test('an observer must watch a nullary read even when it calls a parameterized helper', () => {
  const count = { kind: 'state', id: 'count' };
  const ir = fixture([stmt('emit', { target: 'changed', value: count })]);
  ir.behaviors.push(
    behavior(
      'offsetCount',
      'number',
      'pure',
      [returns({ kind: 'bin', op: 'add', left: count, right: local('offset') })],
      [binding('offset', 'number')]
    ),
    behavior('readCount', 'number', 'pure', [
      returns({ kind: 'call', fn: 'offsetCount', args: [number()] }),
    ])
  );
  const observer = {
    watched: ['readCount'],
    fn: 'run',
    source: { ...source, start: 40, end: 70 },
  };
  ir.observers = [observer];
  validateComponent(ir);

  observer.watched = ['offsetCount'];
  assert.throws(() => validateComponent(ir), {
    name: 'ComponentIRDiagnostic',
    code: 'wrong-arity',
    category: 'invalid-ir',
    source: observer.source,
    bindings: [ir.id],
  });
});

test('parameter and observer declarations require their own fields and dense indexed records', () => {
  const inherited = (item) => Object.setPrototypeOf(new Array(1), [item]);
  const parameter = binding('item', 'number');
  const read = behavior('read', 'number', 'pure', [returns(number())]);
  const observer = { watched: ['read'], fn: 'run', source };
  for (const mutate of [
    (ir) => (ir.behaviors[1].params = inherited(parameter)),
    (ir) => (ir.behaviors[1].params = [Object.create(parameter)]),
    (ir) => {
      const run = ir.behaviors[1];
      delete run.params;
      Object.setPrototypeOf(run, { params: [] });
    },
    (ir) => (ir.observers = inherited(observer)),
    (ir) => (ir.observers = [{ ...observer, watched: inherited('read') }]),
    (ir) =>
      (ir.observers = [Object.assign(Object.create({ fn: 'run' }), { watched: ['read'], source })]),
    (ir) =>
      (ir.observers = [Object.assign(Object.create({ watched: ['read'] }), { fn: 'run', source })]),
  ]) {
    const ir = fixture();
    ir.behaviors.push(read);
    mutate(ir);
    rejects(ir, 'ir-shape');
  }
});

test('custom array traversal cannot hide a duplicate parameter or an invalid watched read', () => {
  const ir = fixture();
  const params = [binding('item', 'text'), binding('item', 'number')];
  params[Symbol.iterator] = function* () {
    yield params[0];
  };
  ir.behaviors[1].params = params;
  rejects(ir, 'ir-shape');

  ir.behaviors[1].params = [];
  ir.behaviors.push(behavior('read', 'number', 'pure', [returns(number())]));
  const watched = ['missing'];
  watched[Symbol.iterator] = function* () {
    yield 'read';
  };
  ir.observers = [{ watched, fn: 'run', source }];
  rejects(ir, 'unknown-binding');
});

test('conditions, signals and arithmetic obey their declared value domains', () => {
  rejects(fixture([stmt('if', { test: number(), then: [], else: [] })]), 'type-mismatch');
  rejects(fixture([stmt('emit', { target: 'changed', value: text('wrong') })]), 'type-mismatch');
  rejects(
    fixture([
      stmt('set', {
        target: 'count',
        value: { kind: 'bin', op: 'add', left: number(), right: bool(false) },
      }),
    ]),
    'type-mismatch'
  );
  rejects(
    fixture([
      stmt('set', {
        target: 'count',
        value: { kind: 'cond', test: bool(true), then: number(), else: text('wrong') },
      }),
    ]),
    'type-mismatch'
  );
});

test('literal expressions and defaults reject the same malformed values without coercion', () => {
  for (const value of [
    { kind: 'text', value: '\ud800' },
    { kind: 'bool', value: 0 },
    { kind: 'number', bits: 1000000000000000 },
    { kind: 'number', bits: '000' },
    { kind: 'tokens', values: [''] },
    { kind: 'tokens', values: ['bad token'] },
    { kind: 'tokens', values: ['\udfff'] },
    { kind: 'tokens', values: Object.setPrototypeOf(new Array(1), ['inherited']) },
  ]) {
    const ir = fixture();
    ir.props.push({ ...binding('input', value.kind), default: value });
    rejects(ir, 'ir-shape');
    ir.props = [];
    ir.behaviors.push(behavior('read', value.kind, 'pure', [returns({ kind: 'lit', value })]));
    rejects(ir, 'ir-shape');
  }
  const list = fixture();
  list.types.push({ kind: 'text-list', source });
  list.behaviors.push(
    behavior('read', 'data:0', 'pure', [
      returns({ kind: 'list', type: 'data:0', items: new Array(1) }),
    ])
  );
  rejects(list, 'ir-shape');
});

test('defaults respect presence, singleton and enum domains and payloads cannot replace a tag', () => {
  const ir = fixture();
  ir.types.push(
    { kind: 'presence', value: 'text', source },
    { kind: 'text-literal', value: 'x', source }
  );
  for (const prop of [
    { ...binding('mode', 'text'), options: ['x'], default: bool(false).value },
    { ...binding('optional', 'data:0'), default: text('x').value },
    { ...binding('fixed', 'data:1'), default: text('y').value },
  ])
    rejects({ ...ir, props: [prop] }, 'type-mismatch');
  for (const options of [[], ['\udfff'], new Array(1)])
    rejects({ ...ir, props: [{ ...binding('mode', 'text'), options }] }, 'ir-shape');
  ir.types.push(
    { kind: 'record', fields: [binding('kind', 'text')], source },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [{ tag: 'ok', payload: 'data:2', source }],
      source,
    }
  );
  rejects(ir, 'ir-shape');
});

test('return types and all successful return paths are verified', () => {
  const ir = fixture();
  ir.behaviors.push(behavior('compute', 'number', 'pure', [returns(text('wrong'))]));
  rejects(ir, 'type-mismatch');
  ir.behaviors.at(-1).body = [returns()];
  rejects(ir, 'type-mismatch');
  ir.behaviors.at(-1).body = [
    stmt('if', { test: bool(true), then: [returns(number())], else: [] }),
  ];
  rejects(ir, 'type-mismatch');
  ir.behaviors.at(-1).body.push(returns(number()));
  assert.doesNotThrow(() => validateComponent(ir));
});

test('tag refinements follow immutable nested paths, aliases and surviving branch scopes', () => {
  const ir = fixture();
  ir.types.push(
    { kind: 'record', fields: [{ name: 'value', type: 'number', source }], source },
    { kind: 'record', fields: [{ name: 'error', type: 'text', source }], source },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'ok', payload: 'data:0', source },
        { tag: 'err', payload: 'data:1', source },
      ],
      source,
    },
    {
      kind: 'record',
      fields: [
        { name: 'outcome', type: 'data:2', source },
        { name: 'other', type: 'data:2', source },
      ],
      source,
    }
  );
  const field = (value, name) => ({ kind: 'field', value, field: name });
  const outcome = () => field(local('snapshot'), 'outcome');
  const tag = () => ({ kind: 'tag', value: outcome() });
  const readValue = () => field(outcome(), 'value');
  const isOk = (value = tag()) => ({ kind: 'bin', op: 'eq', left: value, right: text('ok') });
  const nested = behavior(
    'nested',
    'number',
    'pure',
    [returns({ kind: 'cond', test: isOk(), then: readValue(), else: number() })],
    [binding('snapshot', 'data:3')]
  );
  ir.behaviors.push(nested);
  assert.doesNotThrow(() => validateComponent(ir));
  const other = field(local('snapshot'), 'other');
  nested.body = [
    returns({
      kind: 'cond',
      test: { kind: 'bin', op: 'and', left: isOk(), right: isOk({ kind: 'tag', value: other }) },
      then: { kind: 'bin', op: 'add', left: readValue(), right: field(other, 'value') },
      else: number(),
    }),
  ];
  assert.doesNotThrow(() => validateComponent(ir));
  nested.body = [
    stmt('let', { binding: binding('kind', 'text'), value: tag() }),
    returns({ kind: 'cond', test: isOk(local('kind')), then: readValue(), else: number() }),
  ];
  assert.doesNotThrow(() => validateComponent(ir));
  nested.body = [
    stmt('if', { test: isOk(), then: [], else: [returns(number())] }),
    returns(readValue()),
  ];
  assert.doesNotThrow(() => validateComponent(ir));
  nested.body[1].value = field(field(local('snapshot'), 'other'), 'value');
  rejects(ir, 'type-mismatch');
  nested.body = [returns(readValue())];
  rejects(ir, 'type-mismatch');
});

test('authored nested tagged reads remain valid through realization', () => {
  const result = authoredSource(
    new URL('./fixtures/authoring-flutter-composite/nested-tagged.proto.ts.txt', import.meta.url),
    'NestedTaggedProbe',
    'NestedTaggedProbe'
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.doesNotThrow(() =>
    validateComponent(analyzeComponent(result.component, 'react').ir, { realized: true })
  );
});

test('statement helper calls have checked arity, argument types and phase', () => {
  const call = stmt('call', { fn: 'helper', args: [], effect: 'invoke' });
  const ir = fixture([call]);
  ir.behaviors.push(behavior('helper', 'unit', 'action', [], [binding('value', 'number')]));
  rejects(ir, 'wrong-arity');
  call.args = [text('wrong')];
  rejects(ir, 'type-mismatch');
  call.args = [number()];
  assert.doesNotThrow(() => validateComponent(ir));
  ir.behaviors[1].phase = 'pure';
  ir.actions = [];
  rejects(ir, 'illegal-effect');
});

test('unknown types, fields, operations and statement kinds fail closed', () => {
  const ir = fixture();
  ir.props.push(binding('integer', 'integer'));
  rejects(ir, 'ir-shape');
  ir.props = [];
  ir.behaviors[1].body = [
    stmt('let', {
      binding: binding('value', 'number'),
      value: {
        kind: 'field',
        value: number(),
        field: 'missing',
      },
    }),
  ];
  rejects(ir, 'type-mismatch');
  ir.behaviors[1].body[0].value = { kind: 'capOp', cap: 'clock', op: 'invented', args: [] };
  rejects(ir, 'ir-shape');
  ir.behaviors[1].body = [stmt('invented')];
  rejects(ir, 'ir-shape');
});

test('list construction has a checked schema and checks every member', () => {
  const ir = fixture();
  ir.types.push({ kind: 'text-list', source });
  const list = { kind: 'list', type: 'data:0', items: [text('first'), text('second')] };
  ir.behaviors.push(behavior('labels', 'data:0', 'pure', [returns(list)]));
  assert.doesNotThrow(() => validateComponent(ir));
  list.items[1] = number();
  rejects(ir, 'type-mismatch');
  list.items[1] = text('second');
  list.type = 'text';
  rejects(ir, 'type-mismatch');
  delete list.type;
  rejects(ir, 'type-mismatch');
  Object.setPrototypeOf(list, { type: 'data:0' });
  rejects(ir, 'type-mismatch');
});

test('a task receives the checked numeric length of the indexed list argument', () => {
  const labels = { kind: 'list', type: 'data:0', items: [text('first')] };
  const read = { kind: 'call', fn: 'labels', args: [labels] };
  const length = { kind: 'capOp', cap: 'list', op: 'length', args: [read], source };
  const start = stmt('call', { fn: 'worker', effect: 'start', args: [length] });
  const ir = fixture([start]);
  ir.types.push({ kind: 'text-list', source });
  ir.tasks.push({ fn: 'worker', policy: 'latest', source });
  ir.behaviors.push(
    behavior('labels', 'data:0', 'pure', [returns(local('items'))], [binding('items', 'data:0')]),
    behavior(
      'worker',
      'unit',
      'task',
      [stmt('set', { target: 'count', value: local('size') })],
      [binding('size', 'number')]
    )
  );
  const expressionTypes = new Map();
  validateComponent(ir, { expressionTypes });
  assert.equal(expressionTypes.get(read), 'data:0');
  assert.equal(expressionTypes.get(length), 'number');

  read.args = new Array(1);
  rejects(ir, 'ir-shape');
  read.args = [labels];
  start.args = Object.setPrototypeOf(new Array(1), [length]);
  rejects(ir, 'ir-shape');
  start.args = [length];
  length.args = [number()];
  length.args[Symbol.iterator] = function* () {
    yield read;
  };
  rejects(ir, 'type-mismatch');
});

test('call arguments must be own expressions checked against the indexed parameter type', () => {
  const call = stmt('call', { fn: 'accept', args: [number()] });
  const ir = fixture([call]);
  const params = [binding('item', 'number')];
  ir.behaviors.push(behavior('accept', 'unit', 'action', [], params));
  for (const value of [Object.assign([], number()), Object.create(number())]) {
    call.args = [value];
    rejects(ir, 'ir-shape');
  }
  delete call.args;
  Object.setPrototypeOf(call, { args: [number()] });
  rejects(ir, 'ir-shape');

  call.args = [text('wrong type')];
  params.map = () => ['text'];
  rejects(ir, 'type-mismatch');
});

test('realized operand types cannot contain a missing or inherited slot', () => {
  for (const operands of [new Array(1), Object.setPrototypeOf(new Array(1), ['number'])]) {
    const ir = fixture([stmt('effect-slot', { id: 'slot', name: 'send', operands })]);
    rejects(ir, 'ir-shape', { realized: true });
  }
});

test('checked types are available to lowering without re-inference', () => {
  const value = { kind: 'bin', op: 'add', left: number(), right: number() };
  const ir = fixture([stmt('set', { target: 'count', value })]);
  const expressionTypes = new Map();
  validateComponent(ir, { expressionTypes });
  assert.equal(expressionTypes.get(value), 'number');
  assert.equal(expressionTypes.get(value.left), 'number');
  assert.equal(expressionTypes.get(value.right), 'number');
});

test('nested typed equality checks each occurrence once in its own component', () => {
  const read = { kind: 'state', id: 'count' };
  const compare = (operandType, right) => {
    let test = { kind: 'bin', op: 'eq', operandType, left: read, right };
    for (let i = 0; i < 8; i++)
      test = { kind: 'bin', op: 'neq', operandType: 'bool', left: test, right: bool(false) };
    return stmt('if', { test, then: [], else: [] });
  };
  const ir = fixture([compare('number', number())]);
  const child = fixture([compare('text', text('child'))]);
  child.id = 'inner';
  child.fields[0].binding.type = 'text';
  child.behaviors[0] = behavior('initial', 'text', 'init', [returns(text('child'))]);
  ir.components.push(child);
  const occurrences = [];
  class CheckedTypes extends Map {
    set(expr, type) {
      if (expr === read) occurrences.push(type);
      return super.set(expr, type);
    }
  }
  const expressionTypes = new CheckedTypes();
  validateComponent(ir, { expressionTypes });
  assert.deepEqual(occurrences, ['number', 'text']);
  assert.equal(expressionTypes.get(child.behaviors[1].body[0].test), 'bool');
  child.behaviors[1].body = [compare('text', number())];
  rejects(ir, 'type-mismatch');
  child.behaviors[1].body = [compare('number', number())];
  rejects(ir, 'type-mismatch');
  child.behaviors[1].body = [compare('number', local('missing'))];
  rejects(ir, 'unknown-binding');
  child.behaviors[1].body = [];
  child.behaviors[1].dependencies = ['changed'];
  rejects(ir, 'unknown-binding');
});

test('a dotted local cannot borrow the presence refinement of a nested field', () => {
  const ir = fixture();
  ir.types.push(
    { kind: 'presence', value: 'number', source },
    { kind: 'record', fields: [{ name: 'part', type: 'data:0', source }], source }
  );
  const nested = () => ({ kind: 'field', value: local('row'), field: 'part' });
  const payload = { kind: 'field', value: nested(), field: 'value' };
  const test = {
    kind: 'bin',
    op: 'and',
    left: bool(true),
    right: { kind: 'hasValue', value: nested() },
  };
  ir.behaviors.push(
    behavior(
      'choose',
      'number',
      'pure',
      [returns({ kind: 'cond', test, then: payload, else: number() })],
      [binding('row', 'data:1'), binding('row.part', 'data:0')]
    )
  );
  const expressionTypes = new Map();
  validateComponent(ir, { expressionTypes });
  assert.equal(expressionTypes.get(payload), 'number');
  payload.value = local('row.part');
  rejects(ir, 'type-mismatch', { expressionTypes });
});

test('one prepared read reaches early and fallthrough commits with independent operands', () => {
  const read = { kind: 'state', id: 'count' };
  const ir = fixture([
    stmt('emit', { target: 'changed', value: read }),
    stmt('set', { target: 'count', value: number() }),
    stmt('if', { test: local('early'), then: [returns()], else: [] }),
    stmt('emit', { target: 'after', value: read }),
  ]);
  ir.signals.push(binding('after', 'number'));
  ir.behaviors[1].params.push(binding('early', 'bool'));
  const before = structuredClone(ir);
  const body = analyzeComponent(ir, 'gpui').ir.behaviors[1].body;
  assert.deepEqual(ir, before);
  const live = body.filter((s) => s.kind !== 'effect-slot');
  assert.deepEqual(
    live.map((s) => s.kind),
    ['let', 'set', 'if', 'let', 'commit', 'return']
  );
  const [first, , branch, second, late] = live;
  const early = branch.then[0];
  assert.equal(early.kind, 'commit');
  assert.deepEqual([early.fields, late.fields], [['count'], ['count']]);
  // Both effects belong to the outermost block, so neither needs a slot that may stay empty.
  assert.deepEqual([first.value, second.value], [read, read]);
  assert.notEqual(first.value, second.value);
  assert.notEqual(first.binding.id, second.binding.id);
  const delivery = (commit) =>
    commit.effects.map((effect) => [effect.target, effect.guard, effect.value]);
  const captured = (target, { binding }) => [target, undefined, { kind: 'ref', id: binding.id }];
  assert.deepEqual(delivery(early), [captured('changed', first)]);
  assert.deepEqual(delivery(late), [captured('changed', first), captured('after', second)]);
  assert.notEqual(early.effects[0].value, late.effects[0].value);
});

test('extern discovery retains the first path and still validates later bodies', () => {
  const start = stmt('call', { fn: 'work', effect: 'start', args: [] });
  const ir = fixture([start]);
  ir.externs.push({
    binding: binding('load', 'unit'),
    name: 'load',
    params: [],
    effect: 'after-state-commit',
    lifetime: 'task',
    async: true,
    targets: ['react'],
  });
  ir.tasks.push({ fn: 'work', policy: 'latest', source });
  ir.behaviors.push(
    behavior('work', 'unit', 'task', [stmt('await', { extern: 'load', args: [] })])
  );
  const child = structuredClone(ir);
  child.id = 'inner';
  ir.components.push(child);
  const expected = [{ extern: ir.externs[0], source, callPath: ['strict', 'run', 'work', 'load'] }];
  assert.deepEqual(validateComponent(ir), expected);
  assert.deepEqual(analyzeComponent(ir).reachedExterns, expected);
  child.behaviors[2].body[0].extern = 'missing';
  rejects(ir, 'unknown-binding');
});

test('commit nodes are limited to realized IR and retain normal effect validation', () => {
  const commit = stmt('commit', {
    fields: ['count'],
    effects: [stmt('emit', { target: 'changed', value: number() })],
  });
  const ir = fixture([commit]);
  rejects(ir, 'ir-shape');
  assert.doesNotThrow(() => validateComponent(ir, { realized: true }));
  commit.fields = ['missing'];
  rejects(ir, 'unknown-binding', { realized: true });
  commit.fields = ['count'];
  commit.effects[0].value = text('wrong');
  rejects(ir, 'type-mismatch', { realized: true });
  commit.effects = [stmt('set', { target: 'count', value: number() })];
  rejects(ir, 'ir-shape', { realized: true });
});

test('realized commits validate their own indexed fields and signal operands', () => {
  const signal = stmt('emit', { target: 'changed', value: number() });
  const commit = stmt('commit', { fields: ['count'], effects: [signal] });
  const rejectCommit = (input, code = 'ir-shape') =>
    rejects(fixture([input]), code, { realized: true });
  const inherited = (record, key) => {
    const copy = { ...record };
    delete copy[key];
    return Object.setPrototypeOf(copy, { [key]: record[key] });
  };
  for (const key of ['fields', 'effects']) {
    rejectCommit(inherited(commit, key));
    rejectCommit({ ...commit, [key]: Object.setPrototypeOf(new Array(1), commit[key]) });
  }
  for (const key of ['kind', 'target', 'value'])
    rejectCommit({ ...commit, effects: [inherited(signal, key)] });
  rejectCommit({ ...commit, fields: [Symbol('state')] });
  rejectCommit({ ...commit, effects: [{ ...signal, value: null }] });

  const fields = ['missing'];
  fields[Symbol.iterator] = function* () {
    yield 'count';
  };
  rejectCommit({ ...commit, fields }, 'unknown-binding');
  const effects = [{ ...signal, value: text('wrong') }];
  effects[Symbol.iterator] = function* () {
    yield signal;
  };
  rejectCommit({ ...commit, effects }, 'type-mismatch');
});

test('a unit return may omit its expression but cannot supply null', () => {
  rejects(fixture([stmt('return', { value: null })]), 'ir-shape');
});

test('realized signal, task and capability effects require the explicit commit scope', () => {
  const signal = stmt('emit', { target: 'changed', value: number() });
  const start = stmt('call', { fn: 'worker', effect: 'start', args: [number()] });
  const cancel = stmt('call', { fn: 'worker', effect: 'cancel', args: [] });
  const capability = stmt('call', {
    fn: 'focusSelf',
    effect: 'cap',
    cap: 'anatomy',
    op: 'focusSelf',
    args: [],
  });
  for (const effect of [signal, start, cancel, capability]) {
    assert.throws(
      () => validateComponent(fixture([effect]), { realized: true }),
      /Realized effects must occur inside a commit/
    );
    assert.throws(
      () =>
        validateComponent(fixture([stmt('if', { test: bool(true), then: [effect], else: [] })]), {
          realized: true,
        }),
      /Realized effects must occur inside a commit/
    );
  }
  const ir = fixture([stmt('commit', { fields: [], effects: [signal, start, cancel] })]);
  ir.behaviors.push(behavior('worker', 'unit', 'task', [], [binding('input', 'number')]));
  ir.tasks.push({ fn: 'worker', policy: 'latest', source });
  assert.doesNotThrow(() => validateComponent(ir, { realized: true }));
  const effects = ir.behaviors[1].body[0].effects;
  for (const key of ['fn', 'effect']) {
    const copy = { ...start };
    delete copy[key];
    effects[1] = Object.setPrototypeOf(copy, { [key]: start[key] });
    rejects(ir, 'ir-shape', { realized: true });
  }
  effects[1] = start;
  start.args[0] = text('wrong');
  rejects(ir, 'type-mismatch', { realized: true });
});

test('realized action helpers must be expanded while pure helper calls remain valid', () => {
  const invoke = stmt('call', { fn: 'helper', effect: 'invoke', args: [] });
  const ir = fixture([invoke]);
  ir.behaviors.push(behavior('helper', 'unit', 'action', []));
  assert.throws(() => validateComponent(ir, { realized: true }), /unexpanded action helper/);
  delete invoke.effect;
  assert.throws(() => validateComponent(ir, { realized: true }), /unexpanded action helper/);
  ir.behaviors.at(-1).phase = 'pure';
  assert.doesNotThrow(() => validateComponent(ir, { realized: true }));
  ir.behaviors.at(-1).phase = 'action';
  ir.behaviors.at(-1).body = [
    stmt('set', { target: 'count', value: number() }),
    stmt('emit', { target: 'changed', value: number() }),
  ];
  assert.doesNotThrow(() =>
    validateComponent(analyzeComponent(ir, 'react').ir, { realized: true })
  );
});

function focusDomainFixture() {
  const ir = fixture();
  ir.domains = [
    {
      kind: 'focus',
      focused: binding('focused', 'bool'),
      focusVisible: binding('focusVisible', 'bool'),
      source,
    },
  ];
  ir.capabilities.push({ kind: 'focus', inputs: [], source });
  ir.behaviors.push({
    ...behavior('isFocused', 'bool', 'pure', [returns({ kind: 'state', id: 'focused' })]),
    dependencies: ['focused'],
  });
  ir.projections.push({ name: 'isFocused', fn: 'isFocused' });
  return ir;
}

function immediatePresenceFixture() {
  const ir = fixture([stmt('emit', { target: 'changed', value: number() })]);
  ir.actions = [];
  ir.behaviors.push(
    behavior('visible', 'bool', 'pure', [returns(bool(true))]),
    behavior('duration', 'number', 'pure', [returns(number())])
  );
  ir.capabilities.push({
    kind: 'presence',
    mode: 'immediate',
    inputs: [
      { name: 'present', fn: 'visible', source },
      { name: 'duration', fn: 'duration', source },
    ],
    source,
  });
  return ir;
}

test('cleanup remains reachable when immediate presence drops its duration input', () => {
  const ir = immediatePresenceFixture();
  assert.equal(materializeBodyDeclarations(ir), ir);
  const unmounted = ['run'];
  const own = analyzeComponent({ ...ir, unmounted });
  const expected = own.bodies.get(ir.id).reachedBehaviors;
  assert.ok(expected.has('run'));
  assert.ok(!expected.has('duration'));
  for (const input of [
    Object.setPrototypeOf({ ...ir }, { unmounted }),
    Object.defineProperty({ ...ir }, 'unmounted', { value: unmounted }),
  ]) {
    const lowered = analyzeComponent(input);
    assert.deepEqual(lowered.bodies.get(ir.id).reachedBehaviors, expected);
    assert.deepEqual(lowered.ir.unmounted, ['run']);
    assert.equal(Object.prototype.propertyIsEnumerable.call(input, 'unmounted'), false);
  }
});

test('hidden mount declarations survive immediate presence trimming and domain lowering', () => {
  for (const ir of [immediatePresenceFixture(), { ...fixture(), actions: [], domains: [] }]) {
    const mounted = ['run'];
    const own = analyzeComponent({ ...ir, mounted });
    const expected = own.bodies.get(ir.id).reachedBehaviors;
    assert.ok(expected.has('run'));
    for (const input of [
      Object.setPrototypeOf({ ...ir }, { mounted }),
      Object.defineProperty({ ...ir }, 'mounted', { value: mounted }),
    ]) {
      const unit = analyzeComponent(input);
      assert.deepEqual(unit.ir.mounted, mounted);
      assert.deepEqual(unit.bodies.get(ir.id).reachedBehaviors, expected);
      assert.equal(Object.prototype.propertyIsEnumerable.call(input, 'mounted'), false);
    }
  }
});

test('copying inherited cleanup preserves hidden required body and module declarations', () => {
  const ir = immediatePresenceFixture();
  const { view } = ir;
  delete ir.view;
  Object.setPrototypeOf(ir, { view, unmounted: ['run'] });
  for (const key of ['id', 'capabilities', 'behaviors', 'components', 'version', 'source'])
    Object.defineProperty(ir, key, { enumerable: false });
  const unit = analyzeComponent(ir);
  assert.equal(unit.ir.view, view);
  assert.ok(unit.bodies.get(ir.id).reachedBehaviors.has('run'));
  assert.equal(Object.hasOwn(ir, 'view'), false);
  assert.equal(Object.getOwnPropertyDescriptor(ir, 'capabilities').enumerable, false);
});

test('presence trimming keeps hidden callbacks on native hosts', () => {
  const ir = immediatePresenceFixture();
  const use = ir.capabilities[0];
  const at = { ...source, start: 61, end: 83 };
  const inherited = Object.setPrototypeOf({ ...use, source: at }, { callback: 'run' });
  const hidden = Object.defineProperties(
    { ...use, source: at },
    {
      callback: { value: 'run' },
      kind: { enumerable: false },
      inputs: { enumerable: false },
      source: { enumerable: false },
    }
  );
  for (const cap of [inherited, hidden]) {
    const input = { ...ir, capabilities: [cap] };
    assert.equal(analyzeComponent(input, 'gpui').ir.capabilities[0].callback, 'run');
    assert.throws(() => analyzeComponent(input, 'flutter'), {
      name: 'ComponentIRDiagnostic',
      category: 'backend-missing',
      code: 'host-lowering',
      message: /does not implement presence callbacks/,
      source: at,
      bindings: [ir.id, 'run'],
    });
  }
});

test('materializing cleanup never writes through an inherited descriptor', () => {
  const ir = fixture();
  const unmounted = ['run'];
  const previous = Object.getOwnPropertyDescriptor(Object.prototype, 'unmounted');
  let writes = 0;
  const prepared = [];
  try {
    for (const descriptor of [
      { value: unmounted },
      { get: () => unmounted, set: () => writes++ },
    ]) {
      Object.defineProperty(Object.prototype, 'unmounted', { ...descriptor, configurable: true });
      prepared.push(materializeBodyDeclarations(ir));
    }
  } finally {
    if (previous) Object.defineProperty(Object.prototype, 'unmounted', previous);
    else delete Object.prototype.unmounted;
  }
  assert.equal(writes, 0);
  assert.deepEqual(
    prepared.map((body) => body.unmounted),
    [['run'], ['run']]
  );
  assert.equal(Object.hasOwn(ir, 'unmounted'), false);
});

test('domain lowering preserves hidden child cleanup and inherited module declarations', () => {
  const ir = fixture();
  const families = [
    {
      id: 'controls',
      debugName: 'Controls',
      roles: [{ name: 'root', focusSelf: false, states: [], actions: [] }],
      source,
    },
  ];
  Object.setPrototypeOf(ir, { families });
  const child = focusDomainFixture();
  child.id = 'inner';
  child.name = 'Inner';
  child.actions = [];
  const { domains } = child;
  delete child.domains;
  Object.setPrototypeOf(child, { domains, mounted: ['run'] });
  Object.defineProperty(child, 'unmounted', { value: ['run'] });
  Object.defineProperty(child.capabilities[0], 'kind', { enumerable: false });
  ir.components.push(child);

  const direct = lowerDomains(ir);
  assert.equal(direct.families, families);
  assert.equal(direct.components[0].fields[0].binding, domains[0].focused);
  assert.equal(direct.components[0].capabilities[0].kind, 'focus');
  assert.deepEqual(direct.components[0].unmounted, ['run']);
  assert.deepEqual(direct.components[0].mounted, ['run']);
  const unit = analyzeComponent(ir);
  assert.ok(unit.bodies.get(child.id).reachedBehaviors.has('run'));
  assert.equal(unit.ir.families, families);
  assert.equal(Object.hasOwn(child, 'domains'), false);
});

test('adding the focus publisher preserves hidden and inherited handle commands', () => {
  const ir = focusDomainFixture();
  const meta = Object.create({ blurCommand: 'blurSelf' });
  Object.defineProperty(meta, 'command', { value: 'focusSelf' });
  ir.capabilities[0].meta = meta;

  const unit = analyzeComponent(ir, 'react');
  const focus = unit.ir.capabilities[0].meta;
  assert.equal(focus.command, 'focusSelf');
  assert.equal(focus.blurCommand, 'blurSelf');
  assert.ok(unit.bodies.get(ir.id).reachedBehaviors.has(focus.publish));
  assert.equal(Object.hasOwn(meta, 'publish'), false);
});

test('domain initializers and publisher parameters retain hidden binding types and origins', () => {
  const ir = focusDomainFixture();
  const at = { ...source, start: 81, end: 93 };
  Object.defineProperties(ir.domains[0].focused, {
    type: { enumerable: false },
    source: { value: at, enumerable: false },
  });

  const lowered = analyzeComponent(ir).ir;
  const init = lowered.behaviors.find((fn) => fn.binding.id === lowered.fields[0].init);
  const publish = lowered.capabilities[0].meta.publish;
  const publisher = lowered.behaviors.find((fn) => fn.binding.id === publish);
  for (const generated of [init.binding, publisher.params[0]]) {
    assert.equal(generated.type, 'bool');
    assert.deepEqual(generated.source, at);
  }
});

test('declared domains admit typed reads and dependencies before lowering, but never source writes', () => {
  const ir = focusDomainFixture();
  const expressionTypes = new Map();
  assert.doesNotThrow(() => validateComponent(ir, { expressionTypes }));
  assert.equal(expressionTypes.get(ir.behaviors.at(-1).body[0].value), 'bool');
  rejects(ir, 'ir-shape', { realized: true });
  ir.behaviors[1].body.push(stmt('set', { target: 'focused', value: bool(true) }));
  rejects(ir, 'illegal-effect');
});

test('domain declarations share binding uniqueness and require matching capabilities', () => {
  let ir = focusDomainFixture();
  ir.domains[0].focused.id = 'count';
  rejects(ir, 'ir-shape');
  ir = focusDomainFixture();
  ir.domains[0].focused.type = 'text';
  rejects(ir, 'type-mismatch');
  ir = focusDomainFixture();
  ir.domains.push(ir.domains[0]);
  rejects(ir, 'ir-shape');
  ir = focusDomainFixture();
  ir.capabilities = [];
  rejects(ir, 'ir-shape');
  ir = focusDomainFixture();
  ir.capabilities[0].meta = { publish: 'run' };
  rejects(ir, 'ir-shape');
});

test('preference declarations validate keys, distinct entries and text values', () => {
  const ir = fixture();
  ir.domains = [
    {
      kind: 'preferences',
      entries: [{ key: 'preference.reducedMotion', binding: binding('motion', 'text') }],
      source,
    },
  ];
  ir.capabilities.push({ kind: 'preferences', inputs: [], source });
  ir.behaviors.push(
    behavior('motionValue', 'text', 'pure', [returns({ kind: 'state', id: 'motion' })])
  );
  assert.doesNotThrow(() => validateComponent(ir));
  ir.domains[0].entries[0].key = 'preference.invented';
  rejects(ir, 'ir-shape');
  ir.domains[0].entries[0].key = 'preference.reducedMotion';
  ir.domains[0].entries[0].binding.type = 'bool';
  rejects(ir, 'type-mismatch');
  ir.domains[0].entries[0].binding.type = 'text';
  ir.domains[0].entries.push({
    key: 'preference.reducedMotion',
    binding: binding('alsoMotion', 'text'),
  });
  rejects(ir, 'ir-shape');
});

test('capability inputs must be zero-argument pure behaviors and callbacks must be actions', () => {
  const ir = fixture();
  const input = behavior('disabled', 'bool', 'pure', [returns(bool(false))]);
  ir.behaviors.push(input);
  ir.capabilities.push({
    kind: 'accessible',
    inputs: [{ name: 'disabled', fn: 'disabled', source }],
    source,
  });
  assert.doesNotThrow(() => validateComponent(ir));
  input.phase = 'action';
  rejects(ir, 'invalid-phase');
  input.phase = 'pure';
  input.params.push(binding('unexpected', 'bool'));
  rejects(ir, 'wrong-arity');
  input.params = [];
  ir.capabilities[0].callback = 'disabled';
  rejects(ir, 'invalid-phase');
  ir.capabilities[0].callback = 'missing';
  rejects(ir);
});

test('input responses must declare their own prevent-default operation', () => {
  const ir = fixture();
  ir.behaviors.push(behavior('prevent', 'bool', 'pure', [returns(bool(true))]));
  const at = { ...source, start: 67, end: 84 };
  const connection = { event: 'key.down', fn: 'run', source: at };
  for (const response of [
    { when: 'prevent' },
    { kind: 'stop-propagation', when: 'prevent' },
    Object.setPrototypeOf({ when: 'prevent' }, { kind: 'prevent-default' }),
  ]) {
    ir.connections = [{ ...connection, response }];
    assert.throws(() => validateComponent(ir), {
      name: 'ComponentIRDiagnostic',
      code: 'ir-shape',
      category: 'invalid-ir',
      source: at,
      message: /Input response kind must be prevent-default/,
    });
  }
});

test('capabilities reject undeclared callbacks, modes, input names and metadata', () => {
  for (const capability of [
    { kind: 'focus', callback: 'run' },
    { kind: 'focus', meta: { unknown: true } },
    { kind: 'focus', meta: null },
    { kind: 'focus', meta: [] },
    { kind: 'focus', mode: '' },
    { kind: 'accessible', meta: { role: 44 } },
    { kind: 'accessible', meta: { nameFromContent: 'false' } },
    { kind: 'accessible', meta: { nameFromContent: false } },
    { kind: 'control-label', meta: { naming: 'yes' } },
    { kind: 'control-label', meta: { kind: 'target' } },
    { kind: 'control-label', meta: { naming: true } },
    { kind: 'control-label', meta: { activation: false } },
  ]) {
    const ir = fixture();
    ir.capabilities = [{ inputs: [], ...capability, source }];
    rejects(ir, 'ir-shape');
  }
  const ir = fixture();
  ir.capabilities = [{ kind: 'focus', inputs: [{ name: 'toString', fn: 'run', source }], source }];
  rejects(ir, 'type-mismatch');
});

test('self and part focus requests require static, well-formed focus options at the call', () => {
  const at = { ...source, start: 32, end: 65 };
  for (const cap of ['focus', 'anatomy']) {
    const ir = fixture();
    const params = [binding('options', 'text')];
    const receiver = [];
    if (cap === 'focus') {
      ir.capabilities.push({ kind: 'focus', inputs: [], source });
    } else {
      const role = { name: 'item', states: [], actions: [], focusSelf: true, source };
      ir.families = [{ id: 'list', debugName: 'List', roles: [role], source }];
      ir.types.push({ kind: 'part', family: 'list', role: 'item', source });
      params.push(binding('target', 'data:0'));
      receiver.push(local('target'));
    }
    const call = {
      kind: 'call',
      fn: `${cap}.focusSelf`,
      effect: 'cap',
      cap,
      op: 'focusSelf',
      args: receiver,
      source: at,
    };
    ir.behaviors.push(behavior('request', 'unit', 'action', [call], params));
    validateComponent(ir);
    for (const options of [
      {},
      { reason: 'programmatic' },
      { reason: 'keyboard', preventScroll: false },
      { reason: 'pointer', preventScroll: true },
    ]) {
      call.args = [...receiver, text(JSON.stringify(options))];
      validateComponent(ir);
    }
    for (const invalid of [
      local('options'),
      text('{'),
      text('null'),
      text('[]'),
      text('"keyboard"'),
      text('{"reason":"mouse"}'),
      text('{"preventScroll":"false"}'),
      text('{"preventScroll":true,"extra":1}'),
    ]) {
      call.args = [...receiver, invalid];
      assert.throws(() => validateComponent(ir), {
        name: 'ComponentIRDiagnostic',
        code: 'ir-shape',
        category: 'invalid-ir',
        message: /focusSelf option/,
        source: at,
      });
    }
  }
});

test('动态焦点请求只接受合法的 reason 和布尔 preventScroll', () => {
  for (const cap of ['focus', 'anatomy']) {
    const ir = fixture();
    const fields = [binding('reason', 'text'), binding('preventScroll', 'bool')];
    ir.types.push({ kind: 'record', fields, source });
    const params = [binding('requestOptions', 'data:0')];
    const args = [local('requestOptions')];
    if (cap === 'focus') ir.capabilities.push({ kind: 'focus', inputs: [], source });
    else {
      const role = { name: 'item', states: [], actions: [], focusSelf: true, source };
      ir.families = [{ id: 'list', debugName: 'List', roles: [role], source }];
      ir.types.push({ kind: 'part', family: 'list', role: 'item', source });
      params.push(binding('target', 'data:1'));
      args.unshift(local('target'));
    }
    const call = {
      kind: 'call',
      fn: `${cap}.focusSelf`,
      effect: 'cap',
      cap,
      op: 'focusSelf',
      args,
      source,
    };
    ir.behaviors.push(behavior('request', 'unit', 'action', [call], params));
    validateComponent(ir);
    for (const field of [
      binding('extra', 'bool'),
      binding('preventScroll', 'text'),
      binding('reason', 'bool'),
    ]) {
      ir.types[0].fields = [field];
      rejects(ir, 'type-mismatch');
    }
    ir.types[0].fields = [binding('reason', 'text')];
    args[args.length - 1] = {
      kind: 'record',
      type: 'data:0',
      fields: [{ name: 'reason', value: text('mouse') }],
    };
    rejects(ir, 'type-mismatch');
  }
});

test('a parent roving provider cannot supply a child command in Flutter', () => {
  const ir = fixture();
  ir.capabilities.push({ kind: 'focusRoving', inputs: [], source });
  const move = stmt('call', {
    fn: 'focusRoving.focusNext',
    effect: 'cap',
    cap: 'focusRoving',
    op: 'focusNext',
    args: [],
  });
  const child = fixture([move]);
  child.id = 'child';
  ir.components.push(child);
  assert.throws(() => emitFlutter(ir), {
    code: 'ir-shape',
    category: 'invalid-ir',
    message: /focusRoving\.focusNext requires a focusRoving provider/,
    bindings: [child.id],
    source: move.source,
  });
  child.capabilities.push({ kind: 'focusRoving', inputs: [], source });
  validateComponent(ir);
});

test('roving configuration accepts typed patches and checks their field domains', () => {
  const configure = stmt('call', {
    fn: 'focusRoving.configure',
    effect: 'cap',
    cap: 'focusRoving',
    op: 'configure',
    args: [local('patch')],
  });
  const ir = fixture([configure]);
  ir.capabilities.push({ kind: 'focusRoving', inputs: [], source });
  const fields = [
    { name: 'entry', type: 'data:0', source },
    { name: 'orientation', type: 'text', source },
    { name: 'loop', type: 'bool', source },
  ];
  ir.types.push(
    { kind: 'text-literal', value: 'active', source },
    { kind: 'record', fields, source }
  );
  ir.behaviors[1].params.push(binding('patch', 'data:1'));
  validateComponent(ir);
  fields[2].type = 'text';
  rejects(ir, 'type-mismatch');
  fields[2].type = 'bool';
  fields[2].name = 'toString';
  rejects(ir, 'type-mismatch');
  fields[2].name = 'loop';
  ir.types[0].value = 'arrow';
  rejects(ir, 'type-mismatch');
  ir.types[0].value = 'active';
  const orientation = { name: 'orientation', value: text('both') };
  configure.args = [
    {
      kind: 'record',
      type: 'data:1',
      fields: [
        orientation,
        { name: 'loop', value: bool(false) },
        { name: 'entry', value: text('active') },
      ],
    },
  ];
  validateComponent(ir);
  orientation.value = text('sideways');
  rejects(ir, 'type-mismatch');
  configure.args = [text('{}')];
  rejects(ir, 'type-mismatch');
  configure.args = [];
  rejects(ir, 'ir-shape');
});

test('domain publishers have checked behavior references and host callback signatures', () => {
  const focus = fixture();
  const focusPublisher = behavior(
    'publishFocus',
    'unit',
    'action',
    [],
    [binding('focused', 'bool'), binding('visible', 'bool')]
  );
  focus.behaviors.push(focusPublisher);
  focus.capabilities.push({ kind: 'focus', inputs: [], meta: { publish: 'publishFocus' }, source });
  assert.doesNotThrow(() => validateComponent(focus));
  focusPublisher.params[0].type = 'text';
  rejects(focus, 'type-mismatch');
  focusPublisher.params[0].type = 'bool';
  focusPublisher.phase = 'pure';
  rejects(focus, 'invalid-phase');
  focusPublisher.phase = 'action';
  focus.capabilities[0].meta.publish = 'missing';
  rejects(focus);
  focus.capabilities[0].meta.publish = 42;
  rejects(focus, 'ir-shape');

  const preferences = fixture();
  const preferencesPublisher = behavior(
    'publishPreferences',
    'unit',
    'action',
    [],
    [binding('motion', 'text')]
  );
  preferences.behaviors.push(preferencesPublisher);
  const meta = { publish: 'publishPreferences', items: [{ key: 'preference.reducedMotion' }] };
  preferences.capabilities.push({ kind: 'preferences', inputs: [], meta, source });
  assert.doesNotThrow(() => validateComponent(preferences));
  meta.publish = 'missing';
  rejects(preferences);
  meta.publish = 'publishPreferences';
  preferencesPublisher.phase = 'pure';
  rejects(preferences, 'invalid-phase');
  preferencesPublisher.phase = 'action';
  preferencesPublisher.params[0].type = 'bool';
  rejects(preferences, 'type-mismatch');
  preferencesPublisher.params[0].type = 'text';
  preferencesPublisher.params.push(binding('extra', 'text'));
  rejects(preferences, 'wrong-arity');
  preferencesPublisher.params.pop();
  const [entry] = meta.items;
  const disguised = [{ key: 'preference.invented' }];
  disguised[Symbol.iterator] = function* () {
    yield entry;
  };
  for (const invalid of [
    Object.setPrototypeOf({ publish: meta.publish }, { items: meta.items }),
    { ...meta, items: Object.setPrototypeOf(new Array(1), meta.items) },
    { ...meta, items: [Object.create(entry)] },
    { ...meta, items: [{ key: Symbol('preference') }] },
    { ...meta, items: disguised },
  ]) {
    preferences.capabilities[0].meta = invalid;
    rejects(preferences, 'ir-shape');
  }
  preferences.capabilities[0].meta = meta;
  meta.items[0].key = 'preference.invented';
  rejects(preferences, 'ir-shape');
});

test('focus and preferences publishers remain private host entries', () => {
  const focus = fixture();
  focus.behaviors.push(
    behavior(
      'publishFocus',
      'unit',
      'action',
      [],
      [binding('focused', 'bool'), binding('visible', 'bool')]
    )
  );
  focus.capabilities.push({ kind: 'focus', inputs: [], meta: { publish: 'publishFocus' }, source });

  const preferences = fixture();
  preferences.behaviors.push(
    behavior('publishPreferences', 'unit', 'action', [], [binding('motion', 'text')])
  );
  preferences.capabilities.push({
    kind: 'preferences',
    inputs: [],
    meta: { publish: 'publishPreferences', items: [{ key: 'preference.reducedMotion' }] },
    source,
  });

  const rejectPrivate = (ir, id) => {
    assert.throws(
      () => validateComponent(ir),
      (error) => {
        assert.ok(error instanceof ComponentIRDiagnostic);
        assert.equal(error.code, 'illegal-effect', error.message);
        assert.equal(error.category, 'invalid-ir');
        assert.deepEqual(error.source, source);
        assert.deepEqual(error.bindings, [ir.id, id]);
        return true;
      }
    );
  };

  for (const [base, id, args] of [
    [focus, 'publishFocus', [bool(true), bool(false)]],
    [preferences, 'publishPreferences', [text('reduce')]],
  ]) {
    assert.doesNotThrow(() => validateComponent(base));

    const asAction = structuredClone(base);
    asAction.actions.push({ name: 'leak', fn: id });
    rejectPrivate(asAction, id);

    const asConnection = structuredClone(base);
    asConnection.connections = [{ event: 'press.commit', fn: id, source }];
    rejectPrivate(asConnection, id);

    const asBoundary = structuredClone(base);
    asBoundary.behaviors.push(behavior('open', 'bool', 'pure', [returns(bool(true))]));
    asBoundary.capabilities.push(
      { kind: 'overlay', inputs: [{ name: 'open', fn: 'open', source }], source },
      { kind: 'boundary', inputs: [], callback: id, source }
    );
    rejectPrivate(asBoundary, id);

    const asAccessible = structuredClone(base);
    asAccessible.capabilities.unshift({ kind: 'accessible', inputs: [], callback: id, source });
    rejectPrivate(asAccessible, id);

    const asDirectCall = structuredClone(base);
    asDirectCall.behaviors[1].body.push(stmt('call', { fn: id, args, effect: 'invoke' }));
    rejectPrivate(asDirectCall, id);
  }

  const asImageView = structuredClone(preferences);
  asImageView.behaviors.push(
    behavior('src', 'text', 'pure', [returns(text('a.png'))]),
    behavior('onStatus', 'unit', 'action', [], [binding('status', 'text')])
  );
  const imageView = {
    kind: 'image-view',
    inputs: [{ name: 'src', fn: 'src', source }],
    callback: 'onStatus',
    source,
  };
  asImageView.capabilities.push(imageView);
  asImageView.view = { kind: 'element', tag: 'native-control', children: [], source };
  assert.doesNotThrow(() => validateComponent(asImageView));
  imageView.callback = 'publishPreferences';
  rejectPrivate(asImageView, 'publishPreferences');
});

test('diagnostic category is explicit and independent of code substrings', () => {
  for (const code of ['unknown-text-reference', 'parent-context', 'numeric-record']) {
    assert.equal(new ComponentIRDiagnostic(code, source, 'Invalid IR.').category, 'invalid-ir');
  }
  assert.equal(
    new ComponentIRDiagnostic('host-lowering', source, 'Missing target.').category,
    'backend-missing'
  );
  assert.equal(
    new ComponentIRDiagnostic('text-kind', source, 'Invalid source.', [], 'source-invalid')
      .category,
    'source-invalid'
  );
});

test('malformed capability, anatomy, view and behavior shapes fail closed', () => {
  const family = (overrides = {}) => ({
    id: 'f',
    debugName: 'F',
    roles: [{ name: 'root', focusSelf: false, states: [], actions: [] }],
    source,
    ...overrides,
  });
  const cases = [
    [
      'capability metadata primitive',
      (ir) => ir.capabilities.push({ kind: 'focus', meta: 1, inputs: [], source }),
      /Capability meta must be an object/,
    ],
    [
      'capability metadata array',
      (ir) => ir.capabilities.push({ kind: 'focus', meta: [], inputs: [], source }),
      /Capability meta must be an object/,
    ],
    ['body id missing', (ir) => (ir.id = ''), /Component IR body requires a nonempty id/],
    [
      'body name missing',
      (ir) => (ir.name = undefined),
      /Component IR body requires a nonempty name/,
    ],
    [
      'signal binding name missing',
      (ir) => (ir.signals[0].name = ''),
      /Signal binding requires a nonempty name/,
    ],
    [
      'prop binding name missing',
      (ir) => ir.props.push({ id: 'p', type: 'text', source }),
      /Prop binding requires a nonempty name/,
    ],
    [
      'context key debugName missing',
      (ir) => ir.keys.push({ binding: binding('k', 'text'), source }),
      /Context key requires a debugName/,
    ],
    [
      'context key exportName empty',
      (ir) =>
        ir.keys.push({
          binding: binding('k', 'text'),
          debugName: 'k',
          exportName: '',
          source,
        }),
      /Context key exportName must be a nonempty string/,
    ],
    [
      'extern name missing',
      (ir) => ir.externs.push({ binding: binding('ext', 'unit'), params: [], targets: [], source }),
      /Extern requires a name/,
    ],
    [
      'duplicate component id',
      (ir) => ir.components.push(fixture()),
      /Duplicate component id strict/,
    ],
    [
      'duplicate anatomy family',
      (ir) => (ir.families = [family(), family()]),
      /Duplicate anatomy family f/,
    ],
    [
      'anatomy family debugName missing',
      (ir) => (ir.families = [family({ debugName: '' })]),
      /Anatomy family requires a debugName/,
    ],
    [
      'anatomy role name missing',
      (ir) => (ir.families = [family({ roles: [{}] })]),
      /Anatomy role requires a nonempty name/,
    ],
    [
      'anatomy role cardinality',
      (ir) => {
        const [role] = family().roles;
        ir.families = [family({ roles: [{ ...role, cardinality: { min: 2, max: 1, source } }] })];
      },
      /Invalid anatomy cardinality/,
    ],
    [
      'anatomy relation endpoint',
      (ir) => {
        const relation = { kind: 'contains', parent: 'root', child: 'missing', source };
        ir.families = [family({ relations: [relation] })];
      },
      /relation/i,
    ],
    [
      'anatomy role state name missing',
      (ir) =>
        (ir.families = [
          family({ roles: [{ name: 'root', focusSelf: false, states: [{}], actions: [] }] }),
        ]),
      /Anatomy role state requires a name/,
    ],
    [
      'anatomy role action params missing',
      (ir) =>
        (ir.families = [
          family({
            roles: [
              {
                name: 'root',
                focusSelf: false,
                states: [],
                actions: [{ name: 'act', params: null }],
              },
            ],
          }),
        ]),
      /params must be an array/,
    ],
    [
      'anatomy subscription entry',
      (ir) => {
        ir.families = [family()];
        ir.capabilities.push({
          kind: 'anatomy',
          meta: { family: 'f', role: 'root', subscriptions: [null] },
          inputs: [],
          source,
        });
      },
      /Invalid anatomy subscription/,
    ],
    [
      'preference metadata item',
      (ir) => {
        ir.behaviors.push(behavior('publisher', 'unit', 'action', [returns()]));
        ir.capabilities.push({
          kind: 'preferences',
          meta: { publish: 'publisher', items: [null] },
          inputs: [],
          source,
        });
      },
      /Invalid preference entry/,
    ],
    [
      'preference domain entry',
      (ir) => (ir.domains = [{ kind: 'preferences', entries: [null], source }]),
      /entries\[0\] must be an object/,
    ],
    ['domain entry nonobject', (ir) => (ir.domains = [null]), /domains\[0\] must be an object/],
    [
      'child prop entry',
      (ir) =>
        (ir.view.children = [
          { kind: 'child', component: 'strict', key: 'k', props: [null], source },
        ]),
      /Invalid child prop/,
    ],
    [
      'svg attribute entry',
      (ir) => (ir.view = { kind: 'svg', tag: 'svg', attributes: [null], children: [], source }),
      /Invalid svg attribute/,
    ],
    [
      'svg attribute name missing',
      (ir) =>
        (ir.view = {
          kind: 'svg',
          tag: 'svg',
          attributes: [{ fn: 'initial', source }],
          children: [],
          source,
        }),
      /SVG attribute requires a name/,
    ],
    [
      'geometry choice case key missing',
      (ir) =>
        (ir.view.children = [
          {
            kind: 'geometry-choice',
            selector: 'initial',
            cases: [{ children: [], source }],
            source,
          },
        ]),
      /Geometry choice case requires a key/,
    ],
    [
      'behavior statement entry',
      (ir) => (ir.behaviors[1].body = [null]),
      /body\[0\] must be an object/,
    ],
    [
      'if branches array',
      (ir) => (ir.behaviors[1].body = [stmt('if', { test: bool(true), then: null, else: [] })]),
      /Behavior body must be an array of statements/,
    ],
    [
      'scope body array',
      (ir) => (ir.behaviors[1].body = [stmt('scope', { label: 's', body: null })]),
      /Behavior body must be an array of statements/,
      { expanded: true },
    ],
    [
      'match cases array',
      (ir) =>
        (ir.behaviors[1].body = [
          stmt('match', { value: number(), cases: null, mode: 'presence' }),
        ]),
      /Match requires a case list/,
    ],
    [
      'let binding missing',
      (ir) => (ir.behaviors[1].body = [stmt('let', { binding: null, value: number() })]),
      /Binding must be an object/,
    ],
    [
      'return expression missing',
      (ir) => (ir.behaviors[1].body = [stmt('set', { target: 'count', value: null })]),
      /Expected an expression/,
    ],
    [
      'record fields missing',
      (ir) => (ir.behaviors[1].body = [returns({ kind: 'record', type: 'unit', source })]),
      /Record construction requires a field list/,
    ],
    [
      'capability operation args missing',
      (ir) =>
        (ir.behaviors[1].body = [
          returns({ kind: 'capOp', cap: 'clock', op: 'now', args: null, source }),
        ]),
      /Capability operation requires an argument list/,
    ],
    [
      'expression call args missing',
      (ir) =>
        (ir.behaviors[1].body = [returns({ kind: 'call', fn: 'initial', args: null, source })]),
      /Expression call requires an argument list/,
    ],
    [
      'statement call args missing',
      (ir) =>
        (ir.behaviors[1].body = [stmt('call', { fn: 'initial', args: null, effect: 'invoke' })]),
      /Statement call requires an argument list/,
    ],
    [
      'list items missing',
      (ir) => {
        ir.types.push({ kind: 'text-list', source });
        ir.behaviors.push(
          behavior('labels', 'data:0', 'pure', [
            returns({ kind: 'list', type: 'data:0', items: null, source }),
          ])
        );
      },
      /List construction requires an item list/,
    ],
    [
      'prepared values missing',
      (ir) => (ir.behaviors[1].body = [stmt('prepare', { slot: 'missing', values: null })]),
      /Prepared effects require a value list/,
      { realized: true },
    ],
    [
      'commit fields missing',
      (ir) => (ir.behaviors[1].body = [stmt('commit', { fields: null, effects: [] })]),
      /Commit fields must be an array/,
      { realized: true },
    ],
    [
      'both ways to hide a part',
      (ir) => {
        ir.behaviors.push(behavior('off', 'bool', 'pure', [returns(bool(false))]));
        ir.capabilities.push({
          kind: 'accessible',
          inputs: ['hidden', 'treeHidden'].map((name) => ({ name, fn: 'off', source })),
          source,
        });
      },
      /cannot declare both state\("hidden"\) and tree\(\{ hidden \}\)/,
    ],
  ];
  for (const [label, mutate, pattern, options] of cases) {
    const ir = fixture();
    mutate(ir);
    assert.throws(
      () => validateComponent(ir, options),
      (error) =>
        error instanceof ComponentIRDiagnostic &&
        error.code === 'ir-shape' &&
        error.category === 'invalid-ir' &&
        pattern.test(error.message) &&
        error.source?.file === source.file,
      label
    );
  }

  const located = fixture();
  located.view = {
    kind: 'element',
    tag: 'span',
    children: [{ kind: 'element', tag: 'not-a-tag', children: [] }],
    source,
  };
  assert.throws(
    () => validateComponent(located),
    (error) =>
      error instanceof ComponentIRDiagnostic &&
      error.code === 'ir-shape' &&
      /Invalid element tag/.test(error.message) &&
      error.source?.file === source.file
  );
});

test('the range of a deep selector chain reads each selector once', () => {
  const depth = 20;
  /** Selectors that return the one before in both branches, down to `first`. */
  const chain = (first) => {
    let reads = 0;
    const previous = (level) => returns({ kind: 'derived', id: `level${level - 1}` });
    const levels = Array.from({ length: depth }, (_, level) =>
      behavior(
        `level${level}`,
        'text',
        'pure',
        level === 0
          ? [returns(first)]
          : [stmt('if', { test: bool(true), then: [previous(level)], else: [previous(level)] })]
      )
    );
    const { body } = levels[0];
    Object.defineProperty(levels[0], 'body', { get: () => (reads++, body) });
    const ir = fixture();
    ir.props.push({ ...binding('free', 'text'), default: { kind: 'text', value: '' } });
    ir.behaviors.push(...levels);
    ir.capabilities.push({
      kind: 'accessible',
      inputs: [{ name: 'role', fn: `level${depth - 1}`, source }],
      source,
    });
    return { ir, reads: () => reads };
  };
  const known = chain(text('button'));
  validateComponent(known.ir);
  const wrong = chain(text('no-role'));
  assert.throws(() => validateComponent(wrong.ir), /Accessible role received invalid value/);
  const unknown = chain({ kind: 'prop', id: 'free' });
  validateComponent(unknown.ir);
  for (const { reads } of [known, wrong, unknown]) assert.ok(reads() < 10, `${reads()} reads`);
});
