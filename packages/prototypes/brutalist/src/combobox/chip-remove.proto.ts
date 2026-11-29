import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChipRemove,
  type ComboboxChipRemoveExposes,
  type ComboboxChipRemoveProps,
} from '@proto.ui/prototypes-base/combobox';
import { BRUTALIST_FOCUS_TOKENS } from '../style';

export default definePrototype<ComboboxChipRemoveProps, ComboboxChipRemoveExposes>({
  name: 'brutalist-combobox-chip-remove',
  modules: asComboboxChipRemove.modules,
  setup(def) {
    const behavior = asComboboxChipRemove();
    const disabled = behavior.getState!('disabled')!;
    def.feedback.style.use(
      tw(
        'inline-flex size-4 items-center justify-center rounded-base border border-black bg-secondary-background text-foreground outline-none cursor-pointer'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
    });
    return behavior.render;
  },
});
