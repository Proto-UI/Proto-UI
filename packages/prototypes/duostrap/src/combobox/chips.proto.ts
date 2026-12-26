import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxChips } from '@proto.ui/prototypes-base/combobox/chips/proto';

export default definePrototype({
  name: 'duostrap-combobox-chips',
  setup(def) {
    asComboboxChips();
    def.rule({
      when: () => true,
      style: tw(
        'flex min-h-[30px] flex-wrap items-center gap-[4px] rounded-[4px] border border-border bg-background px-[6px] py-[4px] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
