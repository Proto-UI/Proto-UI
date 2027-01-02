import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldTextarea } from '@proto.ui/prototypes-base/field/textarea/proto';
import { paintFieldEditor } from '../input/visual';

export default definePrototype({
  name: 'duostrap-field-textarea',
  setup(def) {
    const { disabled, readOnly, focused, focusVisible, invalid } = asFieldTextarea();
    paintFieldEditor(def, disabled, readOnly, focused, focusVisible, invalid);
    // Duostrap's compact multiline control retains its deliberate 64px minimum and vertical resize.
    def.rule({ when: () => true, style: tw('h-auto min-h-16 resize-y') });
    return (r) => r.nativeControl();
  },
});
