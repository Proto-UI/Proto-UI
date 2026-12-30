import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asComboboxChip,
  type ComboboxChipExposes,
  type ComboboxChipProps,
} from '@proto.ui/prototypes-base/combobox';
import { useBaseVisual } from '../select/authoring-facts';

export default definePrototype({
  name: 'liquid-glass-combobox-chip',
  setup(def) {
    const behavior = asComboboxChip();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
        intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
      });
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxChipProps, ComboboxChipExposes>;
