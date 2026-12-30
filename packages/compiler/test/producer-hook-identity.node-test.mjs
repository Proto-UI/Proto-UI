import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';

const require = createRequire(import.meta.url);
const root = new URL('./fixtures/hook-identity/', import.meta.url);
const entry = fileURLToPath(new URL('main.ts', root));
function produce(prelude, calls, files = {}) {
  const source = `import { defineAsHook, definePrototype, type Definition } from '@proto.ui/core/authoring';
    ${prelude}
    export default definePrototype({ name: 'hook-identity', setup(def) {
      ${calls}
      return view => view.el('span', {}, []);
    } });`;
  return produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      sourceOverrides: Object.fromEntries([
        [entry, source],
        ...Object.entries(files).map(([name, text]) => [fileURLToPath(new URL(name, root)), text]),
      ]),
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    }),
    { fileName: entry, publicName: 'HookProbe' }
  );
}

test('组合方重复安装打开状态时只声明一次输入，并自行公开状态', () => {
  const result = produce(
    `import { setupOpenState } from '../../../../prototypes/base/src/tools/use-open-state';
     const use = defineAsHook({ name: 'open-owner', setup(def) {
       const { open, input } = setupOpenState(def);
       def.expose.state('shown', open);
       return { open, input };
     } });`,
    'use(); use();'
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.props.map((prop) => prop.name).sort(),
    ['defaultOpen', 'open']
  );
});

for (const [name, prelude, calls, files] of [
  [
    'independent declarations',
    `const first = defineAsHook({ name: 'shared', setup() {} });
     const second = defineAsHook({ name: 'shared', setup() {} });`,
    'first(); second();',
  ],
  [
    'fresh declarations from one factory site',
    `function make(event: string) {
       return defineAsHook({ name: 'shared', setup(def) { def.expose.event(event); } });
     }
     const first = make('first'), second = make('second');`,
    'first(); second();',
  ],
  [
    'separate declarations using one specification object',
    `const spec = { name: 'shared', setup(def: Definition) { def.expose.event('one'); } };
     const first = defineAsHook(spec), second = defineAsHook(spec);`,
    'first(); second();',
  ],
  [
    'a distinct declaration reached during installation',
    `const second = defineAsHook({ name: 'shared', setup() {} });
     const first = defineAsHook({ name: 'shared', setup() { second(); } });`,
    'first();',
  ],
  [
    'separate resolved modules',
    `import { use as first } from './first'; import { use as second } from './second';`,
    'first(); second();',
    Object.fromEntries(
      ['first', 'second'].map((name) => [
        `${name}.ts`,
        `import { defineAsHook } from '@proto.ui/core/authoring';
         export const use = defineAsHook({ name: 'shared', setup(def) { def.expose.event('${name}'); } });`,
      ])
    ),
  ],
]) {
  test(`different hooks with one public name decline: ${name}`, () => {
    const result = produce(prelude, calls, files);
    assert.equal(result.status, 'unavailable');
    assert.deepEqual(
      result.diagnostics.map((diagnostic) => [
        diagnostic.code,
        diagnostic.category,
        diagnostic.capabilityKey,
      ]),
      [['PUI_COMPILER_MISSING', 'compiler-missing', 'producer/hook-name-collision']]
    );
    assert.ok(result.diagnostics[0].location);
    assert.match(result.diagnostics[0].message, /"shared"/);
  });
}

test('a repeated in-progress call to the same declaration remains a recursion diagnostic', () => {
  const result = produce(
    `const use = defineAsHook({ name: 'recursive', setup() { use(); } });`,
    'use();'
  );
  assert.equal(result.status, 'unavailable');
  assert.equal(result.diagnostics[0].capabilityKey, 'producer/hook');
  assert.match(result.diagnostics[0].message, /first install completes/);
});

test('distinct hook names preserve both declarations', () => {
  const result = produce(
    `function make(name: string) {
       return defineAsHook({ name, setup(def) { def.expose.event(name); } });
     }
     const first = make('first'), second = make('second');`,
    'first(); second(); first(); second();'
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.signals.map((signal) => signal.name),
    ['first', 'second']
  );
});

test('aliases, re-exports and nested calls install once while component instances retain independent state', async (t) => {
  const result = produce(
    `import { use } from './shared'; import { alias, outer, empty } from './barrel';`,
    `const local = alias;
     const direct = use(), repeated = local(), nested = outer();
     def.expose.state('direct', direct.count); def.expose.state('aliased', repeated.count);
     def.expose.state('nested', nested.count); def.expose.state('nestedAgain', outer().count);
     empty(); empty();`,
    {
      'shared.ts': `import { defineAsHook } from '@proto.ui/core/authoring';
        export const use = defineAsHook({ name: 'shared', setup(def) {
          const count = def.state.define<number>('count', { initialize: () => 0 });
          const increment = def.action('increment', run => {
            run.set(count, run.get(count) + 1);
            return run.get(count);
          });
          def.expose.state('current', count); def.expose.action('increment', increment);
          return { count };
        } });`,
      'barrel.ts': `import { defineAsHook } from '@proto.ui/core/authoring';
        import { use } from './shared'; export { use as alias } from './shared';
        export const outer = defineAsHook({ name: 'outer', setup() { return use(); } });
        export const empty = defineAsHook({ name: 'empty', setup(def) { def.expose.event('empty'); } });`,
    }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(result.component.fields.length, 1);
  assert.deepEqual(
    result.component.signals.map((signal) => signal.name),
    ['empty']
  );
  const window = new Window({ url: 'http://localhost/' });
  const names = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'navigator'];
  const before = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  before.set(
    'IS_REACT_ACT_ENVIRONMENT',
    Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT')
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  const { act, createElement, createRef } = require('react');
  const { createRoot } = require('react-dom/client');
  const output = ts.transpileModule(emitReact(result.component), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', output)(require, module, module.exports);
  const host = document.body.appendChild(document.createElement('main'));
  const mounted = createRoot(host),
    first = createRef(),
    second = createRef();
  t.after(async () => {
    await act(() => mounted.unmount());
    await window.happyDOM.close();
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  await act(() =>
    mounted.render(
      createElement(
        'div',
        {},
        createElement(module.exports.HookProbe, { ref: first }),
        createElement(module.exports.HookProbe, { ref: second })
      )
    )
  );
  assert.equal(first.current.current, 0);
  assert.equal(second.current.current, 0);
  await act(() => assert.deepEqual(first.current.increment(), { status: 'committed', value: 1 }));
  assert.equal(first.current.current, 1);
  assert.equal(second.current.current, 0);
  await act(() => assert.deepEqual(first.current.increment(), { status: 'committed', value: 2 }));
  await act(() => assert.deepEqual(second.current.increment(), { status: 'committed', value: 1 }));
  assert.equal(first.current.current, 2);
  assert.equal(second.current.current, 1);
  for (const name of ['direct', 'aliased', 'nested', 'nestedAgain']) {
    assert.equal(first.current[name], 2, name);
    assert.equal(second.current[name], 1, name);
  }
});
