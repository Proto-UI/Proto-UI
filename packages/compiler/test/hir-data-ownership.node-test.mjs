import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { walkStmts } from '../src/ir.ts';
import { analyzeComponent } from '../src/middle.ts';
import { NameAllocator } from '../src/emit/names.ts';
import { identifier, printExpression, printNode } from '../src/emit/typescript-ast.ts';
import {
  allocDataUsage,
  lowerCheckedEquality,
  lowerDataDeclarations,
} from '../src/emit/typescript-data.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';

const source = { file: 'hir-data-ownership.ts', start: 0, end: 1 };
const binding = (id, type) => ({ id, name: id, type, source });
const ret = (value) => ({ kind: 'return', ...(value ? { value } : {}), source });
const litText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const litBool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const litNum = (bits = '3ff0000000000000') => ({ kind: 'lit', value: { kind: 'number', bits } });
const litTokens = (values) => ({ kind: 'lit', value: { kind: 'tokens', values } });

function baseComponent(name, overrides = {}) {
  return {
    version: 6,
    rootSurface: {
      resolution: { kind: 'materialized' },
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
    id: name,
    name,
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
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
    behaviors: [],
    view: { kind: 'element', tag: 'span', children: [], source },
    ...overrides,
    rootSurface: {
      resolution: { kind: 'materialized' },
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
  };
}

function presenceMatchComponent(reverse = false) {
  const armBody = reverse
    ? [
        { kind: 'set', target: 'savedVal', value: { kind: 'ref', id: 'inner' }, source },
        { kind: 'set', target: 'savedOpt', value: { kind: 'ref', id: 'opt' }, source },
      ]
    : [
        { kind: 'set', target: 'savedOpt', value: { kind: 'ref', id: 'opt' }, source },
        { kind: 'set', target: 'savedVal', value: { kind: 'ref', id: 'inner' }, source },
      ];
  return baseComponent('MatchProbe', {
    types: [{ kind: 'presence', value: 'text', source }],
    fields: [
      { kind: 'state', binding: binding('savedOpt', 'data:0'), init: 'initOpt' },
      { kind: 'state', binding: binding('savedVal', 'text'), init: 'initVal' },
    ],
    actions: [{ name: 'capture', fn: 'capture' }],
    behaviors: [
      {
        binding: binding('initOpt', 'data:0'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [ret({ kind: 'tagged', type: 'data:0', tag: 'omitted', payload: litBool(false) })],
      },
      {
        binding: binding('initVal', 'text'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [ret(litText(''))],
      },
      {
        binding: binding('capture', 'unit'),
        phase: 'action',
        params: [binding('opt', 'data:0')],
        dependencies: ['savedOpt', 'savedVal'],
        body: [
          {
            kind: 'match',
            mode: 'presence',
            value: { kind: 'ref', id: 'opt' },
            source,
            cases: [
              { tag: 'present', binding: binding('inner', 'text'), body: armBody },
              { tag: 'omitted', body: [] },
            ],
          },
        ],
      },
    ],
  });
}

function nestedTaggedMatchComponent() {
  return baseComponent('NestedMatchProbe', {
    types: [
      { kind: 'presence', value: 'text', source },
      { kind: 'record', fields: [{ name: 'opt', type: 'data:0', source }], source },
      {
        kind: 'tagged',
        discriminant: 'kind',
        cases: [{ tag: 'ok', payload: 'data:1', source }],
        source,
      },
    ],
    fields: [
      { kind: 'state', binding: binding('savedOuter', 'data:2'), init: 'initOuter' },
      { kind: 'state', binding: binding('savedVal', 'text'), init: 'initVal' },
    ],
    actions: [{ name: 'capture', fn: 'capture' }],
    behaviors: [
      {
        binding: binding('initOuter', 'data:2'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [
          ret({
            kind: 'tagged',
            type: 'data:2',
            tag: 'ok',
            payload: {
              kind: 'record',
              type: 'data:1',
              fields: [
                {
                  name: 'opt',
                  value: {
                    kind: 'tagged',
                    type: 'data:0',
                    tag: 'omitted',
                    payload: litBool(false),
                  },
                },
              ],
            },
          }),
        ],
      },
      {
        binding: binding('initVal', 'text'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [ret(litText(''))],
      },
      {
        binding: binding('capture', 'unit'),
        phase: 'action',
        params: [binding('outer', 'data:2')],
        dependencies: ['savedOuter', 'savedVal'],
        body: [
          {
            kind: 'match',
            mode: 'tagged',
            discriminant: 'kind',
            value: { kind: 'ref', id: 'outer' },
            source,
            cases: [
              {
                tag: 'ok',
                binding: binding('payload', 'data:1'),
                body: [
                  {
                    kind: 'match',
                    mode: 'presence',
                    value: { kind: 'field', value: { kind: 'ref', id: 'payload' }, field: 'opt' },
                    source,
                    cases: [
                      {
                        tag: 'present',
                        binding: binding('inner', 'text'),
                        body: [
                          {
                            kind: 'set',
                            target: 'savedOuter',
                            value: { kind: 'ref', id: 'outer' },
                            source,
                          },
                          {
                            kind: 'set',
                            target: 'savedVal',
                            value: { kind: 'ref', id: 'inner' },
                            source,
                          },
                        ],
                      },
                      { tag: 'omitted', body: [] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
}

function rustFunction(sourceText, name) {
  const start = sourceText.indexOf(`fn ${name}(`);
  assert.notEqual(start, -1, name);
  let cursor = sourceText.indexOf('{', start),
    depth = 1;
  for (cursor++; depth && cursor < sourceText.length; cursor++) {
    if (sourceText[cursor] === '{') depth++;
    else if (sourceText[cursor] === '}') depth--;
  }
  return sourceText.slice(start, cursor);
}

test('computeLastUse keeps matched local roots live while borrowed arm bindings remain live', () => {
  const forward = analyzeComponent(presenceMatchComponent(false), 'gpui');
  const forwardLastUse = forward.bodies.get('MatchProbe').behaviors.get('capture').lastUse;
  const forwardWrites = new Map();
  walkStmts(forward.ir.behaviors.find((b) => b.binding.id === 'capture').body, (s) => {
    if (s.kind === 'set') forwardWrites.set(s.target, s.value);
  });
  assert.equal(forwardLastUse.has(forwardWrites.get('savedOpt')), false);
  assert.equal(forwardLastUse.has(forwardWrites.get('savedVal')), false);

  // Reverse order reads `inner` before moving `opt`, which remains NLL-valid as a move.
  const reverse = analyzeComponent(presenceMatchComponent(true), 'gpui');
  const reverseLastUse = reverse.bodies.get('MatchProbe').behaviors.get('capture').lastUse;
  const reverseWrites = new Map();
  walkStmts(reverse.ir.behaviors.find((b) => b.binding.id === 'capture').body, (s) => {
    if (s.kind === 'set') reverseWrites.set(s.target, s.value);
  });
  assert.equal(reverseLastUse.has(reverseWrites.get('savedOpt')), true);
  assert.equal(reverseLastUse.has(reverseWrites.get('savedVal')), false);

  // Nested tagged + field match propagates borrows transitively back to `outer`.
  const nested = analyzeComponent(nestedTaggedMatchComponent(), 'gpui');
  const nestedLastUse = nested.bodies.get('NestedMatchProbe').behaviors.get('capture').lastUse;
  const nestedWrites = new Map();
  walkStmts(nested.ir.behaviors.find((b) => b.binding.id === 'capture').body, (s) => {
    if (s.kind === 'set') nestedWrites.set(s.target, s.value);
  });
  assert.equal(nestedLastUse.has(nestedWrites.get('savedOuter')), false);
  assert.equal(nestedLastUse.has(nestedWrites.get('savedVal')), false);
});

test('emitted Rust match borrows compile and execute under rustc; moving while borrowed fails E0505', (t) => {
  const rustc = process.env.PUI_RUSTC ?? 'rustc';
  const available = spawnSync(rustc, ['--version'], { encoding: 'utf8' });
  if (available.error?.code === 'ENOENT') {
    t.skip('Rust compiler unavailable.');
    return;
  }
  assert.equal(available.status, 0, available.stderr);

  const root = mkdtempSync(path.join(tmpdir(), 'proto-hir-ownership-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const support = readFileSync(new URL('../support/gpui/src/lib.rs', import.meta.url), 'utf8');
  const outcomes = support.slice(
    support.indexOf('#[derive(Clone, Copy, Debug, PartialEq, Eq)]'),
    support.indexOf('use ActionOutcome::*;')
  );
  const ir = presenceMatchComponent(false);
  const rust = emitGpui(ir);
  const action = rustFunction(rust, '__pui_action_2');
  const harness = (body) => `mod p { ${outcomes} }
use p::{ActionOutcome, ActionOutcome::*};
type MatchProbeData0 = Option<String>;
struct Cx<T> { owner: std::marker::PhantomData<T> }
impl<T> Cx<T> { fn notify(&mut self) {} }
struct MatchProbe { field_0: MatchProbeData0, field_1: String }
impl MatchProbe { ${body} }
fn main() {
  let mut owner = MatchProbe { field_0: None, field_1: String::new() };
  let mut cx = Cx { owner: std::marker::PhantomData };
  assert_eq!(owner.__pui_action_2(&mut cx, Some("hello".into())), ActionOutcome::Committed);
  assert_eq!(owner.field_0.as_deref(), Some("hello"));
  assert_eq!(owner.field_1, "hello");
}`;

  const okFile = path.join(root, 'ok.rs'),
    okBin = path.join(root, 'ok');
  writeFileSync(okFile, harness(action));
  const okCompile = spawnSync(rustc, ['--edition=2021', okFile, '-o', okBin], { encoding: 'utf8' });
  assert.equal(okCompile.status, 0, okCompile.stderr);
  const okRun = spawnSync(okBin, [], { encoding: 'utf8' });
  assert.equal(okRun.status, 0, okRun.stderr);

  // Negative control: reverting the clone back to a move must trigger E0505.
  const brokenAction = action.replace(/(?:\(&arg_0\)|arg_0)\.clone\(\)/, 'arg_0');
  assert.notEqual(brokenAction, action, 'emitted action must clone the borrowed local');
  const badFile = path.join(root, 'bad.rs'),
    badBin = path.join(root, 'bad');
  writeFileSync(badFile, harness(brokenAction));
  const badCompile = spawnSync(rustc, ['--edition=2021', badFile, '-o', badBin], {
    encoding: 'utf8',
  });
  assert.notEqual(badCompile.status, 0);
  assert.match(badCompile.stderr, /E0505|cannot move out of/);
});

test('tokens and cross-domain scalar equality require valid operand domains and never fall back to ===', () => {
  const makeEqIr = (left, right, operandType) =>
    baseComponent('EqProbe', {
      props: [binding('a', 'tokens'), binding('b', 'tokens')],
      projections: [{ name: 'same', fn: 'same' }],
      behaviors: [
        {
          binding: binding('same', 'bool'),
          phase: 'pure',
          params: [],
          dependencies: ['a', 'b'],
          body: [
            ret({
              kind: 'bin',
              op: 'eq',
              left,
              right,
              ...(operandType !== undefined ? { operandType } : {}),
            }),
          ],
        },
      ],
    });

  // Missing operandType on tokens or cross-domain scalars must fail validation closed.
  for (const bad of [
    makeEqIr(litTokens(['a']), litTokens(['a'])),
    makeEqIr(litBool(true), litNum()),
  ]) {
    assert.throws(
      () => validateComponent(bad),
      (error) => error instanceof ComponentIRDiagnostic && error.code === 'type-mismatch'
    );
  }

  // Valid tokens equality lowers to structural sameTokens() in both native React and lowerCheckedEquality
  // (even if a direct caller strips operandType on an already-checked expression).
  const valid = makeEqIr({ kind: 'prop', id: 'a' }, { kind: 'prop', id: 'b' }, 'tokens');
  assert.doesNotThrow(() => validateComponent(valid));

  const reactSource = emitReact(valid);
  assert.match(
    reactSource,
    /function sameTokens\(/,
    'native React emits structural sameTokens helper'
  );
  assert.match(
    reactSource,
    /\bsameTokens\(/,
    'native React compares tokens via sameTokens, not ==='
  );

  const unit = analyzeComponent(valid, 'react');
  const eqExpr = unit.ir.behaviors.find((fn) => fn.binding.id === 'same').body[0].value;
  const stripped = { ...eqExpr, operandType: undefined };
  const strippedChecked = {
    ...unit,
    expressionTypes: new Map([
      ...unit.expressionTypes,
      [stripped, 'bool'],
      [stripped.left, 'tokens'],
      [stripped.right, 'tokens'],
    ]),
  };
  const names = new NameAllocator();
  const dataCtx = {
    ir: unit.ir,
    dataUsage: allocDataUsage(unit.ir, names),
    needSameTokens: false,
    sameTokensName: names.take('sameTokens'),
  };
  const loweredExpr = printExpression(
    lowerCheckedEquality(dataCtx, strippedChecked, stripped, identifier('a'), identifier('b'))
  );
  assert.equal(loweredExpr, 'sameTokens(a, b)');
  const decls = lowerDataDeclarations(dataCtx).map(printNode).join('\n');
  const harness = `${decls}\nexport function check(a: readonly string[], b: readonly string[]) { return ${loweredExpr}; }\n`;

  const runCheck = (code) => {
    const js = ts.transpileModule(code, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const sandbox = { exports: {} };
    vm.runInNewContext(js, sandbox);
    return sandbox.exports.check;
  };

  const check = runCheck(harness);
  assert.equal(check(Object.freeze(['a', 'b']), Object.freeze(['a', 'b'])), true);
  assert.equal(check(Object.freeze(['a', 'b']), Object.freeze(['a', 'c'])), false);

  // Negative control: reverting structural sameTokens(a, b) back to JS reference equality (a === b)
  // MUST fail value-equality semantics on distinct frozen token arrays with identical contents.
  const brokenCheck = runCheck(harness.replace('return sameTokens(a, b);', 'return a === b;'));
  assert.equal(
    brokenCheck(Object.freeze(['a', 'b']), Object.freeze(['a', 'b'])),
    false,
    'negative control: reference identity === must fail for distinct equal frozen token arrays'
  );
});
