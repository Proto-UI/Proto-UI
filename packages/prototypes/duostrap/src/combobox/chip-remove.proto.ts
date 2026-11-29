import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChipRemove,
  type ComboboxChipRemoveExposes,
  type ComboboxChipRemoveProps,
} from '@proto.ui/prototypes-base/combobox';

export default definePrototype<ComboboxChipRemoveProps, ComboboxChipRemoveExposes>({
  name: 'duostrap-combobox-chip-remove',
  modules: asComboboxChipRemove.modules,
  setup(def) {
    const behavior = asComboboxChipRemove();
    def.feedback.style.use(
      tw(
        'inline-flex size-4 items-center justify-center rounded-[2px] text-white outline-none cursor-pointer'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('ring-2 ring-ring')),
    });
    def.rule({
      when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50 pointer-events-none')),
    });
    return behavior.render;
  },
});
