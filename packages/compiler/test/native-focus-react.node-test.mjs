import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);

function focusProgram({ setup = '', extra = '' } = {}) {
  const source = `import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'section' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'focus-probe', setup(def) {
      const focus = asFocusable();
      ${setup}
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      ${extra}
      return (view) => view.get(focus.focused) ? 'Focused' : 'Idle';
    } });`;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'FocusProbe' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('a root focus publication without command or inputs lowers natively on the shared web hosts', () => {
  const ir = focusProgram();
  assert.deepEqual(
    ir.capabilities.map((cap) => cap.kind),
    ['focus']
  );
  const unit = analyzeComponent(ir, 'react');
  const focus = unit.ir.capabilities[0];
  assert.equal(focus.inputs.length, 0);
  assert.equal(focus.meta?.command, undefined);
  assert.match(focus.meta.publish, /^domain:focus:publish/);
  assert.equal(localModuleBlocker(unit), undefined);

  const generated = emitReact(ir);
  assert.match(
    generated,
    /import \{ createFocusTarget \} from "@proto\.ui\/compiler\/support\/traits";/
  );
  assert.match(generated, /const \[\$focusTarget\] = useState\(\(\) => createFocusTarget\(\)\);/);
  assert.match(
    generated,
    /\$focusTarget\.attach\(_root, \$signal, \(([A-Za-z0-9_$]+), ([A-Za-z0-9_$]+)\) => observeNativeAction\(publishFocus\(\1, \2\)\), undefined\);/
  );
  assert.match(generated, /\btabIndex: 0\b/);
  assert.match(generated, /\bref: rootSurfaceLayoutRef\(\$bindView\)/);
  assert.doesNotMatch(generated, /\bbindInputView\b/);
});

test('the focus slice uses the shared TypeScript web host bindings', () => {
  const ir = focusProgram();
  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    assert.equal(localModuleBlocker(analyzeComponent(ir, target)), undefined, target);
    const generated = emit(ir);
    assert.match(generated, /createFocusTarget/, target);
    assert.match(
      generated,
      /\$focusTarget\.attach\(_root, \$signal, \(([A-Za-z0-9_$]+), ([A-Za-z0-9_$]+)\) => observeNativeAction\(publishFocus\(\1, \2\)\)/,
      target
    );
    assert.match(generated, /tabindex: String\(0\)/, target);
    assert.doesNotMatch(generated, /\bbindInputView\b/, target);
  }
});

test('focus exposes configured commands, eligibility inputs and accessible siblings natively', () => {
  const command = focusProgram({ extra: `def.expose.method('focusSelf', focus.focusSelf);` });
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    assert.equal(localModuleBlocker(analyzeComponent(command, target)), undefined, target);
    const generated = emit(command);
    assert.match(generated, /focusSelf\(options\?: FocusRequestOptions\): void/, target);
    assert.match(generated, /\$focusTarget\.focusSelf\(options\)/, target);
    assert.doesNotMatch(generated, /\bbindInputView\b/, target);
  }
  const sibling = structuredClone(command);
  sibling.capabilities = [
    { kind: 'focus', inputs: [], source: sibling.source },
    { kind: 'accessible', inputs: [], source: sibling.source },
  ];
  assert.equal(localModuleBlocker(analyzeComponent(sibling, 'react')), undefined);
  const generated = emitReact(sibling);
  assert.match(generated, /createFocusTarget/);
  assert.doesNotMatch(generated, /\bbindInputView\b/);
  const disabled = focusProgram({
    setup: `const focusProps = def.props.define({ disabled: { type: 'boolean', default: false } });`,
    extra: `focus.configure({ disabled: focusProps.disabled });`,
  });
  assert.equal(localModuleBlocker(analyzeComponent(disabled, 'react')), undefined);
  const disabledGenerated = emitReact(disabled);
  assert.match(
    disabledGenerated,
    /\$focusTarget\.attach\(_root, \$signal, [\s\S]*?return !\$inputs\.disabled;/
  );
  assert.doesNotMatch(disabledGenerated, /\bbindInputView\b/);
});
