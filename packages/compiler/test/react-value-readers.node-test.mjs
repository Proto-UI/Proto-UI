import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReact } from '@proto.ui/compiler/targets/react';

const require = createRequire(import.meta.url);
const entry = fileURLToPath(
  new URL('./fixtures/authoring-equals/parity.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-equals/tsconfig.json', import.meta.url)
);

function compiledReaders() {
  const source = `
    import { createContextKey, definePrototype, type Presence, type Result } from '@proto.ui/core/authoring';
    type Item = { readonly details: { readonly label: string; readonly score: number } };
    export const RECORD = createContextKey<Item>('record');
    export const PRESENCE = createContextKey<Presence<Item>>('presence');
    export const RESULT = createContextKey<Result<Item, string>>('result');
    export default definePrototype({ name: 'value-readers', setup(def) {
      const record = def.context.consume(RECORD);
      const presence = def.context.consume(PRESENCE);
      const result = def.context.consume(RESULT);
      const caption = def.derive('caption', read => {
        const r = read.get(record), p = read.get(presence), t = read.get(result);
        return r.details.label + '|' + (p.kind === 'present' ? p.value.details.label : 'omitted')
          + '|' + (t.kind === 'ok' ? t.value.details.label : t.error);
      });
      return view => view.el('span', {}, [view.get(caption)]);
    } });
  `;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'Readers' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const generated = emitReact(result.component);
  const file = fileURLToPath(new URL('./value-readers.generated.tsx', import.meta.url));
  const options = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
  };
  const host = ts.createCompilerHost(options),
    getSourceFile = host.getSourceFile;
  host.getSourceFile = (name, ...args) =>
    name === file
      ? ts.createSourceFile(name, generated, args[0], true)
      : getSourceFile(name, ...args);
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([file], options, host));
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    []
  );
  return loadGenerated(generated);
}

function loadGenerated(generated) {
  const output = ts.transpileModule(generated, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', output)(require, module, module.exports);
  return module.exports;
}

test('authored record, Presence and Result readers preserve values and render through React SSR', () => {
  const { RECORD, PRESENCE, RESULT, Readers } = compiledReaders();
  const item = (label, score) => ({ details: { label, score } });
  const record = RECORD.createProvider(item('record', -0));
  const presence = PRESENCE.createProvider({ kind: 'present', value: item('present', NaN) });
  const result = RESULT.createProvider({ kind: 'ok', value: item('ok', 3) });
  const markup = () =>
    renderToStaticMarkup(
      createElement(
        RECORD.Provider,
        { value: record },
        createElement(
          PRESENCE.Provider,
          { value: presence },
          createElement(RESULT.Provider, { value: result }, createElement(Readers))
        )
      )
    );
  assert.equal(markup(), '<span>record|present|ok</span>');
  assert.ok(Object.is(record.getSnapshot().details.score, -0));
  assert.ok(Number.isNaN(presence.getSnapshot().value.details.score));
  for (const value of [
    record.getSnapshot(),
    presence.getSnapshot().value,
    result.getSnapshot().value,
  ])
    assert.ok(Object.isFrozen(value) && Object.isFrozen(value.details));
  presence.publish({ kind: 'omitted' });
  result.publish({ kind: 'err', error: 'refused' });
  assert.equal(markup(), '<span>record|omitted|refused</span>');

  for (const [key, value, field] of [
    [RECORD, item('bad', '3'), '.details.score'],
    [PRESENCE, { kind: 'present', value: item('bad', '3') }, '.value.details.score'],
    [RESULT, { kind: 'ok', value: item('bad', '3') }, '.value.details.score'],
  ])
    assert.throws(
      () => key.createProvider(value),
      (error) => {
        assert.equal(error.code, 'invalid-host-value');
        assert.equal(error.origin, `Context ${JSON.stringify(key.debugName)}${field}`);
        return true;
      }
    );
  for (const key of [PRESENCE, RESULT])
    assert.throws(
      () => key.createProvider({ kind: 'invalid' }),
      (error) => {
        assert.equal(error.code, 'invalid-host-value');
        assert.equal(error.origin, `Context ${JSON.stringify(key.debugName)}`);
        return true;
      }
    );
  const snapshot = result.getSnapshot();
  assert.throws(() => result.publish({ kind: 'ok', value: item('bad', '3') }), {
    code: 'invalid-host-value',
  });
  assert.equal(result.getSnapshot(), snapshot);
  assert.equal(markup(), '<span>record|omitted|refused</span>');
});

test('shared nested record types do not multiply generated React reader code', (t) => {
  const sizes = [];
  for (const depth of [2, 4, 6]) {
    const types = [
      'type T0 = { readonly value: number };',
      ...Array.from(
        { length: depth },
        (_, i) => `type T${i + 1} = { readonly a: T${i}; readonly b: T${i} };`
      ),
    ];
    const source = `
      import { createContextKey, definePrototype } from '@proto.ui/core/authoring';
      ${types.join('\n')}
      export const SHARED = createContextKey<T${depth}>('shared');
      export default definePrototype({ name: 'shared-readers', setup(def) {
        def.context.consume(SHARED);
        return view => view.el('div', {}, []);
      } });
    `;
    const program = createProtoProgram({
      rootNames: [entry],
      project,
      sourceOverrides: { [entry]: source },
    });
    const result = produceComponentIR(program, { fileName: entry, publicName: 'SharedReaders' });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const generated = emitReact(result.component);
    sizes.push(Buffer.byteLength(generated));
    const { SHARED } = loadGenerated(generated);
    let value = { value: -0 };
    for (let i = 0; i < depth; i++) value = { a: value, b: value };
    assert.deepEqual(SHARED.createProvider(value).getSnapshot(), value);
  }
  t.diagnostic(`React reader output bytes for depth 2/4/6: ${sizes.join('/')}`);
  // Reusing one type twice should add call sites, not duplicate all its descendants.
  assert.ok(sizes[1] < sizes[0] * 2, `depth 4 expanded to ${sizes[1]} bytes`);
  assert.ok(sizes[2] < sizes[0] * 3, `depth 6 expanded to ${sizes[2]} bytes`);
});
