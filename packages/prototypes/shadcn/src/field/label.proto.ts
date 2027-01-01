import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldLabel } from '@proto.ui/prototypes-base/field/label/proto';
import { setupFieldLabelVisual } from './visual';
const fieldLabel = definePrototype({
  name: 'shadcn-field-label',
  setup(def) {
    const { disabled } = asFieldLabel();
    setupFieldLabelVisual(def);
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50 cursor-not-allowed') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldLabel;
