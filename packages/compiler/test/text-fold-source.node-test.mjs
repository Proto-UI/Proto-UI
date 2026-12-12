import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';

const require = createRequire(import.meta.url);
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('text.fold removes every Mark in recorded setup and emitted derivations', async (t) => {
  // C-COMPILER-AUTHORING-0001-TEXT-SEARCH requires NFKD, all Marks and locale-independent case.
  // Mn-only removal would leave the Mc and Me characters in the first two cases.
  const cases = [
    ['spacing combining mark (Mc)', 'A\u093e', 'a'],
    ['enclosing mark (Me)', 'B\u20dd', 'b'],
    ['nonspacing marks (Mn)', 'Éİ', 'ei'],
    ['compatibility decomposition', 'ﬃ Ａ', 'ffi a'],
    ['contextual lowercase', 'ΟΣ', 'ος'],
  ];
  const input = cases.map(([, raw]) => raw).join('|');
  const folded = cases.map(([, , expected]) => expected).join('|');
  const entry = fileURLToPath(new URL('./fixtures/fold-source.proto.ts', import.meta.url));
  const source = `import { definePrototype, text } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'fold-source', setup(def) {
      const initial = ${JSON.stringify(input)};
      const captured = text.fold(initial);
      const props = def.props.define({ value: { type: 'string', default: initial } });
      const folded = def.derive<string>('folded', read => text.fold(read.get(props.value)));
      return view => view.el('span', {}, [captured, ' / ', view.get(folded)]);
    } });`;
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      sourceOverrides: { [entry]: source },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    }),
    { fileName: entry, publicName: 'FoldProbe' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const output = ts.transpileModule(emitReact(result.component), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', output)(require, module, module.exports);
  const { FoldProbe } = module.exports;
  assert.equal(
    renderToStaticMarkup(createElement(FoldProbe)),
    `<span>${folded} / ${folded}</span>`
  );
  for (const [name, value, expected] of cases)
    await t.test(name, () => {
      assert.equal(
        renderToStaticMarkup(createElement(FoldProbe, { value })),
        `<span>${folded} / ${expected}</span>`
      );
    });
});
