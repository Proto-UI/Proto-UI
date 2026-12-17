import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { CodeWriter, ImportBag, NameAllocator } from '@proto.ui/compiler/emit/code-writer';
import {
  allocDataUsage,
  bodyTsContext,
  createTsEmitContext,
  emitDataDecls,
  emitEquality,
  emitExpr,
  emitPropsInterface,
  emitTsType,
  lowerTsLeaf,
  moduleTsContext,
  plainLit,
  propPresence,
} from '@proto.ui/compiler/emit/ts-common';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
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

function typeDiagnostics(files) {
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
  return ts.getPreEmitDiagnostics(ts.createProgram([...sources.keys()], options, host));
}

function checkTypes(files) {
  const diagnostics = typeDiagnostics(files);
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    []
  );
}

test('child enum inputs require a proven subset and retain their React union', () => {
  const ir = component([]);
  const binding = (id, type) => ({ id, name: id, type, source });
  const lit = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
  const pure = (id, value, dependencies = []) => ({
    binding: binding(id, 'text'),
    phase: 'pure',
    params: [],
    body: [{ kind: 'return', value, source }],
    dependencies,
  });
  const child = component([]);
  child.id = 'badge';
  child.name = 'Badge';
  child.props = [{ ...binding('tone', 'text'), options: ['info', 'warn'] }];
  ir.components = [child];
  ir.props = [binding('urgent', 'bool'), binding('label', 'text')];
  ir.view.children = [
    {
      kind: 'child',
      component: child.id,
      key: 'rowKey',
      props: [{ name: 'tone', fn: 'supply', source }],
      source,
    },
  ];
  const supply = (value, dependencies) => {
    ir.behaviors = [pure('rowKey', lit('k')), pure('supply', value, dependencies)];
  };
  const conditional = {
    kind: 'cond',
    test: { kind: 'prop', id: 'urgent' },
    then: lit('warn'),
    else: lit('info'),
  };
  supply(conditional, ['urgent']);
  validateComponent(ir);
  checkTypes({ 'child-enum.generated.ts': emitReact(ir) });

  const invalid = () => assert.throws(() => validateComponent(ir), { code: 'type-mismatch' });
  supply(lit('unknown'));
  invalid();
  supply({ ...conditional, else: lit('unknown') }, ['urgent']);
  invalid();
  supply({ kind: 'prop', id: 'label' }, ['label']);
  invalid();
  ir.props[1].options = ['info', 'other'];
  invalid();
  ir.props[1].options = ['info'];
  validateComponent(ir);
  ir.types.push({ kind: 'text-literal', value: 'info', source });
  ir.props[1] = binding('label', 'data:0');
  validateComponent(ir);
  ir.behaviors[1].binding.type = 'data:0';
  validateComponent(ir);
  ir.types[0].value = 'outside';
  invalid();
  ir.behaviors[1].binding.type = 'text';
  invalid();
});

test('child enum inputs follow helper parameters, branches, and locals', () => {
  const ir = component([]);
  const binding = (id, type) => ({ id, name: id, type, source });
  const lit = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
  const returns = (value) => ({ kind: 'return', value, source });
  const child = component([]);
  child.id = 'badge';
  child.name = 'Badge';
  child.props = [{ ...binding('tone', 'text'), options: ['info', 'warn'] }];
  ir.components = [child];
  ir.props = [binding('urgent', 'bool'), binding('label', 'text')];
  ir.view.children = [
    {
      kind: 'child',
      component: child.id,
      key: 'rowKey',
      props: [{ name: 'tone', fn: 'supply', source }],
      source,
    },
  ];
  const rowKey = {
    binding: binding('rowKey', 'text'),
    phase: 'pure',
    params: [],
    body: [returns(lit('k'))],
    dependencies: [],
  };
  const helper = (id, param, body) => ({
    binding: binding(id, 'text'),
    phase: 'pure',
    params: [binding(param, 'bool')],
    body,
    dependencies: [],
  });
  const supplyCall = (fn, arg, dependencies = ['urgent']) => {
    ir.behaviors = [
      rowKey,
      helper('condTone', 'condFlag', [
        returns({
          kind: 'cond',
          test: { kind: 'ref', id: 'condFlag' },
          then: lit('warn'),
          else: lit('info'),
        }),
      ]),
      helper('branchTone', 'branchFlag', [
        {
          kind: 'if',
          test: { kind: 'ref', id: 'branchFlag' },
          then: [returns(lit('warn'))],
          else: [],
          source,
        },
        returns(lit('info')),
      ]),
      helper('localTone', 'localFlag', [
        {
          kind: 'let',
          binding: binding('picked', 'text'),
          value: {
            kind: 'cond',
            test: { kind: 'ref', id: 'localFlag' },
            then: lit('warn'),
            else: lit('info'),
          },
          source,
        },
        returns({ kind: 'ref', id: 'picked' }),
      ]),
      helper('invalidTone', 'invalidFlag', [
        returns({
          kind: 'cond',
          test: { kind: 'ref', id: 'invalidFlag' },
          then: lit('warn'),
          else: lit('outside'),
        }),
      ]),
      {
        binding: binding('identityTone', 'text'),
        phase: 'pure',
        params: [binding('echoText', 'text')],
        body: [returns({ kind: 'ref', id: 'echoText' })],
        dependencies: [],
      },
      {
        binding: binding('supply', 'text'),
        phase: 'pure',
        params: [],
        body: [returns({ kind: 'call', fn, args: [arg] })],
        dependencies,
      },
    ];
  };
  const urgent = { kind: 'prop', id: 'urgent' };
  for (const fn of ['condTone', 'branchTone', 'localTone']) {
    supplyCall(fn, urgent);
    validateComponent(ir);
  }
  const invalid = () => assert.throws(() => validateComponent(ir), { code: 'type-mismatch' });
  supplyCall('invalidTone', urgent);
  invalid();
  supplyCall('identityTone', { kind: 'prop', id: 'label' }, ['label']);
  invalid();
});

