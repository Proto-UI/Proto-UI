import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';

const repository = path.resolve(import.meta.dirname, '../../..');
// These public factories still use the legacy 0.3 definition API. Adding a
// Root Surface is not an authoring-language conversion: never silently admit
// their runtime/module implementation by guessing a native template shape.
for (const [family, exportName] of [
  ['command', 'commandInput'],
  ['autocomplete', 'autocompleteTextarea'],
  ['navigation-menu', 'navigationMenuLink'],
  ['menubar', 'menubarRoot'],
]) {
  test(`public ${exportName} remains fail-closed until its legacy behavior has compiler admission`, () => {
    const fileName = path.join(repository, `packages/prototypes/base/src/${family}/index.ts`);
    const result = produceComponentIR(
      createProtoProgram({
        rootNames: [fileName],
        project: path.join(repository, 'tsconfig.json'),
      }),
      { fileName, exportName, publicName: 'Factory' }
    );
    assert.equal(result.status, 'unavailable');
    assert.ok(result.diagnostics.some((diagnostic) => diagnostic.severity === 'error'));
    assert.equal(result.component, undefined);
  });
}

for (const [part, tag] of [
  ['image/root', 'img'],
  ['native-file-input/root', 'input'],
]) {
  test(`migrated ${part} produces an explicit native leaf without a template sentinel`, async () => {
    const fileName = path.join(repository, `packages/prototypes/base/src/${part}.proto.ts`);
    const result = produceComponentIR(
      createProtoProgram({
        rootNames: [fileName],
        project: path.join(repository, 'tsconfig.json'),
      }),
      { fileName, publicName: 'NativeLeaf' }
    );
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.equal(result.component.view.kind, 'empty');
    assert.deepEqual(result.component.rootSurface.resolution, { kind: 'declared', tag });
    for (const [target, name] of Object.entries({
      react: 'emitReact',
      vue3: 'emitVue3',
      vue2: 'emitVue2',
      'web-components': 'emitWebComponents',
      gpui: 'emitGpui',
      flutter: 'emitFlutter',
    })) {
      const emit = (await import(`../src/targets/${target}.ts`))[name];
      const gap =
        part === 'native-file-input/root'
          ? ['gpui', 'flutter'].includes(target)
            ? /does not implement capability file-picker/
            : /focus with file-picker on one root/
          : target === 'gpui'
            ? /does not implement capability image-view/
            : null;
      if (gap) {
        assert.throws(
          () => emit(result.component),
          (error) => error.code === 'host-lowering' && gap.test(error.message)
        );
      } else {
        const output = emit(result.component);
        assert.ok(output.length > 0);
        if (['react', 'vue3', 'vue2', 'web-components'].includes(target)) {
          const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');
          typecheckNativeModule(output, target);
        }
      }
    }
  });
}
