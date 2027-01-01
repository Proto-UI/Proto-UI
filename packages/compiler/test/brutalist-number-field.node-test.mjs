import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { analyzeProtoProgram, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const parts = ['root', 'input', 'control', 'label'];
const web = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

test('Brutalist Number Field uses the same authored Base closures on all six compiler targets', async (t) => {
  const files = parts.map((part) =>
    path.join(root, `packages/prototypes/brutalist/src/number-field/${part}.proto.ts`)
  );
  const program = createProtoProgram({
    rootNames: files,
    project: path.join(root, 'tsconfig.json'),
  });
  assert.deepEqual(analyzeProtoProgram(program).diagnostics, []);
  const components = files.map((fileName) => {
    const produced = produceComponentIR(program, { fileName, publicName: 'NumberFieldPart' });
    assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
    assert.deepEqual(produced.diagnostics, []);
    return produced.component;
  });
  for (const [target, emit] of Object.entries(web))
    await t.test(target, () => {
      const modules = components.map((component) => emit(component));
      typecheckNativeModule(modules, target);
    });

  for (const [target, emit] of Object.entries({ flutter: emitFlutter, gpui: emitGpui }))
    await t.test(`${target} source emission`, () => {
      for (const [index, component] of components.entries()) {
        // The app build also shares nominal context keys and anatomy families across parts.
        const shared = new Map(
          [...(component.families ?? []), ...component.keys.map(({ binding }) => binding)].map(
            ({ id }, i) => [id, target === 'gpui' ? `super::shared_${i}` : `shared_${i}.dart`]
          )
        );
        const code = emit(component, {
          shared,
          onWarning(warning) {
            assert.equal(target, 'flutter');
            assert.equal(warning.code, 'host-unexpressed');
            assert.equal(warning.category, 'host-limit');
            assert.ok(warning.source?.file);
          },
        });
        assert.ok(code.length > 0, `${target}/${parts[index]}`);
      }
    });
});
