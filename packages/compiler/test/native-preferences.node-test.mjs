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
import { emitWebComponents } from '../src/targets/web-components.ts';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);

function preferenceSource({
  expose = true,
  view = "view.el('section', {}, [view.get(contrast)])",
} = {}) {
  return `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'preference-probe', setup(def) {
      const contrast = def.meta.preference('preference.contrast');
      const forced = def.meta.preference('preference.forcedColors');
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const bump = def.action('bump', (run) => { run.set(count, run.get(count) + 1); });
      ${expose ? "def.expose.state('count', count); def.expose.state('contrast', contrast); def.expose.state('forced', forced); def.expose.action('bump', bump);" : ''}
      return (view) => ${view};
    } });`;
}

function produceProgram(source, publicName = 'PreferenceProbe') {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function focusPreferenceSource() {
  return `import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'focus-preference-probe', setup(def) {
      const focus = asFocusable();
      const contrast = def.meta.preference('preference.contrast');
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.state('contrast', contrast);
      return (view) => view.el('div', {}, [view.get(contrast)]);
    } });`;
}

test('a single root preference publisher lowers natively on the shared web hosts', () => {
  const ir = produceProgram(preferenceSource());
  const unit = analyzeComponent(ir, 'react');
  assert.deepEqual(
    unit.ir.capabilities.map((cap) => cap.kind),
    ['preferences']
  );
  const preferences = unit.ir.capabilities[0];
  assert.deepEqual(
    preferences.meta?.items?.map((item) => item.key),
    ['preference.contrast', 'preference.forcedColors']
  );
  assert.equal(preferences.meta.publish, 'domain:preferences:publish');
  assert.equal(supportsLocalModule(unit), true);

  const generated = emitReact(ir);
  assert.match(
    generated,
    /import \{[^}]*PreferenceObserver[^}]*\} from "@proto\.ui\/compiler\/support\/preferences";/
  );
  assert.match(generated, /readonly preferenceSource\?: WebPreferenceSource;/);
  assert.match(
    generated,
    /const \[\$preferences\] = useState\(\(\) => new PreferenceObserver\(\["preference\.contrast", "preference\.forcedColors"\]\)\);/
  );
  assert.match(
    generated,
    /useLayoutEffect\(\(\) => \$preferences\.update\([^)]*\.preferenceSource\), \[[^\]]+\.preferenceSource\]\);/
  );
  assert.match(
    generated,
    /\$preferences\.attach\([^,]+,\s*\$signal,\s*(?:\(\$[A-Za-z0-9_]+\)|\$[A-Za-z0-9_]+)\s*=>\s*\{/
  );
  assert.match(
    generated,
    /observeNativeAction\((?:act_)?publishPreferences\(\$[A-Za-z0-9_]+\[0\],\s*\$[A-Za-z0-9_]+\[1\]\)\);/
  );
  assert.match(generated, /\}, \$owner\.read\(\)\.preferenceSource\);/);
  assert.match(generated, /\bref: \$bindView\b/);
  assert.doesNotMatch(generated, /\bbindInputView\b/);
});

