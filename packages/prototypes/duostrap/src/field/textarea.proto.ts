import { projectBase, useBaseVisual, type BaseStyleHandle } from './base-projection';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asFieldTextarea,
  type FieldTextareaProps,
  type FieldTextareaExposes,
} from '@proto.ui/prototypes-base/field';
import { setupInputVisual, duostrapLightControlInvalidPaint } from '../input/visual';

// Semantic Field composition: same Base editor and same family paint setup.
// The optional Field binding owns invalid/pending and label/description
// relationships; this prototype adds no second editor or validation owner.
const prototype = definePrototype({
  name: 'duostrap-field-textarea',
  setup() {
    const textarea = asFieldTextarea();
    const state = textarea.stateHandles;
    const binding = textarea.getAsHookHandle?.('as-optional-field-control');
    if (state === undefined || binding === undefined) {
      throw new Error('[duostrap-field-textarea] Missing Base/Field facts.');
    }
    useBaseVisual((base) => {
      setupInputVisual(base, state, binding.state.invalid, 'multiline');
      // Deliberate draft differences (criterion P-DUOSTRAP-TEXTAREA-VISUAL):
      // 64px minimum height and vertical resize; upstream reset.less/forms.less
      // set neither (upstream height is auto with no resize property).
      base.feedback.style.use(tw('min-h-16 resize-y') as unknown as BaseStyleHandle);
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

export default projectBase<FieldTextareaProps, FieldTextareaExposes>(
  prototype,
  asFieldTextarea.modules
);
