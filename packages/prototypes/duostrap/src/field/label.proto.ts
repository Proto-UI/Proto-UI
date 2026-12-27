import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldLabel } from '@proto.ui/prototypes-base/field/label/proto';
const fieldLabel = definePrototype({
  name: 'duostrap-field-label',
  setup(def) {
    const { disabled } = asFieldLabel();
    def.rule({
      when: () => true,
      style: tw(
        'block mb-[5px] text-[14px] font-normal leading-[20px] text-inherit select-none break-words'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 cursor-not-allowed'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldLabel;