test('the preference slice uses the shared TypeScript web host bindings', () => {
  const ir = produceProgram(preferenceSource());
  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
    ['web-components', emitWebComponents],
  ]) {
    assert.equal(supportsLocalModule(analyzeComponent(ir, target)), true, target);
    const generated = emit(ir);
    assert.match(generated, /PreferenceObserver/, target);
    assert.match(generated, /preferenceSource/, target);
    assert.match(
      generated,
      /\$preferences\.attach\([^,]+,\s*\$signal,\s*(?:\(\$[A-Za-z0-9_]+\)|\$[A-Za-z0-9_]+)\s*=>\s*\{/,
      target
    );
    assert.match(
      generated,
      /observeNativeAction\((?:act_)?publishPreferences\(\$[A-Za-z0-9_]+\[0\],\s*\$[A-Za-z0-9_]+\[1\]\)\);/,
      target
    );
    assert.match(generated, /\$preferences\.update\(/, target);
    assert.doesNotMatch(generated, /\bbindInputView\b/, target);
  }
});

test('a root focus and preference domain pair composes through one native module', () => {
  const ir = produceProgram(focusPreferenceSource(), 'FocusPreferenceProbe');
  const unit = analyzeComponent(ir, 'react');
  assert.deepEqual(
    unit.ir.capabilities.map((cap) => cap.kind),
    ['focus', 'preferences']
  );
  assert.equal(supportsLocalModule(unit), true);

  const react = emitReact(ir);
  assert.match(react, /createFocusTarget/);
  assert.match(react, /PreferenceObserver/);
  assert.match(
    react,
    /\.attach\(_root, \$signal, \(([A-Za-z0-9_$]+), ([A-Za-z0-9_$]+)\) => observeNativeAction\(publishFocus/
  );
  assert.match(react, /observeNativeAction\((?:act_)?publishPreferences/);
  assert.match(react, /\bref: \$bindView\b/);
  assert.doesNotMatch(react, /\bbindInputView\b/);

  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
    ['web-components', emitWebComponents],
  ]) {
    assert.equal(supportsLocalModule(analyzeComponent(ir, target)), true, target);
    const generated = emit(ir);
    assert.match(generated, /createFocusTarget/, target);
    assert.match(generated, /PreferenceObserver/, target);
    assert.match(generated, /publishFocus/, target);
    assert.match(generated, /publishPreferences/, target);
    assert.doesNotMatch(generated, /\bbindInputView\b/, target);
  }

  const siblingUnit = analyzeComponent(ir, 'react');
  const siblingIR = structuredClone(unit.ir);
  siblingIR.capabilities.push({ kind: 'scroll', inputs: [], source: ir.source });
  assert.equal(
    supportsLocalModule({ ...siblingUnit, ir: siblingIR }),
    false,
    'focus+preferences composition must not admit an unadmitted sibling capability'
  );
});

test('a view-only preference domain publishes through a native owner on the Web hosts', () => {
  const ir = produceProgram(
    `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'preference-view', setup(def) {
      const contrast = def.meta.preference('preference.contrast');
      return (view) => view.el('section', {}, [view.get(contrast)]);
    } });`,
    'PreferenceView'
  );
  const unit = analyzeComponent(ir, 'react');
  assert.equal(supportsLocalModule(unit), true);
  const react = emitReact(ir);
  assert.match(react, /PreferenceObserver/);
  assert.match(react, /useRetainedInputs/);
  assert.match(react, /set_preference_contrast\(preference_contrastRef\.current = value0\)/);
  assert.match(
    react,
    /return createElement\("section", \{\s+ref: \$bindView\s+\}, preference_contrast\);/
  );
  assert.doesNotMatch(react, /\bbindInputView\b/);
  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
    ['web-components', emitWebComponents],
  ]) {
    assert.equal(supportsLocalModule(analyzeComponent(ir, target)), true, target);
    const generated = emit(ir);
    assert.match(generated, /PreferenceObserver/, target);
    assert.match(generated, /preferenceSource/, target);
    assert.doesNotMatch(generated, /\bbindInputView\b/, target);
  }
});

test('preference shapes outside the bounded native slice stay on the earlier emitters', () => {
  const ir = produceProgram(preferenceSource());
  const unit = analyzeComponent(ir, 'react');
  const withIR = (nextIR) => ({ ...unit, ir: nextIR });

  const bare = structuredClone(ir);
  bare.domains = [];
  bare.capabilities = [{ kind: 'preferences', inputs: [], source: ir.source }];
  assert.equal(supportsLocalModule(withIR(bare)), false);

  const sibling = structuredClone(ir);
  sibling.capabilities.push({ kind: 'accessible', inputs: [], source: ir.source });
  assert.equal(supportsLocalModule(withIR(sibling)), false);

  const slotRoot = analyzeComponent(
    produceProgram(preferenceSource({ view: 'view.slot()' })),
    'react'
  );
  assert.equal(supportsLocalModule(slotRoot), false);

  const unsupported = {
    ...unit,
    description: {
      ...unit.description,
      realizations: {
        ...unit.description.realizations,
        preferences: { role: 'unsupported', reason: 'fixture target omits preferences' },
      },
    },
  };
  assert.equal(supportsLocalModule(unsupported), false);
});
