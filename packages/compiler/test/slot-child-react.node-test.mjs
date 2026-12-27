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
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { emitReact } from '@proto.ui/compiler/targets/react';

const require = createRequire(import.meta.url);

async function readComponent(t, source) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-slot-child-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, 'entry.ts'), source);
  const program = createProtoProgram({
    currentDirectory: directory,
    rootNames: ['entry.ts'],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName: 'entry.ts', publicName: 'SlotOwner' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const nestedSlot = `
  import { definePrototype } from '@proto.ui/core/authoring';
  const Frame = definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'section' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'frame', setup() {
    return view => ['frame:', view.el('div', {}, [view.slot()]), 'end'];
  } });
  export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } }, name: 'slot-owner', setup() {
    return view => view.child(Frame, { key: 'frame', props: {} });
  } });
`;

const rootSlot = `
  import { definePrototype } from '@proto.ui/core/authoring';
  const Only = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'only', setup() {
    return view => view.slot();
  } });
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'slot-owner', setup() {
    return view => view.child(Only, { key: 'only', props: {} });
  } });
`;

const nestedProps = `
  import { definePrototype } from '@proto.ui/core/authoring';
  const Leaf = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'leaf', setup(def) {
    const props = def.props.define({ label: { type: 'string', default: 'leaf' } });
    return view => view.get(props.label);
  } });
  const Mid = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'mid', setup(def) {
    const props = def.props.define({ label: { type: 'string', default: 'mid' } });
    return view => view.child(Leaf, { key: 'leaf', props: { label: view.get(props.label) } });
  } });
  export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'section' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'slot-owner', setup() {
    return view => view.child(Mid, { key: 'mid', props: {} });
  } });
`;

test('React composes a keyed element-root leaf with an empty nested slot', async (t) => {
  const component = await readComponent(t, nestedSlot);
  const unit = analyzeComponent(component, 'react');
  assert.equal(localModuleBlocker(unit), undefined);
  const output = emitReact(component);
  assert.match(output, /createElement\(Frame, \{\s*key: "frame"\s*\}\)/);
  assert.match(output, /\bprops(?:_\d+)?\.children/);
  assert.doesNotMatch(output, /FieldStore/);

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
    await React.act(() => root.render(React.createElement(module.exports.SlotOwner)));
    const button = host.querySelector('button');
    const frame = host.querySelector('section');
    assert.equal(button.textContent, 'frame:end');
    assert.equal(frame.querySelector('div').textContent, '');
    await React.act(() => root.render(React.createElement(module.exports.SlotOwner)));
    assert.equal(host.querySelector('section'), frame);
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});

test('React composes a keyed bare root-slot leaf natively', async (t) => {
  const component = await readComponent(t, rootSlot);
  const unit = analyzeComponent(component, 'react');
  assert.equal(localModuleBlocker(unit), undefined);
  const output = emitReact(component);
  assert.match(output, /createElement\(Only, \{\s*key: "only"\s*\}\)/);
  assert.doesNotMatch(output, /FieldStore/);
});

test('React composes a nested props-bearing static child graph natively', async (t) => {
  const component = await readComponent(t, nestedProps);
  const unit = analyzeComponent(component, 'react');
  assert.equal(localModuleBlocker(unit), undefined);
  const output = emitReact(component);
  assert.match(output, /createElement\(Mid, \{\s*key: "mid"\s*\}\)/);
  assert.match(output, /createElement\(Leaf, \{\s*key: "leaf", label:/);
  assert.doesNotMatch(output, /FieldStore/);
});
