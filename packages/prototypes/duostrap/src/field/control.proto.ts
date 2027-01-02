import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldTextControl } from '@proto.ui/prototypes-base/field/control/proto';
import { paintFieldEditor } from '../input/visual';

export default definePrototype({
  name: 'duostrap-field-control',
  setup(def) {
    const { disabled, readOnly, focused, focusVisible, invalid } = asFieldTextControl();
    paintFieldEditor(def, disabled, readOnly, focused, focusVisible, invalid);
    def.rule({ when: () => true, style: tw('h-[30px]') });
    return (r) => r.nativeControl();
  },
});
