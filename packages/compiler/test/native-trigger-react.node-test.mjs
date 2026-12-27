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
import { authoredSource } from './fixtures/authoring-source.mjs';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);

function pressTrigger() {
  const source = `import { asTrigger, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } }, name: 'press-trigger', setup(def) {
      asTrigger();
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const bump = def.action('bump', (run) => {
        run.set(count, run.get(count) + 1);
      });
      def.expose.state('count', count);
      def.event.on('press.commit', bump);
      return (view) => view.get(count) === 0 ? 'Zero' : 'Pressed';
    } });`;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'PressTrigger' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('a trigger press connection lowers through the native TriggerRoute surface on React', () => {
  const ir = pressTrigger();
  assert.equal(ir.capabilities[0]?.kind, 'trigger');
  const unit = analyzeComponent(ir, 'react');
  assert.ok(unit.bodies.get(ir.id).reservedProps.includes('puiTriggerParent'));
  assert.equal(localModuleBlocker(unit), undefined);
  const generated = emitReact(ir);
  assert.match(
    generated,
    /import \{ TriggerRoute \} from "@proto\.ui\/compiler\/support\/traits";/
  );
  assert.match(generated, /readonly puiTriggerParent\?: TriggerRoute;/);
  assert.match(
    generated,
    /\$triggerRoute\.attach\(_root, \$signal, \$owner\.read\(\)\.puiTriggerParent, true, \{/
  );
  assert.doesNotMatch(generated, /\bonClick\b/);
});

test('the trigger slice uses the shared TypeScript web host bindings', () => {
  const ir = pressTrigger();
  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    assert.equal(localModuleBlocker(analyzeComponent(ir, target)), undefined, target);
    const generated = emit(ir);
    assert.match(generated, /TriggerRoute/, target);
    assert.match(generated, /\.attach\(/, target);
  }
});

test('a trigger surface without press connections keeps its parent route natively', () => {
  const result = authoredSource(
    new URL('./fixtures/authoring-native-traits/traits.proto.ts.txt', import.meta.url),
    'NativeTrigger',
    'NativeTrigger'
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    assert.equal(localModuleBlocker(analyzeComponent(ir, target)), undefined, target);
    const generated = emit(ir);
    assert.match(generated, /TriggerRoute/, target);
    assert.match(generated, /\$triggerRoute\.attach\([^,]+, [^,]+, [^,]+, true, \{\}\)/, target);
  }
  const react = emitReact(ir);
  assert.match(react, /\bref: rootSurfaceLayoutRef\(\$bindView\)/);
  assert.doesNotMatch(react, /\bbindInputView\b|\buseRetainedInputs\b/);
  assert.equal(react.match(/\busePublishedInputs\(/g)?.length, 1);
});
