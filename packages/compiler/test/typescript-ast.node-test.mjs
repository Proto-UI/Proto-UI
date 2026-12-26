import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import * as tsAst from '../src/emit/typescript-ast.ts';
import {
  factory as f,
  lowerExpression,
  literalNode,
  printExpression,
  printFile,
  property,
  readonlyField,
  scalarType,
  sourceFile,
  textType,
  identifier,
  call,
  member,
} from '../src/emit/typescript-ast.ts';
import { ImportBag, NameAllocator } from '../src/emit/names.ts';
import { numberBits } from '../src/ir.ts';

const number = (value) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(value) } });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const bool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const binary = (op, left, right) => ({ kind: 'bin', op, left, right });
const invoke = (fn, ...args) => ({ kind: 'call', fn, args });
const operations = {
  reference: ({ id }) => identifier(id),
  invoke: (fn, args) => call(identifier(fn), args),
  equal: (_expr, left, right) =>
    f.createBinaryExpression(left, ts.SyntaxKind.EqualsEqualsEqualsToken, right),
  capability: () => {
    throw new Error('No test capability');
  },
  tagged: ({ type }) => ({
    discriminant: type === 'data:0' ? 'kind' : 'status',
    presence: type === 'data:0',
  }),
};
const constant = (name, initializer, type) =>
  f.createVariableStatement(
    [f.createModifier(ts.SyntaxKind.ExportKeyword)],
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(name, undefined, type, initializer)],
      ts.NodeFlags.Const
    )
  );
