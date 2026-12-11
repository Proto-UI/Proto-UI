import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { CodeWriter } from '@proto.ui/compiler/emit/code-writer';
import { createTsEmitContext, emitDataDecls } from '@proto.ui/compiler/emit/ts-common';
import { equals } from '../../core/src/authoring.ts';
import { emitBehavior } from './fixtures/emit-behavior.mjs';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-equals/parity.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-equals/tsconfig.json', import.meta.url)
);

function produce(body, declarations = '') {
  const source = `
    import { definePrototype, equals, createContextKey, createAnatomyFamily, tw } from '@proto.ui/core/authoring';
    ${declarations}
    export default definePrototype({ name: 'setup-equals', setup(def) {
      ${body}
      return view => view.el('div', {}, []);
    } });
  `;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  return produceComponentIR(program, { fileName: entry });
}

function registrations(body, declarations = '') {
  const result = produce(body, declarations);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component.props.map((p) => p.name);
}

function branch(name, comparison) {
  return `if (${comparison}) def.props.define({ ${name}_true: { type: 'boolean' } });
    else def.props.define({ ${name}_false: { type: 'boolean' } });`;
}

test('setup equality selects registrations using the Core scalar and composite rules', () => {
  const nanRecord = { value: NaN },
    nanList = [NaN];
  const cases = [
    ['zero', '0', '-0', +0, -0, true],
    ['nan', 'NaN', 'NaN', NaN, NaN, false],
    ['number', '3', '4', 3, 4, false],
    [
      'record',
      '{ x: 1, y: [2, -0] }',
      '{ y: [2, 0], x: 1 }',
      { x: 1, y: [2, -0] },
      { y: [2, 0], x: 1 },
      true,
    ],
    ['list', '[1, 2]', '[1, 3]', [1, 2], [1, 3], false],
    ['length', '[1]', '[1, 2]', [1], [1, 2], false],
    ['keys', '{ x: 1 }', '{ y: 1 }', { x: 1 }, { y: 1 }, false],
    [
      'brand',
      "{ __brand: 'ContextKey', debugName: 'a' }",
      "{ __brand: 'ContextKey', debugName: 'a' }",
      { __brand: 'ContextKey', debugName: 'a' },
      { __brand: 'ContextKey', debugName: 'a' },
      true,
    ],
    [
      'presence',
      "{ kind: 'present', value: 1 }",
      "{ kind: 'present', value: 1 }",
      { kind: 'present', value: 1 },
      { kind: 'present', value: 1 },
      true,
    ],
    [
      'option',
      "{ kind: 'none' }",
      "{ kind: 'some', value: 1 }",
      { kind: 'none' },
      { kind: 'some', value: 1 },
      false,
    ],
    [
      'result',
      "{ kind: 'ok', value: [1] }",
      "{ kind: 'ok', value: [1] }",
      { kind: 'ok', value: [1] },
      { kind: 'ok', value: [1] },
      true,
    ],
    ['nan_record', 'nanRecord', 'nanRecord', nanRecord, nanRecord, false],
    ['nan_list', 'nanList', 'nanList', nanList, nanList, false],
    [
      'null_proto',
      '{ __proto__: null, x: 1 }',
      '{ x: 1 }',
      { __proto__: null, x: 1 },
      { x: 1 },
      true,
    ],
  ];
  for (const [name, , , left, right, expected] of cases)
    assert.equal(equals(left, right), expected, `${name}: Core reference`);
  const props = registrations(
    cases
      .map(([name, left, right]) => branch(name, `equals<unknown>(${left}, ${right})`))
      .join('\n'),
    'const nanRecord = { value: NaN }; const nanList = [NaN];'
  );
  assert.deepEqual(
    props,
    cases.map(([name, , , , , expected]) => `${name}_${expected}`)
  );
});