test('omitted inputs and checked metadata preserve binary64 values and escaped text', () => {
  const ir = component([]);
  const omitted = (value) =>
    propPresence(ir, { default: value, type: value.kind }, 'origin', assert.fail).omitted();
  const numeric = (bits) => omitted({ kind: 'number', bits });
  const text = '雪\u{1d11e}"\\\n\0\u2028\u2029';
  const metadata = plainLit({ ['__proto__']: { [text]: -0 }, values: [Infinity, -Infinity] });
  const generated = `
    export const zero = ${numeric('8000000000000000')};
    export const nan = ${numeric('7ff8000000000000')};
    export const payload = ${numeric('fff8000000000042')};
    export const positive = ${numeric('7ff0000000000000')};
    export const negative = ${numeric('fff0000000000000')};
    export const label = ${omitted({ kind: 'text', value: text })};
    export const tokens = ${omitted({ kind: 'tokens', values: [text, 'end'] })};
    export const metadata = ${metadata};
  `;
  checkTypes({ 'defaults.generated.ts': generated });
  const sandbox = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(generated, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
    sandbox
  );
  const result = sandbox.exports;
  assert.equal(result.zero, -0);
  assert.ok(Number.isNaN(result.nan));
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, result.payload);
  assert.equal(bits.getBigUint64(0), 0xfff8000000000042n);
  assert.equal(result.positive, Infinity);
  assert.equal(result.negative, -Infinity);
  assert.equal(result.label, text);
  assert.ok(Object.isFrozen(result.tokens));
  assert.deepEqual(Array.from(result.tokens), [text, 'end']);
  assert.ok(Object.hasOwn(result.metadata, '__proto__'));
  assert.equal(result.metadata.__proto__[text], -0);
  assert.ok(Array.isArray(result.metadata.values));
  assert.deepEqual(Array.from(result.metadata.values), [Infinity, -Infinity]);
});

