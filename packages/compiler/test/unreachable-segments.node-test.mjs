import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { analyzeComponent } from '../src/middle.ts';
import { expandActionHelpers, ownExpressionOccurrences } from '../src/segments.ts';
import { emitReact } from '../src/targets/react.ts';
import { validateComponent } from '../src/targets/validate.ts';

const require = createRequire(import.meta.url);
const source = { file: 'unreachable-segments.proto.ts', start: 0, end: 1 };
const binding = (id, type) => ({ id, name: id, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const returns = (value) => ({ kind: 'return', value, source });
const call = (fn, ...args) => ({ kind: 'call', fn, args });
const behavior = (id, body, params = [], phase = 'pure', type = 'text') => ({
  binding: binding(id, type),
  phase,
  params,
  body,
  dependencies: [],
});
const component = (behaviors, types = [], children = []) => ({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
    source,
  },
  version: 6,
  id: 'TailProbe',
  name: 'TailProbe',
  source,
  types,
  keys: [],
  components: [],
  props: [],
  signals: [],
  fields: [],
  created: [],
  consumes: [],
  provides: [],
  capabilities: [],
  actions: [],
  tasks: [],
  externs: [],
  projections: [],
  behaviors,
  view: { kind: 'element', tag: 'span', source, children },
});
const types = [
  { kind: 'record', fields: [], source },
  {
    kind: 'tagged',
    discriminant: 'kind',
    cases: ['first', 'second'].map((tag) => ({ tag, payload: 'data:0', source })),
    source,
  },
  { kind: 'presence', value: 'text', source },
];
const match = (mode, tags, value = { kind: 'ref', id: 'choice' }) => ({
  kind: 'match',
  mode,
  value,
  cases: tags.map((tag) => ({ tag, body: [returns(text(tag))] })),
  source,
});

test('live occurrence copying prunes nested return/fail tails in root and child bodies', () => {
  const shared = text('shared');
  const tail = returns(text('dead'));
  const conditional = {
    kind: 'if',
    test: { kind: 'lit', value: { kind: 'bool', value: true } },
    then: [returns(shared), tail],
    else: [returns(shared), tail],
    source,
  };
  const ir = component([
    behavior('direct', [returns(shared), tail]),
    behavior('nested', [conditional, tail]),
    behavior('failure', [{ kind: 'fail', reason: 'stopped', source }, tail], [], 'action', 'unit'),
    behavior('partial', [{ ...conditional, else: [] }, tail]),
  ]);
  ir.components = [
    { ...component([behavior('initial', [conditional, tail], [], 'init')]), id: 'Child' },
  ];
  const snapshot = structuredClone(ir);
  const normalized = ownExpressionOccurrences(ir);
  assert.deepEqual(ir, snapshot, 'The semantic input remains unchanged.');
  assert.deepEqual(
    normalized.behaviors.map((fn) => fn.body.length),
    [1, 1, 1, 2]
  );
  assert.equal(normalized.components[0].behaviors[0].body.length, 1);
  const branch = normalized.behaviors[1].body[0];
  assert.equal(branch.then.length, 1);
  assert.equal(branch.else.length, 1);
  assert.notEqual(branch.then[0].value, branch.else[0].value);
  assert.notEqual(branch.then[0].value, shared);
  assert.notEqual(
    branch.then[0].value,
    normalized.components[0].behaviors[0].body[0].then[0].value
  );
});

test('only a fully covered checked match domain makes the following tail unreachable', () => {
  const cases = [
    ['tagged', 'data:1', ['first', 'second'], 1],
    ['tagged', 'data:1', ['first'], 2],
    ['presence', 'data:2', ['present', 'omitted'], 1],
    ['presence', 'data:2', ['present'], 2],
    ['tagged', 'data:1', [], 2],
  ];
  for (const [mode, type, tags, expected] of cases) {
    const ir = component(
      [behavior('choose', [match(mode, tags), returns(text('tail'))], [binding('choice', type)])],
      types
    );
    const expressionTypes = new Map();
    validateComponent(ir, { expressionTypes });
    assert.equal(
      ownExpressionOccurrences(ir, expressionTypes).behaviors[0].body.length,
      expected,
      `${mode}: ${tags.join(',')}`
    );
    assert.equal(
      ownExpressionOccurrences(ir).behaviors[0].body.length,
      2,
      'Without checked type evidence a match remains conservatively live.'
    );
  }
  const incompleteBranch = match('tagged', ['first', 'second']);
  incompleteBranch.cases[1].body = [];
  const ir = component(
    [behavior('choose', [incompleteBranch, returns(text('tail'))], [binding('choice', 'data:1')])],
    types
  );
  const expressionTypes = new Map();
  validateComponent(ir, { expressionTypes });
  assert.equal(ownExpressionOccurrences(ir, expressionTypes).behaviors[0].body.length, 2);
});

const overlappingDomains = [
  ...types,
  {
    ...types[1],
    cases: [...types[1].cases, { tag: 'third', payload: 'data:0', source }],
  },
];

test('a shared match keeps the fallthrough of its wider parameter in either declaration order', () => {
  const shared = match('tagged', ['first', 'second']);
  const choose = (id, type) =>
    behavior(id, [shared, returns(call('tail'))], [binding('choice', type)]);
  const narrow = choose('narrow', 'data:1');
  const wide = choose('wide', 'data:3');
  for (const order of [
    [wide, narrow],
    [narrow, wide],
  ]) {
    const ir = component(
      [
        behavior('tail', [returns(text('live'))]),
        ...order,
        behavior('render', [
          returns(
            call('wide', {
              kind: 'tagged',
              type: 'data:3',
              tag: 'third',
              payload: { kind: 'record', type: 'data:0', fields: [] },
            })
          ),
        ]),
      ],
      overlappingDomains,
      [{ kind: 'text', value: 'render', source }]
    );
    const expressionTypes = new Map();
    validateComponent(ir, { expressionTypes });
    const owned = ownExpressionOccurrences(ir, expressionTypes);
    const body = (id) => owned.behaviors.find((fn) => fn.binding.id === id).body;
    assert.deepEqual(
      body('wide').map((stmt) => stmt.kind),
      ['match', 'return']
    );
    assert.deepEqual(
      body('narrow').map((stmt) => stmt.kind),
      ['match']
    );
    assert.notEqual(body('wide')[0].value, body('narrow')[0].value);
    assert.ok(analyzeComponent(ir, 'react').bodies.get(ir.id).reachedBehaviors.has('tail'));
  }
});

test('direct action expansion fills only the unmatched tags in each lexical scope', () => {
  const shared = match('tagged', ['first', 'second']);
  for (const arm of shared.cases) arm.body = [{ kind: 'return', source }];
  const action = (id, type) =>
    behavior(
      id,
      [shared, { kind: 'fail', reason: 'third', source }],
      [binding('choice', type)],
      'action',
      'unit'
    );
  const ir = component([action('wide', 'data:3'), action('narrow', 'data:1')], overlappingDomains);
  const [wide, narrow] = expandActionHelpers(ir).behaviors;
  assert.deepEqual(
    wide.body[0].cases.map((arm) => arm.tag),
    ['first', 'second', 'third']
  );
  assert.equal(wide.body[1].kind, 'fail');
  assert.deepEqual(
    narrow.body[0].cases.map((arm) => arm.tag),
    ['first', 'second']
  );
  assert.equal(narrow.body.length, 1);
});

test('partial match fallthrough retains its helper and executes, while exhaustive matches omit dead helpers', () => {
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  for (const exhaustive of [false, true]) {
    const ir = component(
      [
        behavior('tail', [returns(text('tail'))]),
        behavior(
          'label',
          [match('tagged', exhaustive ? ['first', 'second'] : ['first']), returns(call('tail'))],
          [binding('choice', 'data:1')]
        ),
        ...['first', 'second'].map((tag) =>
          behavior(`render_${tag}`, [
            returns(
              call('label', {
                kind: 'tagged',
                type: 'data:1',
                tag,
                payload: { kind: 'record', type: 'data:0', fields: [] },
              })
            ),
          ])
        ),
      ],
      types,
      ['first', 'second'].map((tag) => ({ kind: 'text', value: `render_${tag}`, source }))
    );
    const unit = analyzeComponent(ir, 'react');
    assert.equal(unit.bodies.get(ir.id).reachedBehaviors.has('tail'), !exhaustive);
    const commonjs = ts.transpileModule(emitReact(ir), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', commonjs)(require, module, module.exports);
    assert.equal(
      renderToStaticMarkup(createElement(module.exports.TailProbe)),
      `<div data-pui-root-layout="block"><span>${exhaustive ? 'firstsecond' : 'firsttail'}</span></div>`
    );
  }
});
