import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entry = path.join(repoRoot, 'internal/compiler/examples/controlled-toggle.proto.ts.txt');
const project = path.join(repoRoot, 'internal/compiler/examples/tsconfig.json');
const source = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'empty-probe',
  setup() {
    return (view) => view.el('div', {}, []);
  },
});
`;
const handwritten = `import { createElement } from 'react';
export function EmptyProbe() {
  return createElement('div');
}
`;

function generatedEmpty() {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'EmptyProbe' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return emitReact(result.component);
}

function load(text) {
  const { outputText } = ts.transpileModule(text, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (name === 'react' ? require('react') : require(name)),
    module,
    module.exports
  );
  return module.exports;
}

const markup = (Component) => renderToStaticMarkup(createElement(Component));

test('React generated empty component matches an independent handwritten host', () => {
  const generated = generatedEmpty();
  assert.doesNotMatch(generated, /@proto\.ui\/compiler\/support/);
  const generatedModule = load(generated);
  const handwrittenModule = load(handwritten);
  const actual = markup(generatedModule.EmptyProbe);
  assert.equal(actual, markup(handwrittenModule.EmptyProbe));
  assert.equal(actual, '<div></div>');
  const changed = load(handwritten.replace("'div'", "'span'"));
  assert.notEqual(markup(changed.EmptyProbe), actual);
});