function execute(node, values = {}) {
  const input = printFile(sourceFile([constant('result', node)], 'expression.ts'));
  const emitted = ts.transpileModule(input, {
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  assert.deepEqual(emitted.diagnostics, []);
  const module = { exports: {} };
  new Function('module', 'exports', ...Object.keys(values), emitted.outputText)(
    module,
    module.exports,
    ...Object.values(values)
  );
  return module.exports.result;
}
async function checkTypes(t, source, declarations = '') {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-target-ast-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const entry = path.join(directory, 'entry.ts'),
    declared = path.join(directory, 'modules.d.ts');
  await writeFile(entry, source);
  await writeFile(declared, declarations);
  const program = ts.createProgram([entry, declared], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    []
  );
}

test('official nodes preserve precedence, short-circuiting and one-time operand evaluation', () => {
  const expression = binary(
    'div',
    binary('sub', number(20), binary('sub', number(4), number(1))),
    binary('add', number(2), number(1))
  );
  assert.equal(execute(lowerExpression(expression, operations)), 17 / 3);
  const log = [];
  const functions = {
    first: () => {
      log.push('first');
      return 2;
    },
    second: () => {
      log.push('second');
      return 3;
    },
    forbidden: () => {
      throw new Error('short-circuit was lost');
    },
  };
  assert.equal(
    execute(
      lowerExpression(binary('neq', invoke('first'), invoke('second')), operations),
      functions
    ),
    true
  );
  assert.deepEqual(log, ['first', 'second']);
  assert.equal(
    execute(lowerExpression(binary('or', bool(true), invoke('forbidden')), operations), functions),
    true
  );
  assert.equal(
    execute(
      lowerExpression(
        { kind: 'unary', op: 'not', value: binary('and', bool(true), bool(false)) },
        operations
      )
    ),
    true
  );
  const conditional = { kind: 'cond', test: bool(false), then: number(50), else: number(3) };
  assert.equal(execute(lowerExpression(binary('mul', conditional, number(7)), operations)), 21);
});

test('synthesized text literals preserve Unicode scalars, UTF-16 escapes and hazardous delimiters', () => {
  for (const value of [
    '中文𠮷🎼',
    'quote" slash\\ newline\n carriage\r tab\t',
    '\u2028\u2029',
    '</script>\0',
    '\ud800',
    '\udfff',
  ]) {
    const literal = literalNode({ kind: 'text', value });
    assert.equal(execute(literal), value);
    assert.equal(printExpression(literal).length > 0, true);
  }
  const called = member(
    f.createObjectLiteralExpression([
      property(
        'with-dash',
        f.createArrowFunction(
          undefined,
          undefined,
          [],
          undefined,
          undefined,
          f.createStringLiteral('𠮷')
        )
      ),
    ]),
    'with-dash'
  );
  assert.equal(execute(call(called)), '𠮷');
});

test('number factory nodes retain signed zero, NaN, infinities and binary64 edge values', () => {
  for (const value of [
    -0,
    0,
    -1,
    Number.NaN,
    Infinity,
    -Infinity,
    Number.MIN_VALUE,
    Number.MAX_VALUE,
    Number.EPSILON,
  ]) {
    const emitted = literalNode({ kind: 'number', bits: numberBits(value) });
    assert.equal(Object.is(execute(emitted), value), true, String(value));
    assert.equal(printExpression(emitted).length > 0, true, `printed ${value}`);
  }
  assert.equal(
    execute(lowerExpression(binary('div', number(1), number(-0)), operations)),
    -Infinity
  );
});

test('noncanonical NaN literals retain their declared payload bits and cannot shadow typed-array globals', () => {
  for (const bits of ['7ff8000000000042', 'fff80000000000ab']) {
    const result = execute(literalNode({ kind: 'number', bits }));
    assert.equal(Number.isNaN(result), true);
    assert.equal(numberBits(result), bits);
  }
  const names = new NameAllocator();
  assert.notEqual(names.take('BigUint64Array'), 'BigUint64Array');
  assert.notEqual(names.take('Float64Array'), 'Float64Array');
});

test('immutable records, lists and tagged values keep their values and synthesized types', async (t) => {
  const record = {
    kind: 'record',
    type: 'data:1',
    fields: [
      { name: 'label-with-dash', value: text('𠮷') },
      { name: 'count', value: number(3) },
    ],
  };
  const recordNode = lowerExpression(record, operations);
  const value = execute(recordNode);
  assert.deepEqual(value, { 'label-with-dash': '𠮷', count: 3 });
  assert.equal(Object.isFrozen(value), true);
  const present = lowerExpression(
    { kind: 'tagged', type: 'data:0', tag: 'present', payload: number(8) },
    operations
  );
  assert.deepEqual(execute(present), { kind: 'present', value: 8 });
  const omitted = lowerExpression(
    { kind: 'tagged', type: 'data:0', tag: 'omitted', payload: invoke('forbidden') },
    operations
  );
  assert.deepEqual(
    execute(omitted, {
      forbidden: () => {
        throw new Error('unused omitted payload');
      },
    }),
    { kind: 'omitted' }
  );
  const listNode = lowerExpression({ kind: 'list', items: [text('a'), text('b')] }, operations);
  assert.equal(Object.isFrozen(execute(listNode)), true);
  const typed = f.createSatisfiesExpression(
    f.createAsExpression(
      f.createObjectLiteralExpression([
        property('kind', f.createStringLiteral('present')),
        property('value', f.createAsExpression(f.createNumericLiteral(3), scalarType('number'))),
      ]),
      f.createTypeReferenceNode('const')
    ),
    f.createTypeLiteralNode([
      readonlyField('kind', textType('present')),
      readonlyField('value', scalarType('number')),
    ])
  );
  const genericIdentity = f.createArrowFunction(
    undefined,
    [f.createTypeParameterDeclaration(undefined, 'T', scalarType('text'))],
    [
      f.createParameterDeclaration(
        undefined,
        undefined,
        'value',
        undefined,
        f.createTypeReferenceNode('T')
      ),
    ],
    f.createTypeLiteralNode([readonlyField('result', f.createTypeReferenceNode('T'))]),
    undefined,
    f.createParenthesizedExpression(
      f.createObjectLiteralExpression([property('result', identifier('value'))])
    )
  );
  const file = sourceFile(
    [
      constant('value', present),
      constant(
        'kind',
        member(identifier('value'), 'kind'),
        f.createLiteralTypeNode(f.createStringLiteral('present'))
      ),
      constant('typed', typed),
      constant('typedFunction', genericIdentity),
    ],
    'typed.ts'
  );
  await checkTypes(t, printFile(file));
  assert.deepEqual(execute(typed), { kind: 'present', value: 3 });
  assert.deepEqual(execute(call(genericIdentity, [f.createStringLiteral('typed')])), {
    result: 'typed',
  });
});

test('record keys keep their own values even when the host gives a name special literal syntax', () => {
  const node = lowerExpression(
    {
      kind: 'record',
      type: 'data:1',
      fields: [
        { name: '__proto__', value: number(8) },
        { name: 'constructor', value: text('literal field') },
      ],
    },
    operations
  );
  const result = execute(node);
  assert.equal(Object.hasOwn(result, '__proto__'), true);
  assert.equal(result.__proto__, 8);
  assert.equal(result.constructor, 'literal field');
});

test('source maps keep both uses of a shared subtree and restore its leading comments', () => {
  const span = { file: 'source.proto.ts', start: 4, end: 11 };
  const read = tsAst.withOrigin(call(identifier('read'), []), span, 'current');
  ts.addSyntheticLeadingComment(read, ts.SyntaxKind.MultiLineCommentTrivia, 'kept', false);
  const file = sourceFile(
    [
      f.createExpressionStatement(
        call(identifier('log'), [f.createStringLiteral('__PUI_SM_0__'), read])
      ),
      f.createExpressionStatement(call(identifier('commit'), [read])),
    ],
    'panel.ts'
  );
  const plain = printFile(file);
  const { code, origins } = tsAst.printFileWithSourceMap(file);
  assert.equal(code, plain);
  assert.equal(printFile(file), plain);
  const lines = code.split('\n');
  assert.deepEqual(
    origins.map(({ generatedLine, generatedColumn, start, end, name }) => [
      generatedLine,
      generatedColumn,
      start,
      end,
      name,
    ]),
    [
      [1, lines[0].indexOf('read()') + 1, 4, 11, 'current'],
      [2, lines[1].indexOf('read()') + 1, 4, 11, 'current'],
    ]
  );
});

test('typescript-ast exposes no string-to-AST source-file re-parse bridge helpers', () => {
  assert.equal('hostExpression' in tsAst, false);
  assert.equal('hostStatements' in tsAst, false);
  assert.equal('hostType' in tsAst, false);
});

test('name allocation skips occupied suffixes without changing legacy names or scope isolation', () => {
  const reserved = ['x', 'x_2', 'x_4', 'next_3', '_v', 'return'];
  const actual = new NameAllocator(reserved);
  const used = new Set(reserved);
  const legacy = (hint, set) => {
    const base = hint.replace(/[^A-Za-z0-9_$]+/g, '_').replace(/^(\d)/, '_$1') || '_v';
    let name = base;
    for (let suffix = 2; set.has(name); suffix++) name = `${base}_${suffix}`;
    set.add(name);
    return name;
  };
  const hints = ['x', 'x_5', 'x', 'next', 'next_2', 'next', 'return', '你好', '', '9x', 'x_2'];
  for (let i = 0; i < 30; i++) {
    const hint = hints[i % hints.length];
    assert.equal(actual.take(hint), legacy(hint, used));
    const left = actual.scope(),
      right = actual.scope();
    const childNames = new Set(used);
    for (const h of hints) {
      const expected = legacy(h, childNames);
      assert.equal(left.take(h), expected);
      assert.equal(right.take(h), expected);
    }
  }
  const many = new NameAllocator([]);
  for (let i = 1; i <= 8000; i++) assert.equal(many.take('next'), i === 1 ? 'next' : `next_${i}`);
});

test('ImportBag declarations type-check and erase type-only defaults while retaining aliased values', async (t) => {
  const imports = new ImportBag(new NameAllocator());
  const shape = imports.addDefault('mixed-fixture', 'Shape', true);
  const extra = imports.add('mixed-fixture', 'Extra', 'Extra', true);
  const count = imports.add('mixed-fixture', 'count', 'count', true);
  assert.equal(
    imports.add('mixed-fixture', 'count'),
    count,
    'value use upgrades one named binding'
  );
  const dashed = imports.add('mixed-fixture', 'with-dash', 'dashed');
  imports.addDefault('only-types', 'Only', true);
  const printedImports = printFile(sourceFile(imports.declarations(), 'imports.ts'));
  const initializer = f.createObjectLiteralExpression([
    f.createPropertyAssignment(
      'size',
      f.createBinaryExpression(identifier(count), ts.SyntaxKind.PlusToken, identifier(dashed))
    ),
  ]);
  const file = sourceFile(
    [
      ...imports.declarations(),
      constant(
        'result',
        initializer,
        f.createIntersectionTypeNode([
          f.createTypeReferenceNode(shape),
          f.createTypeReferenceNode(extra),
        ])
      ),
    ],
    'imports.ts'
  );
  const source = printFile(file);
  await checkTypes(
    t,
    source,
    `declare module 'mixed-fixture' {
    export default interface Shape { size: number }
    export interface Extra { size: number }
    export const count: number;
    const dashed: number; export { dashed as 'with-dash' };
  }
  declare module 'only-types' { export default interface Only { size: number } }`
  );
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const requested = [],
    module = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      requested.push(name);
      if (name !== 'mixed-fixture') throw new Error('type-only import survived');
      return { count: 2, 'with-dash': 5 };
    },
    module,
    module.exports
  );
  assert.deepEqual(module.exports.result, { size: 7 });
  assert.deepEqual(requested, ['mixed-fixture']);
  const importFile = ts.createSourceFile(
    'imports.ts',
    printedImports,
    ts.ScriptTarget.Latest,
    true
  );
  assert.deepEqual(importFile.parseDiagnostics, []);
  assert.equal(importFile.statements.length, imports.declarations().length);
});
