import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxEmpty } from '@proto.ui/prototypes-base/combobox/empty/proto';
export default definePrototype({
  name: 'duostrap-combobox-empty',
  setup(def) {
    asComboboxEmpty();
    def.rule({
      when: () => true,
      style: tw('px-[20px] py-[3px] text-[14px] leading-[20px] text-[#999]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
