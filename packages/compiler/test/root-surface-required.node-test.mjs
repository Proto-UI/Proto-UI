import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

import { validateComponent } from '../src/targets/validate.ts';
import { readonlyBadge, localCounter } from './fixtures/backend-programs.ts';
import { localCounter as gpuiCounter } from './fixtures/gpui-v6-programs.ts';
import { capturedPair } from './fixtures/native-semantics.ts';
import { controlledSelection } from './fixtures/vue-backend-programs.ts';
import { flutterLocalCounter, flutterFocusProbe } from './fixtures/flutter-segment-programs.ts';

const entry = path.join(import.meta.dirname, 'required-surface.proto.ts');
const neutral = { resolution: { kind: 'host' }, layout: { kind: 'neutral' } };
function produce(surface, setup = 'return r=>r.slot();') {
  const source = `import {definePrototype,asControlLabel} from '@proto.ui/core/authoring';
    export default definePrototype({name:'required-surface',rootSurface:${JSON.stringify(surface)},setup(def){${setup}}});`;
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      sourceOverrides: { [entry]: source },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    }),
    { fileName: entry, publicName: 'Fixture' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}
const allEmitters = { ...emitters, gpui: emitGpui, flutter: emitFlutter };

test('raw IR cannot bypass mandatory surface admission with a slot, plain element or empty template', () => {
  const valid = produce(neutral);
  for (const view of [
    valid.view,
    { kind: 'element', tag: 'div', children: [valid.view], source: valid.source },
    { kind: 'empty', source: valid.source },
  ]) {
    const missing = { ...valid, view };
    delete missing.rootSurface;
    for (const [target, emit] of Object.entries(allEmitters))
      assert.throws(
        () => emit(missing),
        (error) =>
          error.code === 'root-surface' && /require explicit rootSurface/.test(error.message),
        target
      );
  }
});

test('every composed component body requires its own surface metadata', () => {
  const valid = produce(neutral);
  const { version, types, keys, externs, components, rootSurface, ...body } = valid;
  const child = { ...body, id: 'unannotated-child', name: 'UnannotatedChild' };
  const missingChild = { ...valid, components: [child] };
  for (const [target, emit] of Object.entries(allEmitters))
    assert.throws(
      () => emit(missingChild),
      (error) =>
        error.code === 'root-surface' && /require explicit rootSurface/.test(error.message),
      target
    );
});

test('a native-control sentinel is not accepted as TemplateChildren even in raw IR', () => {
  const valid = produce(
    { resolution: { kind: 'declared', tag: 'input' }, layout: { kind: 'explicit', targets: {} } },
    "def.native.textControl({lineMode:'single'});return ()=>null;"
  );
  const sentinel = {
    ...valid,
    view: { kind: 'element', tag: 'native-control', children: [], source: valid.source },
  };
  for (const [target, emit] of Object.entries(allEmitters))
    assert.throws(
      () => emit(sentinel),
      (error) =>
        error.code === 'ir-shape' && /cannot appear in TemplateChildren/.test(error.message),
      target
    );
});

test('a template button remains nested input and never becomes the label root owner', () => {
  const ir = produce(
    {
      resolution: { kind: 'host' },
      layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
    },
    "asControlLabel().label({naming:true,activation:false});return r=>r.el('button',{},['Nested']);"
  );
  const info = analyzeComponent(ir, 'web-components').bodies.get(ir.id);
  assert.equal(info.controlLabel.ownPress, undefined);
  assert.deepEqual(info.controlLabel.nestedPress, ir.view.source);
});

test('an explicit host with empty children does not become an inferred pass-through slot', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const modules = Object.fromEntries(
    ['empty', 'slot'].map((kind) => {
      const output = emitters['web-components'](
        produce(neutral, kind === 'empty' ? 'return ()=>null;' : 'return r=>r.slot();')
      );
      typecheckNativeModule(output, 'web-components');
      return [kind, output];
    })
  );
  const traces = await inputTraces(
    browser,
    'web-components',
    'Fixture',
    modules,
    async ({ name }) => {
      const Fixture = window.consumer[name];
      customElements.define(`required-${name}`, Fixture);
      const shell = document.createElement(`required-${name}`);
      const caller = document.createElement('b');
      caller.textContent = 'caller';
      shell.append(caller);
      document.body.append(shell);
      await new Promise((r) => setTimeout(r, 0));
      const result = {
        text: shell.textContent,
        children: shell.children.length,
        carrier: shell.isConnected,
        layout: shell.getAttribute('data-pui-root-layout'),
        sameCaller: shell.firstElementChild === caller,
      };
      shell.remove();
      await new Promise((resolve) => setTimeout(resolve, 0));
      result.retiredCaller = caller.parentNode === shell;
      document.body.append(shell);
      await new Promise((resolve) => setTimeout(resolve, 0));
      result.reconnectedText = shell.textContent;
      shell.remove();
      return result;
    }
  );
  assert.deepEqual(traces.empty, {
    text: '',
    children: 0,
    carrier: true,
    layout: 'contents',
    sameCaller: false,
    retiredCaller: true,
    reconnectedText: '',
  });
  assert.deepEqual(traces.slot, {
    text: 'caller',
    children: 1,
    carrier: true,
    layout: 'contents',
    sameCaller: true,
    retiredCaller: true,
    reconnectedText: 'caller',
  });
});

test('handwritten behavior fixtures declare a separate carrier rather than borrowing their template root', () => {
  for (const make of [
    readonlyBadge,
    localCounter,
    gpuiCounter,
    capturedPair,
    controlledSelection,
    flutterLocalCounter,
    flutterFocusProbe,
  ]) {
    const ir = make();
    // flutterLocalCounter owns a declared button carrier; every other fixture here
    // declares a separate materialized carrier rather than borrowing its template root.
    assert.deepEqual(
      ir.rootSurface.resolution,
      make === flutterLocalCounter ? { kind: 'declared', tag: 'button' } : { kind: 'materialized' }
    );
    assert.equal(ir.rootSurface.layout.kind, 'explicit');
    assert.doesNotThrow(() => validateComponent(ir), make.name);
  }
});
