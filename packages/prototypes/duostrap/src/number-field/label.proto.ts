import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldLabel } from '@proto.ui/prototypes-base/number-field/label/proto';

export default definePrototype({
  name: 'duostrap-number-field-label',
  setup(def) {
    asNumberFieldLabel();
    def.rule({
      when: () => true,
      style: tw('block w-full mb-[5px] font-sans text-[14px] font-normal leading-[20px]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
