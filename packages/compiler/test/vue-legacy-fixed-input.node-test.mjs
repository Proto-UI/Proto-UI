import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { emitVue3 } from '../src/targets/vue3.ts';

const source = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'legacy-fixed-shared',
  setup(def) {
    const props = def.props.define({
      locked: { type: 'boolean', optional: true, controlMode: 'fixed-instance' },
      primary: { type: 'string', optional: true, controlMode: 'dynamic' },
      override: { type: 'string', optional: true, controlMode: 'dynamic' },
      tag: { type: 'string', default: 'v1' },
    });
    const selected = def.state.define<string>('selected', { initialize: () => 'default' });
    const lockedChange = def.expose.event<boolean>('lockedChange');
    const requestPrimary = def.expose.event<string>('requestPrimary');
    const requestOverride = def.expose.event<string>('requestOverride');
    const observed = def.expose.event<boolean>('observedLocked');
    def.expose.controlled(props.locked, lockedChange);
    def.expose.controlled(props.primary, requestPrimary, selected);
    def.expose.controlled(props.override, requestOverride, selected);
    def.observe(
      props.locked,
      def.action('lockedChanged', (run) => {
        run.emit(observed, run.get(props.locked).kind === 'present');
      })
    );
    def.expose.state('selected', selected);
    return (view) =>
      view.el('span', {}, [view.get(props.tag), ':', view.get(selected)]);
  },
});`;

async function authored(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-vue-legacy-fixed-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = path.join(directory, 'entry.ts');
  await writeFile(fileName, source);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: directory,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'LegacyFixedShared' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('Vue 3 native lowering keeps fixed-instance input presence validation and observer dependencies', async (t) => {
  const ir = await authored(t);
  assert.equal(supportsLocalModule(analyzeComponent(ir, 'vue3')), false);
  assert.equal(
    supportsLocalModule(analyzeComponent(ir, 'vue3'), { sharedControlledLocals: true }),
    true
  );
  const generated = emitVue3(ir);
  assert.doesNotMatch(generated, /\bbindInputView\b/);
  assert.match(generated, /acceptedInputs\(/);
  assert.match(generated, /HostValueError/);
  assert.match(generated, /\$before\.locked\.kind !== \$after\.locked\.kind/);
  assert.match(generated, /the same input presence for this instance/);
  assert.match(generated, /LegacyFixedShared\.locked/);
});
