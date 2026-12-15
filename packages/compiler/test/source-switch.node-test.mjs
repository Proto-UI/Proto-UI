import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import {
  taggedSwitch,
  staticSwitch,
  noDefaultSwitch,
  switchSource,
} from './fixtures/switch-programs.mjs';

const require = createRequire(import.meta.url);
const entry = fileURLToPath(new URL('./fixtures/switch-probe.proto.ts', import.meta.url));
function produce(source) {
  return produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      sourceOverrides: { [entry]: source },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    }),
    { fileName: entry, publicName: 'SwitchProbe' }
  );
}
function reference(body, selected, argument) {
  const transpiled = ts.transpileModule(`const choose = ${body};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const log = Symbol('log');
  let value = '';
  const choose = new Function('log', 'SELECTED', `${transpiled}\nreturn choose;`)(log, selected);
  const returned = choose(
    {
      get: (handle) => {
        assert.equal(handle, log);
        return value;
      },
      set: (handle, next) => {
        assert.equal(handle, log);
        value = next;
      },
    },
    argument
  );
  return { value: returned, log: value };
}
function load(source) {
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', output)(require, module, module.exports);
  return module.exports;
}
function installWindow(t) {
  const window = new Window({ url: 'http://localhost/' });
  const names = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'navigator'];
  const before = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  const previousAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct);
    else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  return window;
}

test('source switch selection, default, break and fallthrough execute like ordinary JavaScript', async (t) => {
  const window = installWindow(t),
    React = require('react'),
    { createRoot } = require('react-dom/client');
  const cases = [
    ['tagged with default', taggedSwitch, '', ['a', 'b', 'c', 'r', 'z'].map((kind) => ({ kind }))],
    ['tagged without default', noDefaultSwitch, '', [{ kind: 'a' }, { kind: 'z' }]],
    ...['a', 'b', 'c', 'z'].map((selected) => [
      `static ${selected}`,
      staticSwitch,
      selected,
      [undefined],
    ]),
  ];
  for (const [name, body, selected, arguments_] of cases)
    await t.test(name, async () => {
      const result = produce(switchSource(body, selected));
      assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
      const { SwitchProbe } = load(emitReact(result.component));
      const host = window.document.body.appendChild(window.document.createElement('main'));
      const root = createRoot(host),
        ref = React.createRef();
      await React.act(() => root.render(React.createElement(SwitchProbe, { ref })));
      try {
        for (const argument of arguments_) {
          let outcome;
          await React.act(() => {
            outcome = argument === undefined ? ref.current.choose() : ref.current.choose(argument);
          });
          const expected = reference(body, selected, argument);
          assert.equal(outcome.status, 'committed');
          assert.deepEqual({ value: outcome.value, log: ref.current.log }, expected);
        }
      } finally {
        await React.act(() => root.unmount());
        host.remove();
      }
    });
});

test('constant switch subjects and out-of-domain tags typecheck without losing payload narrowing', () => {
  const nested = authoredSource(
    new URL('./fixtures/authoring-flutter-composite/nested-tagged.proto.ts.txt', import.meta.url),
    'NestedTaggedProbe',
    'NestedTaggedProbe'
  );
  const constant = produce(switchSource(staticSwitch, 'z'));
  typecheckNativeModule([emitReact(nested.component), emitReact(constant.component)], 'react');
});

test('a conditional break is diagnosed rather than turned into a different branch', () => {
  const result = produce(
    switchSource(`(run, input: Choice): string => {
    switch (input.kind) { case 'a': if (true) break; default: return 'other'; }
    return 'a';
  }`)
  );
  assert.equal(result.status, 'unavailable');
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.capabilityKey === 'producer/stmt'));
});
