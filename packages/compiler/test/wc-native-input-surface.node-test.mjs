import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR, AUTHORING_DECLARATIONS } from '../src/producer.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
const repository = path.resolve(import.meta.dirname, '../../..');
test('declared Base Input maps reserved native hints through setProps without overriding HTMLElement IDL', async (t) => {
  const fileName = path.join(repository, 'packages/prototypes/base/src/input/root.proto.ts');
  const result = produceComponentIR(
    createProtoProgram({ rootNames: [fileName], project: path.join(repository, 'tsconfig.json') }),
    { fileName, publicName: 'Input' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const output = emitWebComponents(result.component);
  typecheckNativeModule(output, 'web-components');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const traces = await inputTraces(
    browser,
    'web-components',
    'Input',
    { input: output },
    async () => {
      const Input = window.consumer.input;
      customElements.define('hint-input', Input);
      const host = document.createElement('hint-input');
      host.setProps({ inputMode: 'numeric', enterKeyHint: 'search', defaultValue: 'initial' });
      document.body.append(host);
      await new Promise((r) => setTimeout(r, 0));
      const input = host.querySelector('input');
      const first = {
        inputMode: input.inputMode,
        enterKeyHint: input.enterKeyHint,
        value: input.value,
        idlOverride: !!Object.getOwnPropertyDescriptor(Input.prototype, 'inputMode'),
      };
      input.value = 'dirty';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'y' }));
      host.setProps({ inputMode: 'decimal', enterKeyHint: 'done' });
      await new Promise((r) => setTimeout(r, 0));
      const second = {
        inputMode: input.inputMode,
        enterKeyHint: input.enterKeyHint,
        value: input.value,
        same: host.querySelector('input') === input,
      };
      host.remove();
      return { first, second };
    }
  );
  assert.deepEqual(traces.input, {
    first: { inputMode: 'numeric', enterKeyHint: 'search', value: 'initial', idlOverride: false },
    second: { inputMode: 'decimal', enterKeyHint: 'done', value: 'dirty', same: true },
  });
});
test('unowned native hint inputs and unrelated HTMLElement collisions still diagnose', () => {
  for (const name of ['inputMode', 'remove']) {
    const fileName = path.join(repository, 'packages/compiler/test/native-collision.proto.ts');
    const source = `import {definePrototype} from '@proto.ui/core/authoring';export default definePrototype({name:'bad',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{'web-components':'block'}}},setup(def){const p=def.props.define({${name}:{type:'string',default:''}});return r=>r.el('span',{},[r.get(p.${name})]);}});`;
    const result = produceComponentIR(
      createProtoProgram({
        rootNames: [fileName],
        sourceOverrides: { [fileName]: source },
        compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
      }),
      { fileName, publicName: 'Bad' }
    );
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.throws(
      () => emitWebComponents(result.component),
      (e) => e.code === 'host-name' && e.message.includes(name)
    );
  }
});