test('escaped structural keys narrow to readonly payloads in checked consumers', () => {
  const key = '狀態"\\\n',
    tag = '有\u{1d11e}\u2028',
    label = 'a\0b\u2029';
  const ir = component([
    { kind: 'text-literal', value: label, source },
    record(field('__proto__', 'data:0'), field('line\nbreak', 'number')),
    record(),
    {
      kind: 'tagged',
      discriminant: key,
      source,
      cases: [
        { tag, payload: 'data:1', source },
        { tag: 'empty', payload: 'data:2', source },
      ],
    },
  ]);
  ir.props.push({ id: 'choice', name: 'choice', type: 'text', options: [tag, 'empty'], source });
  const unit = analyzeComponent(ir);
  const ctx = createTsEmitContext(unit, unit.ir, { target: 'react' });
  const type = emitTsType(ctx, 'data:3');
  const equal = emitEquality(ctx, 'data:3', 'a', 'b');
  const out = new CodeWriter();
  emitPropsInterface(ctx, out, 'Props');
  emitDataDecls(ctx, out);
  const generated = `${out}
    export function compare(a: ${type}, b: ${type}) { return ${equal}; }
    export function read(a: ${type}): Props['choice'] {
      if (a[${JSON.stringify(key)}] === ${JSON.stringify(tag)}) {
        const exact: ${JSON.stringify(label)} = a.__proto__;
        const amount: number = a['line\\nbreak'];
      }
      return a[${JSON.stringify(key)}];
    }
  `;
  checkTypes({ 'escaped.generated.ts': generated });
  const write = `a[${JSON.stringify('line\nbreak')}] = 1;`;
  const invalid = `const invalid: ReturnType<typeof read> = 'unknown';`;
  const incomplete = `const incomplete: Payload = { [${JSON.stringify(key)}]: ${JSON.stringify(tag)} };`;
  const rejected = [
    `import { read } from './escaped.generated';`,
    `type Payload = Parameters<typeof read>[0];`,
    `declare const a: Payload;`,
    `if (a[${JSON.stringify(key)}] === ${JSON.stringify(tag)}) {`,
    `  ${write}`,
    `}`,
    `const valid: ReturnType<typeof read> = 'empty';`,
    invalid,
    incomplete,
  ].join('\n');
  const errors = typeDiagnostics({ 'escaped.generated.ts': generated, 'rejected.ts': rejected });
  const entry = fileURLToPath(new URL('rejected.ts', import.meta.url));
  // The tag contains a literal U+2028, which TypeScript counts as a line break.
  const messages = errors
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
    .join('\n');
  assert.equal(errors.length, 3, messages);
  for (const [statement, code] of [
    [write, 2540],
    [invalid, 2322],
    [incomplete, 2322],
  ]) {
    const offset = rejected.indexOf(statement);
    assert.ok(offset >= 0);
    const matches = errors.filter(
      ({ file, start }) =>
        file?.fileName === entry && start >= offset && start < offset + statement.length
    );
    assert.deepEqual(
      matches.map((d) => d.code),
      [code],
      messages
    );
  }
  const sandbox = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(generated, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
    sandbox
  );
  const value = { [key]: tag, ['__proto__']: label, ['line\nbreak']: 1 };
  assert.equal(sandbox.exports.read(value), tag);
  assert.equal(sandbox.exports.compare(value, { ...value }), true);
  assert.equal(sandbox.exports.compare(value, { ...value, ['line\nbreak']: 2 }), false);
  assert.equal(sandbox.exports.compare(value, { [key]: 'empty' }), false);
});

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

test('moduleTsContext fails closed on unbound host hooks until a body binds them', () => {
  const ir = component([]);
  ir.props.push({ id: 'p', name: 'label', type: 'text', source });
  ir.behaviors.push({
    binding: { id: 'initS', name: 'initS', type: 'bool', source },
    phase: 'init',
    params: [],
    body: [
      { kind: 'return', value: { kind: 'lit', value: { kind: 'bool', value: false } }, source },
    ],
    dependencies: [],
  });
  ir.fields.push({
    kind: 'state',
    binding: { id: 's', name: 'open', type: 'bool', source },
    init: 'initS',
  });
  ir.keys.push({ binding: { id: 'k', name: 'theme', type: 'text', source }, debugName: 'theme' });
  ir.consumes.push({ binding: { id: 'c', name: 'theme', type: 'text', source }, key: 'k' });

  const unit = analyzeComponent(ir, 'react');
  const names = new NameAllocator();
  const imports = new ImportBag(names);
  const mod = moduleTsContext(unit, names, imports, allocDataUsage(ir, names));
  const unbound = bodyTsContext(mod, unit.ir);

  for (const expr of [
    { kind: 'prop', id: 'p' },
    { kind: 'state', id: 's' },
    { kind: 'capture', id: 's' },
    { kind: 'context', id: 'c' },
  ]) {
    assert.throws(() => emitExpr(unbound, expr), { code: 'host-lowering' });
  }
  assert.throws(
    () =>
      lowerTsLeaf(unbound, {
        kind: 'set',
        target: 's',
        value: { kind: 'lit', value: { kind: 'bool', value: true } },
        source,
      }),
    { code: 'host-lowering' }
  );

  const bound = bodyTsContext(mod, unit.ir, {
    readProp: (prop) => `props.${prop.name}`,
    readState: (f) => `state.${f.binding.name}`,
    readCapture: (f) => `cap.${f.binding.name}`,
    readContext: (c) => `ctx.${c.binding.name}`,
    writePlace: (id) => ts.factory.createIdentifier(`w_${id}`),
  });
  assert.equal(emitExpr(bound, { kind: 'prop', id: 'p' }), 'props.label');
  assert.equal(
    lowerTsLeaf(bound, {
      kind: 'set',
      target: 's',
      value: { kind: 'lit', value: { kind: 'bool', value: true } },
      source,
    }).length,
    1
  );

  const produced = authoredContextTaskSource();
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  checkTypes({
    'react-context-hooks.generated.ts': emitReact(produced.component, {
      trustedHostTypes: true,
      bindings: {
        'fixture.context-turn': {
          module: './react-context-hooks-extern.generated',
          export: 'waitTurn',
        },
      },
    }),
    'react-context-hooks-extern.generated.ts': `
      export async function waitTurn(before: string, signal: AbortSignal): Promise<string> { return before; }
    `,
  });
});
