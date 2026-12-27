import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
const repository = path.resolve(import.meta.dirname, '../../..');
const targets = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
  gpui: emitGpui,
  flutter: emitFlutter,
};
for (const [part, viewKind] of [
  ['button/button', 'slot'],
  ['text/root', 'slot'],
  ['input/root', 'empty'],
  ['textarea/root', 'empty'],
  ['popover/content', 'slot'],
]) {
  test(`corpus ${part} produces explicit carrier metadata and only TemplateChildren`, () => {
    const fileName = path.join(repository, `packages/prototypes/base/src/${part}.proto.ts`);
    const result = produceComponentIR(
      createProtoProgram({
        rootNames: [fileName],
        project: path.join(repository, 'tsconfig.json'),
      }),
      { fileName, publicName: 'Pilot' }
    );
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.ok(result.component.rootSurface);
    assert.equal(result.component.view.kind, viewKind);
    for (const [target, emit] of Object.entries(targets)) {
      const warnings = [];
      const onWarning = (warning) => warnings.push(warning.message);
      const expectedGap =
        part === 'input/root' && target === 'web-components'
          ? ['host-name', /cannot expose "inputMode"/]
          : part === 'popover/content' && ['react', 'vue3', 'vue2'].includes(target)
            ? ['host-lowering', /anatomy with style-rule on one root/]
            : part === 'popover/content' && ['gpui', 'flutter'].includes(target)
              ? ['host-lowering', /does not implement overlay metadata regions/]
              : undefined;
      if (expectedGap) {
        assert.throws(
          () => emit(result.component, { onWarning }),
          (error) => error.code === expectedGap[0] && expectedGap[1].test(error.message)
        );
        continue;
      }
      const unit = analyzeComponent(result.component, target, onWarning);
      const body = unit.bodies.get(result.component.id);
      assert.ok(body.resolvedRootSurface, target);
      const output = emit(result.component, { onWarning });
      for (const warning of warnings) {
        assert.equal(target, 'flutter');
        assert.match(warning, /without its (accessible (labelledBy|describedBy)|minLength|wrap)/);
      }
      if (['react', 'vue3', 'vue2', 'web-components'].includes(target))
        typecheckNativeModule(output, target);
      assert.ok(output.length > 0, target);
      if (part === 'text/root') {
        if (target === 'gpui') assert.match(output, /carrier_neutral/);
        else if (target === 'flutter') assert.match(output, /KeyedSubtree/);
        else assert.match(output, /contents/);
      }
      if (part === 'input/root' || part === 'textarea/root') {
        assert.equal(body.resolvedRootSurface.resolution.kind, 'declared');
        assert.equal(
          body.resolvedRootSurface.resolution.tag,
          part === 'input/root' ? 'input' : 'textarea'
        );
      }
    }
  });
}
