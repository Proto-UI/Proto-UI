import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChips,
  type ComboboxChipsExposes,
  type ComboboxChipsProps,
} from '@proto.ui/prototypes-base/combobox';

export default definePrototype<ComboboxChipsProps, ComboboxChipsExposes>({
  name: 'liquid-glass-combobox-chips',
  modules: asComboboxChips.modules,
  setup(def) {
    const behavior = asComboboxChips();
    def.feedback.style.use(
      tw(
        'flex min-h-9 flex-wrap items-center gap-1.5 rounded-xl border border-border bg-background/80 px-2.5 py-1.5 text-sm text-foreground'
      )
    );
    return behavior.render;
  },
});
