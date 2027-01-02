import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

test('Duostrap Select has a Web-only retained Content while the canonical default remains portable', async () => {
  const repoRoot = path.resolve(import.meta.dirname, '../../..');
  const names = ['Root', 'Trigger', 'Content', 'Item', 'Value'];
  const rootNames = names.map((name) =>
    path.join(repoRoot, 'packages/prototypes/duostrap/src/select', `${name.toLowerCase()}.proto.ts`)
  );
  const program = createProtoProgram({
    rootNames,
    project: path.join(repoRoot, 'tsconfig.json'),
  });
  const produce = (exportName) =>
    rootNames.map((fileName, index) => {
      const part = produceComponentIR(program, {
        fileName,
        publicName: `DuostrapSelect${names[index]}`,
        exportName: index === 2 ? exportName : 'default',
      });
      assert.equal(part.status, 'produced', JSON.stringify(part.diagnostics));
      assert.deepEqual(part.diagnostics, []);
      return part;
    });
  const defaults = produce('default');
  const web = produce('webRetainedSelectContent');
  const policies = (input) =>
    input[2].component.capabilities.find((capability) => capability.kind === 'presence').policies;
  assert.notEqual(policies(defaults)?.content, 'retain');
  assert.equal(policies(web)?.content, 'retain');

  for (const [target, emit] of Object.entries({
    react: emitReact,
    vue3: emitVue3,
    vue2: emitVue2,
    'web-components': emitWebComponents,
    flutter: emitFlutter,
    gpui: emitGpui,
  })) {
    const standard = await planMultiPartSharing(defaults, target, { pureFunctions: false });
    assert.ok(emit(defaults[2].component, { ...standard.parts[2], onWarning() {} }).length, target);
    const linked = await planMultiPartSharing(web, target, { pureFunctions: false });
    if (target === 'flutter' || target === 'gpui') {
      assert.throws(
        () => emit(web[2].component, { ...linked.parts[2], onWarning() {} }),
        /presence policy content=retain/,
        target
      );
      continue;
    }
    const warnings = [];
    assert.ok(
      emit(web[2].component, {
        ...linked.parts[2],
        onWarning(diagnostic) {
          warnings.push(diagnostic.message);
        },
      }).length,
      target
    );
    assert.deepEqual(warnings, [], target);
    for (const index of [0, 1, 3, 4]) {
      assert.equal(
        emit(defaults[index].component, linked.parts[index]),
        emit(web[index].component, linked.parts[index]),
        `${target} changes the unaffected ${names[index]} part`
      );
    }
  }
});
