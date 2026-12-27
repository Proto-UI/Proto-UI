import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';

const fixtureRoot = fileURLToPath(new URL('./fixtures/checked-ir-diagnostics/', import.meta.url));
const entry = path.join(fixtureRoot, 'main.ts');
const localHelper = path.join(fixtureRoot, 'helper.ts');
const nestedHelper = path.join(fixtureRoot, 'helpers/math.ts');
const externalHelper = path.resolve(fixtureRoot, '../shared/helper.ts');

const helperSource = `const add = ((a: number, b: number): number => a + b) as
  (a: number, b?: number) => number;
export function totalOf(value: number): number {
  return add(value);
}
`;

const entrySource = (imports, total) => `import { definePrototype } from '@proto.ui/core/authoring';
${imports}
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'panel', setup(def) {
  const props = def.props.define({ n: { type: 'number', default: 1 } });
  const total = def.derive('total', r => ${total});
  return r => r.get(total) === 11 ? 'y' : 'n';
} });
`;

function compile(files) {
  const overrides = Object.fromEntries(
    Object.entries(files).map(([file, text]) => [path.resolve(fixtureRoot, file), text])
  );
  overrides[path.join(fixtureRoot, 'tsconfig.json')] = '{}';
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: fixtureRoot,
    project: path.join(fixtureRoot, 'tsconfig.json'),
    sourceOverrides: overrides,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  return produceComponentIR(program, { fileName: entry, publicName: 'Panel' });
}

function checkedIrAtReturn(result, file) {
  assert.equal(result.status, 'unavailable', JSON.stringify(result.diagnostics));
  assert.equal(result.sourceClosure.complete, true);
  const [diagnostic] = result.diagnostics;
  assert.equal(diagnostic.ruleId, 'proto/checked-ir');
  assert.equal(diagnostic.code, 'wrong-arity');
  assert.equal(diagnostic.category, 'compiler-missing');
  assert.match(diagnostic.message, /^fn_[A-Za-z0-9_]+:\d+ expects 2 arguments, received 1\.$/);
  assert.deepEqual(diagnostic.location, { file, line: 4, column: 3, length: 18 });
  return diagnostic;
}

test('a checked-IR diagnostic in a uniquely named external helper keeps its authored location', () => {
  const result = compile({
    'main.ts': entrySource(
      "import { totalOf } from '../shared/helper';",
      'totalOf(r.get(props.n))'
    ),
    '../shared/helper.ts': helperSource,
  });
  checkedIrAtReturn(result, externalHelper);
});

test('a checked-IR diagnostic in a nested in-root helper keeps its authored location', () => {
  const result = compile({
    'main.ts': entrySource("import { totalOf } from './helpers/math';", 'totalOf(r.get(props.n))'),
    'helpers/math.ts': helperSource,
  });
  checkedIrAtReturn(result, nestedHelper);
});

test('a checked-IR diagnostic with an ambiguous helper basename keeps the raw span', () => {
  const result = compile({
    'main.ts': entrySource(
      "import { localValue } from './helper';\nimport { totalOf } from '../shared/helper';",
      'totalOf(r.get(props.n))'
    ),
    'helper.ts': 'export const localValue = 0;\n',
    '../shared/helper.ts': helperSource,
  });
  assert.equal(result.status, 'unavailable', JSON.stringify(result.diagnostics));
  assert.equal(result.sourceClosure.complete, true);
  assert.ok(result.sourceClosure.files.some((file) => file.path === localHelper));
  assert.ok(result.sourceClosure.files.some((file) => file.path === externalHelper));
  const [diagnostic] = result.diagnostics;
  assert.equal(diagnostic.ruleId, 'proto/checked-ir');
  assert.equal(diagnostic.code, 'wrong-arity');
  assert.equal(diagnostic.location, undefined);
  assert.match(
    diagnostic.message,
    /^helper\.ts:\d+-\d+: fn_[A-Za-z0-9_]+:\d+ expects 2 arguments, received 1\.$/
  );
});
