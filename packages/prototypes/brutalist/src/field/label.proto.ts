import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldLabel } from '@proto.ui/prototypes-base/field/label/proto';
const fieldLabel = definePrototype({
  name: 'brutalist-field-label',
  setup(def) {
    const { disabled } = asFieldLabel();
    def.rule({
      when: () => true,
      style: tw('block font-sans text-sm font-medium leading-normal select-none break-words'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldLabel;
