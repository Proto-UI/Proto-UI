import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '@proto.ui/compiler/producer';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { assertLocalOnlySupport } from './fixtures/assert-local-only-support.mjs';

const require = createRequire(import.meta.url);

test('a proven local React counter uses native state and handles batched clicks', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-local-react-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(
    path.join(directory, 'entry.ts'),
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } }, name: 'local-counter', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const increment = def.action('increment', run => {
        run.set(count, run.get(count) + 1);
      });
      def.event.on('press.commit', increment);
      const label = def.derive('label', read => read.get(count) === 2 ? 'two' : read.get(count) === 1 ? 'one' : 'zero');
      return view => view.get(label);
    } });
  `
  );
  const program = createProtoProgram({
    currentDirectory: directory,
    rootNames: ['entry.ts'],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName: 'entry.ts', publicName: 'LocalCounter' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const unit = analyzeComponent(result.component, 'react');
  assert.equal(unit.bodies.get('LocalCounter').localOnly, true);
  const output = emitReact(result.component);
  assertLocalOnlySupport(output);
  assert.match(output, /useState/);

  const window = new Window({ url: 'http://localhost/' });
  const names = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'navigator'];
  const previous = new Map(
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
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct);
    else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  const { outputText } = ts.transpileModule(output, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(require, module, module.exports);
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const root = createRoot(host);
  try {
    await React.act(() => root.render(React.createElement(module.exports.LocalCounter)));
    const button = host.querySelector('button');
    assert.equal(button.textContent, 'zero');
    await React.act(() => {
      button.click();
      button.click();
    });
    assert.equal(button.textContent, 'two');
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
