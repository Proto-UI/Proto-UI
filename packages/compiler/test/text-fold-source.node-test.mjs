import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const load = (text, target) =>
  loadGenerated(text, target === 'vue2' ? { vue: require('vue2') } : {});
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('text.lowercase 保留重音、兼容字符和希腊语词尾，并在读取新值时重新计算', () => {
  const entry = fileURLToPath(new URL('./fixtures/lowercase-source.proto.ts', import.meta.url));
  const source = `import { definePrototype, text } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'lowercase-source', setup(def) {
      const captured = text.lowercase('ÉＡΟΣ');
      const props = def.props.define({ value: { type: 'string', default: 'ÉＡΟΣ' } });
      const lower = def.derive<string>('lower', read => text.lowercase(read.get(props.value)));
      return view => view.el('span', {}, [captured, ' / ', view.get(lower)]);
    } });`;
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      sourceOverrides: { [entry]: source },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    }),
    { fileName: entry, publicName: 'Lowercase' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { Lowercase } = load(emitReact(result.component), 'react');
  assert.equal(renderToStaticMarkup(createElement(Lowercase)), '<span>éａος / éａος</span>');
  assert.equal(
    renderToStaticMarkup(createElement(Lowercase, { value: 'İE\u0301' })),
    '<span>éａος / i\u0307e\u0301</span>'
  );
});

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
  const generated = emitReact(result.component);
  const { FoldProbe } = load(generated, 'react');
  const withoutMarks = generated.replace(/\.replace\(\/\\p\{M\}\/gu, ""\)/, '');
  assert.notEqual(withoutMarks, generated);
  const mutant = load(withoutMarks, 'react').FoldProbe;
  assert.notEqual(
    renderToStaticMarkup(createElement(mutant)),
    `<span>${folded} / ${folded}</span>`
  );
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

test('native text.contains searches folded inputs and renders the original matching item', async (t) => {
  const source = new URL('./fixtures/authoring-overlay/overlay.proto.ts.txt', import.meta.url);
  const result = authoredSource(source, 'Search', 'Search');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  // Isolate the search expression from the independently lowered conditional style.
  const ir = {
    ...result.component,
    capabilities: result.component.capabilities.filter((cap) => cap.kind !== 'style-rule'),
  };

  const window = new Window();
  const globals = ['window', 'document', 'Element', 'SVGElement', 'HTMLElement', 'Node'];
  const previous = globals.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  for (const name of globals)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  t.after(async () => {
    await window.happyDOM.close();
    globals.forEach((name, i) => {
      if (previous[i]) Object.defineProperty(globalThis, name, previous[i]);
      else delete globalThis[name];
    });
  });

  const item = '[A\u093eB\u20ddÉﬃ Ａ]';
  const cases = [
    [item, 'ábEＦＦi a', item],
    [item, 'abe.ffi', ''],
    ['abc', 'a.c', ''],
    ['abc', '', 'abc'],
    ['abc', 'abcd', ''],
    ['[ΟΣ]', 'ος', '[ΟΣ]'],
    ['[ΟΣ]', 'οσ', ''],
  ];
  for (const [target, emit] of Object.entries({ react: emitReact, vue2: emitVue2, vue3: emitVue3 }))
    await t.test(target, async (t) => {
      const generated = emit(ir);
      typecheckNativeModule(generated, target);
      const { Search } = load(generated, target);
      const host = window.document.createElement('main');
      let render;
      if (target === 'react') {
        const root = require('react-dom/client').createRoot(host);
        const { act } = require('react');
        const environment = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
        globalThis.IS_REACT_ACT_ENVIRONMENT = true;
        t.after(async () => {
          try {
            await act(() => root.unmount());
          } finally {
            if (environment)
              Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', environment);
            else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
          }
        });
        render = (props) => act(() => root.render(createElement(Search, props)));
      } else if (target === 'vue2') {
        const Vue = require('vue2');
        const vm = new Vue({
          data: () => ({ inputs: {} }),
          render(h) {
            return h(Search, { props: this.inputs });
          },
        }).$mount();
        host.append(vm.$el);
        t.after(() => vm.$destroy());
        render = (props) => {
          vm.inputs = props;
          return Vue.nextTick();
        };
      } else {
        const Vue = require('vue');
        t.after(() => Vue.render(null, host));
        render = (props) => Vue.render(Vue.h(Search, props), host);
      }
      for (const [item, query, expected] of cases) {
        await render({ item, query });
        assert.equal(
          host.querySelector('span').textContent,
          expected,
          JSON.stringify({ item, query })
        );
      }
    });
});
