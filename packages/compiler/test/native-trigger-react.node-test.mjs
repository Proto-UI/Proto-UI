import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { emitReact } from '../src/targets/react.ts';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);

function pressTrigger() {
  const source = `import { asTrigger, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'press-trigger', setup(def) {
      asTrigger();
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const bump = def.action('bump', (run) => {
        run.set(count, run.get(count) + 1);
      });
      def.expose.state('count', count);
      def.event.on('press.commit', bump);
      return (view) => view.el('button', {}, [view.get(count) === 0 ? 'Zero' : 'Pressed']);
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
  assert.equal(supportsLocalModule(unit), true);
  const generated = emitReact(ir);
  assert.match(generated, /import \{ TriggerRoute \} from "@proto\.ui\/compiler\/support\/traits";/);
  assert.match(generated, /readonly puiTriggerParent\?: TriggerRoute;/);
  assert.match(
    generated,
    /\$triggerRoute\.attach\(_root, \$signal, \$owner\.read\(\)\.puiTriggerParent, true, \{/
  );
  assert.doesNotMatch(generated, /\bonClick\b/);
});

test('the trigger slice remains scoped to React and still delegates the shared hosts', () => {
  const ir = pressTrigger();
  assert.equal(supportsLocalModule(analyzeComponent(ir, 'vue3')), false);
  assert.equal(supportsLocalModule(analyzeComponent(ir, 'vue2')), false);
});
