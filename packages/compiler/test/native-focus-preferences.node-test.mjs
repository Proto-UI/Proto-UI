import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);

function probeProgram({
  configure = true,
  extra = '',
  view = "view.el('section', {}, [view.get(contrast)])",
} = {}) {
  const source = `import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'focus-preference-probe', setup(def) {
      const props = def.props.define({
        focusDisabled: { type: 'boolean', default: false },
      });
      const focus = asFocusable();
      ${configure ? 'focus.configure({ disabled: props.focusDisabled });' : ''}
      const contrast = def.meta.preference('preference.contrast');
      const forced = def.meta.preference('preference.forcedColors');
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.state('contrast', contrast);
      def.expose.state('forced', forced);
      ${extra}
      return (view) => ${view};
    } });`;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, {
    fileName: entry,
    publicName: 'FocusPreferenceProbe',
  });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('focus eligibility and preferences share one native owner on the web hosts', () => {
  const ir = probeProgram();
  assert.deepEqual(ir.capabilities.map((cap) => cap.kind).sort(), ['focus', 'preferences']);
  const unit = analyzeComponent(ir, 'react');
  const focus = unit.ir.capabilities.find((cap) => cap.kind === 'focus');
  const preferences = unit.ir.capabilities.find((cap) => cap.kind === 'preferences');
  assert.deepEqual(focus.inputs.map((input) => input.name), ['disabled']);
  assert.match(focus.meta.publish, /^domain:focus:publish/);
  assert.equal(focus.meta.command, undefined);
  assert.match(preferences.meta.publish, /^domain:preferences:publish/);
  assert.deepEqual(preferences.meta.items.map((item) => item.key), [
    'preference.contrast',
    'preference.forcedColors',
  ]);
  assert.equal(supportsLocalModule(unit), true);

  const generated = emitReact(ir);
  assert.match(
    generated,
    /import \{[^}]*PreferenceObserver[^}]*\} from "@proto\.ui\/compiler\/support\/preferences";/
  );
  assert.match(
    generated,
    /import \{ createFocusTarget \} from "@proto\.ui\/compiler\/support\/traits";/
  );
  assert.match(generated, /readonly focusDisabled\?: boolean;/);
  assert.match(generated, /readonly preferenceSource\?: WebPreferenceSource;/);
  assert.match(
    generated,
    /const \[\$preferences\] = useState\(\(\) => new PreferenceObserver\(\["preference\.contrast", "preference\.forcedColors"\]\)\);/
  );
  assert.match(generated, /const \[\$focusTarget\] = useState\(\(\) => createFocusTarget\(\)\);/);
  assert.match(
    generated,
    /useLayoutEffect\(\(\) => \$preferences\.update\(props\.preferenceSource\), \[props\.preferenceSource\]\);/
  );
  assert.match(generated, /\$focusTarget\.attach\(_root, \$signal,/);
  assert.match(
    generated,
    /\$focusTarget\.attach\(_root, \$signal, \(([A-Za-z0-9_$]+), ([A-Za-z0-9_$]+)\) =>[\s\S]{0,100}?observeNativeAction\(publishFocus\(\1, \2\)\)/
  );
  assert.match(
    generated,
    /\(\) => \{\s*const ([A-Za-z0-9_$]+) = \$owner\.read\(\);\s*return !\(?\1\.focusDisabled\)?;\s*\}/
  );
  assert.match(generated, /\$preferences\.attach\(_root, \$signal, \(?\$preferenceValues\)? => \{/);
  assert.match(
    generated,
    /observeNativeAction\(publishPreferences\(\$preferenceValues\[0\], \$preferenceValues\[1\]\)\);/
  );
  assert.match(generated, /\}, \$owner\.read\(\)\.preferenceSource\);/);
  assert.match(generated, /\btabIndex: [^\n]*\? -1 : 0\b/);
  assert.doesNotMatch(generated, /\bbindInputView\b/);
});

test('the focus and preferences contracts use the shared Vue bindings', () => {
  const ir = probeProgram();
  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    assert.equal(supportsLocalModule(analyzeComponent(ir, target)), true, target);
    const generated = emit(ir);
    assert.match(generated, /PreferenceObserver/, target);
    assert.match(generated, /createFocusTarget/, target);
    assert.match(generated, /preferenceSource/, target);
    assert.match(generated, /\$preferences\.update\(/, target);
    assert.match(
      generated,
      /\$preferences\.attach\(_root, \$signal, \(?\$preferenceValues\)? => \{/,
      target
    );
    assert.match(
      generated,
      /\(\) => \{\s*const ([A-Za-z0-9_$]+) = \$owner\.read\(\);\s*return !\(?\1\.focusDisabled\)?;\s*\}/,
      target
    );
    assert.match(
      generated,
      /tabindex: String\([^\n]*focusDisabled \? -1 : 0\)/,
      target
    );
    assert.doesNotMatch(generated, /\bbindInputView\b/, target);
  }
});

test('the cross-capability slice stays bounded by its capability and host contracts', () => {
  const ir = probeProgram();
  const unit = analyzeComponent(ir, 'react');

  const noDisabledInput = probeProgram({ configure: false });
  for (const target of ['react', 'vue2', 'vue3'])
    assert.equal(supportsLocalModule(analyzeComponent(noDisabledInput, target)), false, target);

  const command = probeProgram({ extra: "def.expose.method('focusSelf', focus.focusSelf);" });
  assert.equal(supportsLocalModule(analyzeComponent(command, 'react')), false);

  const preferencesUnsupported = {
    ...unit,
    description: {
      ...unit.description,
      realizations: {
        ...unit.description.realizations,
        preferences: { role: 'unsupported', reason: 'fixture target omits preferences' },
      },
    },
  };
  assert.equal(supportsLocalModule(preferencesUnsupported), false);

  const noPreferenceSource = {
    ...unit,
    description: {
      ...unit.description,
      realizations: {
        ...unit.description.realizations,
        preferences: {
          ...unit.description.realizations.preferences,
          reservedProps: [],
        },
      },
    },
  };
  assert.equal(supportsLocalModule(noPreferenceSource), false);

  const noFocusDisabledContract = {
    ...unit,
    description: {
      ...unit.description,
      realizations: {
        ...unit.description.realizations,
        focus: {
          ...unit.description.realizations.focus,
          inputs: [],
        },
      },
    },
  };
  assert.equal(supportsLocalModule(noFocusDisabledContract), false);

  const sibling = {
    ...ir,
    capabilities: [...ir.capabilities, { kind: 'accessible', inputs: [], source: ir.source }],
  };
  assert.equal(supportsLocalModule(analyzeComponent(sibling, 'react')), false);
});