test('setup equality preserves handles and opaque identities inside data from either realm', () => {
  const checks = [
    ['key_same', 'equals(k1, k1)', true],
    ['key_distinct', 'equals(k1, k2)', false],
    ['key_nested_same', 'equals({ key: k1 }, { key: k1 })', true],
    ['key_nested_distinct', 'equals({ key: k1 }, { key: k2 })', false],
    ['family_distinct', 'equals(f1, f2)', false],
    ['prop_same', 'equals(input.a, input.a)', true],
    ['prop_distinct', 'equals(input.a, input.b)', false],
    ['host_record', 'equals(input, { a: input.a, b: input.b })', true],
    ['host_record_changed', 'equals(input, { a: input.b, b: input.a })', false],
    ['state_same', 'equals(s1, s1)', true],
    ['state_distinct', 'equals(s1, s2)', false],
    ['opaque_same', 'equals(box, box)', true],
    ['opaque_distinct', 'equals(box, new Box())', false],
  ];
  const props = registrations(
    `
    const input = def.props.define({ a: { type: 'number' }, b: { type: 'number' } });
    const s1 = def.state.define<number>('s1', { initialize: () => 0 });
    const s2 = def.state.define<number>('s2', { initialize: () => 0 });
    ${checks.map(([name, expression]) => branch(name, expression)).join('\n')}
  `,
    `
    const k1 = createContextKey<number>('same'), k2 = createContextKey<number>('same');
    const f1 = createAnatomyFamily('same', { roles: { root: {} } });
    const f2 = createAnatomyFamily('same', { roles: { root: {} } });
    class Box { readonly value = 1; }
    const box = new Box();
  `
  );
  assert.deepEqual(props, ['a', 'b', ...checks.map(([name, , expected]) => `${name}_${expected}`)]);
});

test('token equality has the same value semantics during setup and in compiled derivations', () => {
  const checks = [
    ['same', 'equals(first, first)', true],
    ['equal', 'equals(first, second)', true],
    ['different', 'equals(first, third)', false],
    ['nested', 'equals({ style: first }, { style: second })', true],
    ['nested_different', 'equals({ style: first }, { style: third })', false],
  ];
  const result = produce(
    checks
      .map(
        ([name, expression]) =>
          `${branch(name, expression)} def.derive('${name}', () => ${expression});`
      )
      .join('\n'),
    "const first = tw('p-2'), second = tw('p-2'), third = tw('p-3');"
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.props.map((p) => p.name),
    checks.map(([name, , expected]) => `${name}_${expected}`)
  );
  const unit = analyzeComponent(result.component, 'react');
  const ctx = createTsEmitContext(unit, unit.ir, { target: 'react' });
  const output = new CodeWriter();
  const behaviors = checks.map(([name]) =>
    unit.ir.behaviors.find((fn) => fn.binding.name === name)
  );
  for (const behavior of behaviors) emitBehavior(ctx, behavior, output);
  emitDataDecls(ctx, output);
  const js = ts.transpileModule(output.toString(), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const actual = runInNewContext(
    `${js}\n[${behaviors.map((fn) => `${ctx.fnNames.get(fn.binding.id)}()`).join(', ')}]`
  );
  assert.deepEqual(
    [...actual],
    checks.map(([, , expected]) => expected)
  );
});

test('a record with token-shaped fields is not a StyleTokens argument', () => {
  const result = produce(branch('shape', "equals(tw('p-2'), { values: ['p-2'] })"));
  assert.equal(result.status, 'unavailable');
  assert.ok(result.diagnostics.some((d) => d.category === 'source-invalid'));
  const comparisons = [
    "equals<unknown>(tw('p-2'), { values: ['p-2'] })",
    "equals<unknown>({ values: ['p-2'] }, tw('p-2'))",
    "equals<unknown>({ style: tw('p-2') }, { style: { values: ['p-2'] } })",
    "equals<unknown>({ style: { values: ['p-2'] } }, { style: tw('p-2') })",
  ];
  assert.deepEqual(
    registrations(comparisons.map((expr, i) => branch(`shape${i}`, expr)).join('\n')),
    comparisons.map((_, i) => `shape${i}_false`)
  );
});
