import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChips,
  type ComboboxChipsExposes,
  type ComboboxChipsProps,
} from '@proto.ui/prototypes-base/combobox';

export default definePrototype<ComboboxChipsProps, ComboboxChipsExposes>({
  name: 'brutalist-combobox-chips',
  modules: asComboboxChips.modules,
  setup(def) {
    const behavior = asComboboxChips();
    def.feedback.style.use(
      tw(
        'flex min-h-10 flex-wrap items-center gap-1.5 rounded-base border-2 border-black bg-secondary-background px-2.5 py-1.5 font-sans font-medium text-foreground'
      )
    );
    return behavior.render;
  },
});
