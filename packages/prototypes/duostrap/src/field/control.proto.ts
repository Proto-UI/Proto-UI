import { projectBase, useBaseVisual, type BaseStyleHandle } from './base-projection';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asFieldTextControl,
  type FieldControlProps,
  type FieldControlExposes,
} from '@proto.ui/prototypes-base/field';
import { setupInputVisual, duostrapLightControlInvalidPaint } from '../input/visual';

const prototype = definePrototype({
  name: 'duostrap-field-control',
  setup() {
    const inherited = asFieldTextControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    if (binding === undefined)
      throw new Error('[field-control] Base Field binding handle required.');
    useBaseVisual((base) => {
      setupInputVisual(base, state, binding.state.invalid);
      // Keep this Rule beside its existing public Field binding so the family
      // source collector can retain the emitted invalid selector.
      base.rule({
        when: (w) => w.state(binding.state.invalid).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw(duostrapLightControlInvalidPaint) as unknown as BaseStyleHandle),
      });
    });
    return () => null;
  },
});

export default projectBase<FieldControlProps, FieldControlExposes>(
  prototype,
  asFieldTextControl.modules
);
