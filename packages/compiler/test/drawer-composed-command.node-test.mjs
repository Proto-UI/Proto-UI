import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const repository = path.resolve(import.meta.dirname, '../../..');
for (const kind of ['Trigger', 'Close']) {
  test(`Drawer ${kind} composes one disabled Button owner in compiled output`, () => {
    const fileName = path.join(
      repository,
      'packages/prototypes/base/src/drawer/composed-test.proto.ts'
    );
    const source = `
      import { definePrototype } from '@proto.ui/core/authoring';
      import { asButton } from '../button/button.proto';
      import { setupDrawer${kind}Command } from './command';
      export default definePrototype({
        name: 'composed-drawer-${kind.toLowerCase()}',
        rootSurface: { resolution: {kind:'host'}, layout: {kind:'explicit',targets:{'web-components':'block'}} },
        setup(def) { setupDrawer${kind}Command(def, asButton()); return r => r.slot(); }
      });`;
    const result = produceComponentIR(
      createProtoProgram({
        rootNames: [fileName],
        sourceOverrides: { [fileName]: source },
        project: path.join(repository, 'tsconfig.json'),
      }),
      { fileName, publicName: 'Composed' }
    );
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const output = emitWebComponents(result.component);
    typecheckNativeModule(output, 'web-components');
  });
}
