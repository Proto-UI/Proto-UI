import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChipRemove,
  type ComboboxChipRemoveExposes,
  type ComboboxChipRemoveProps as BaseComboboxChipRemoveProps,
} from '@proto.ui/prototypes-base/combobox';
import { setupShadcnStyleSelection, type ShadcnStyleProps } from '../style-scope';

export type ComboboxChipRemoveProps = BaseComboboxChipRemoveProps & ShadcnStyleProps;
export type { ComboboxChipRemoveExposes };

export default definePrototype<ComboboxChipRemoveProps, ComboboxChipRemoveExposes>({
  name: 'shadcn-combobox-chip-remove',
  modules: asComboboxChipRemove.modules,
  setup(def) {
    const behavior = asComboboxChipRemove();
    const disabled = behavior.getState!('disabled')!;
    const focused = behavior.getState!('focused')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    setupShadcnStyleSelection(def, 'new-york-v4');
    def.feedback.style.use(
      tw(
        'inline-flex size-4 items-center justify-center rounded-sm text-muted-foreground outline-none cursor-pointer transition-colors'
      )
    );
    def.rule({
      when: (w) => w.all(w.state(focused).eq(true), w.state(disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('bg-accent text-foreground')),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw('ring-2 ring-ring')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
    });
    return behavior.render;
  },
});
