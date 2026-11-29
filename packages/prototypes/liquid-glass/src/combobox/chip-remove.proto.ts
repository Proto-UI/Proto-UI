import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChipRemove,
  type ComboboxChipRemoveExposes,
  type ComboboxChipRemoveProps,
} from '@proto.ui/prototypes-base/combobox';
import { COMMAND_FOCUS_INSET } from '../interactive-surface';

export default definePrototype<ComboboxChipRemoveProps, ComboboxChipRemoveExposes>({
  name: 'liquid-glass-combobox-chip-remove',
  modules: asComboboxChipRemove.modules,
  setup(def) {
    const behavior = asComboboxChipRemove();
    def.feedback.style.use(
      tw(
        'inline-flex size-4 items-center justify-center rounded-full text-muted-foreground outline-none cursor-pointer'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
    def.rule({
      when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
    });
    return behavior.render;
  },
});
