import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { analyzeComponent } from '../src/middle.ts';
import { ownExpressionOccurrences } from '../src/segments.ts';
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
      exhaustive ? '<span>firstsecond</span>' : '<span>firsttail</span>'
    );
  }
});
