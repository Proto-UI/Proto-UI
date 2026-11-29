import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChips,
  type ComboboxChipsExposes,
  type ComboboxChipsProps,
} from '@proto.ui/prototypes-base/combobox';

export default definePrototype<ComboboxChipsProps, ComboboxChipsExposes>({
  name: 'duostrap-combobox-chips',
  modules: asComboboxChips.modules,
  setup(def) {
    const behavior = asComboboxChips();
    def.feedback.style.use(
      tw(
        'flex min-h-[30px] flex-wrap items-center gap-[4px] rounded-[4px] border border-border bg-background px-[6px] py-[4px] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]'
      )
    );
    return behavior.render;
  },
});
