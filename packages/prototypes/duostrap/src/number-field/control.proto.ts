import type {
  NumberFieldControlExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core';
import { asNumberFieldControl } from '@proto.ui/prototypes-base/number-field';
import { setupInputVisual, duostrapLightControlInvalidPaint } from '../input/visual';
export default definePrototype<NumberFieldPartProps, NumberFieldControlExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-number-field-control',
  modules: asNumberFieldControl.modules,
  setup(def) {
    const inherited = asNumberFieldControl();
    const binding = inherited.getAsHookHandle!('as-field-control');
    if (!binding) throw new Error('[duostrap-number-field-control] Field binding required.');
    setupInputVisual(def, inherited.stateHandles!, binding.state.invalid);
    def.feedback.style.use(tw('mb-0 w-auto min-w-0 flex-1 tabular-nums'));
    // Keep this Rule beside its existing public Field binding so the family
    // source collector can retain the emitted invalid selector.
    def.rule({
      when: (w) => w.state(binding.state.invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw(duostrapLightControlInvalidPaint)),
    });
    return inherited.render;
  },
});
