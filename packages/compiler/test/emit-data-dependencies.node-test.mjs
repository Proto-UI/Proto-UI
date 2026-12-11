import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { CodeWriter } from '@proto.ui/compiler/emit/code-writer';
import {
  createTsEmitContext,
  emitDataDecls,
  emitEquality,
  emitTsType,
} from '@proto.ui/compiler/emit/ts-common';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredContextTaskSource } from './fixtures/authoring-source.mjs';

const source = { file: 'emit-data-dependencies.ts', start: 0, end: 0 };
const field = (name, type) => ({ name, type, source });
const record = (...fields) => ({ kind: 'record', fields, source });

function component(types) {
  return {
    version: 6,
    id: 'dependencies',
    name: 'Dependencies',
    source,
    types,
    externs: [],
    keys: [],
    components: [],
    props: [],
    fields: [],
    consumes: [],
    provides: [],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    actions: [],
    projections: [],
    behaviors: [],
    view: { kind: 'element', tag: 'span', children: [], source },
  };
}

function checkTypes(files) {
  const absolute = (name) => fileURLToPath(new URL(name, import.meta.url));
  const sources = new Map(Object.entries(files).map(([name, text]) => [absolute(name), text]));
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
  };
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile,
    fileExists = host.fileExists;
  host.fileExists = (name) => sources.has(name) || fileExists(name);
  host.getSourceFile = (name, ...args) =>
    sources.has(name)
      ? ts.createSourceFile(name, sources.get(name), args[0], true)
      : getSourceFile(name, ...args);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([...sources.keys()], options, host)
  );
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    []
  );
}

test('nested data helpers preserve language equality and commit sameness through every dependency', () => {
  const types = [
    { kind: 'text-literal', value: 'leaf', source },
    { kind: 'text-list', source },
    record(
      field('tag', 'data:0'),
      field('amount', 'number'),
      field('names', 'data:1'),
      field('styles', 'tokens')
    ),
    { kind: 'presence', value: 'data:2', source },
    record(field('item', 'data:3')),
    record(),
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'some', payload: 'data:4', source },
        { tag: 'none', payload: 'data:5', source },
      ],
      source,
    },
  ];
  const depth = 24;
  for (let i = 0; i < depth; i++) types.push(record(field('value', `data:${types.length - 1}`)));
  const compared = `data:${types.length - 1}`;
  // A separate branch is needed only as a type, so equality discovery cannot hide missing aliases.
  types.push({ kind: 'text-literal', value: 'type-only', source });
  for (let i = 0; i < depth; i++) types.push(record(field('value', `data:${types.length - 1}`)));
  const typeOnly = `data:${types.length - 1}`;
  const unit = analyzeComponent(component(types));
  const ctx = createTsEmitContext(unit, unit.ir, { target: 'react' });
  const type = emitTsType(ctx, compared),
    identityType = emitTsType(ctx, typeOnly);
  const equal = emitEquality(ctx, compared, 'a', 'b');
  const same = emitEquality(ctx, compared, 'a', 'b', true);
  const declarations = new CodeWriter();
  emitDataDecls(ctx, declarations);
  const generated = `${declarations}
    export function compare(a: ${type}, b: ${type}) { return [${equal}, ${same}]; }
    export function identity(value: ${identityType}): ${identityType} { return value; }
  `;
  checkTypes({ 'data-dependencies.generated.ts': generated });
  const compiled = ts.transpileModule(generated, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const sandbox = { exports: {} };
  vm.runInNewContext(compiled, sandbox);
  const nest = (value) => {
    for (let i = 0; i < depth; i++) value = { value };
    return value;
  };
  const value = (amount, names = ['a'], styles = ['b']) =>
    nest({
      kind: 'some',
      item: { kind: 'present', value: { tag: 'leaf', amount, names, styles } },
    });
  const compare = (a, b) => Array.from(sandbox.exports.compare(a, b));
  assert.deepEqual(compare(value(1), value(1)), [true, true]);
  assert.deepEqual(compare(value(1), value(2)), [false, false]);
  assert.deepEqual(compare(value(NaN), value(NaN)), [false, true]);
  assert.deepEqual(compare(value(-0), value(0)), [true, false]);
  assert.deepEqual(compare(value(1), value(1, ['changed'])), [false, false]);
  assert.deepEqual(compare(value(1), value(1, ['a'], ['changed'])), [false, false]);
  assert.deepEqual(compare(nest({ kind: 'none' }), nest({ kind: 'none' })), [true, true]);
  assert.deepEqual(compare(nest({ kind: 'some', item: { kind: 'omitted' } }), value(1)), [
    false,
    false,
  ]);
  const opaque = nest('type-only');
  assert.equal(sandbox.exports.identity(opaque), opaque);
});

test('all TypeScript target entries reject forward and cyclic data dependencies', () => {
  for (const emit of [emitReact, emitVue2, emitVue3, emitWebComponents]) {
    for (const target of ['data:0', 'data:1']) {
      const ir = component([{ kind: 'presence', value: target, source }, record()]);
      assert.throws(
        () => emit(ir),
        (error) => error.code === 'ir-shape'
      );
    }
  }
});

test('multiple Web Component bodies preserve their hooks and module options', () => {
  const produced = authoredContextTaskSource();
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const generated = emitWebComponents(produced.component, {
    componentName: 'Object',
    trustedHostTypes: true,
    bindings: {
      'fixture.context-turn': {
        module: './context-dependencies-extern.generated',
        export: 'waitTurn',
      },
    },
  });
  checkTypes({
    'context-dependencies.generated.ts': generated,
    'context-dependencies-extern.generated.ts': `
      export async function waitTurn(before: string, signal: AbortSignal): Promise<string> { return before; }
    `,
    'context-dependencies-consumer.generated.ts': `
      import { Object as Owner, LevelTask, LEVEL } from './context-dependencies.generated';
      const owner: HTMLElement = new Owner();
      new Owner().select('next');
      const child = new LevelTask();
      child.start();
      const value: string = child.log;
      const key: string = LEVEL.debugName;
    `,
  });
});
