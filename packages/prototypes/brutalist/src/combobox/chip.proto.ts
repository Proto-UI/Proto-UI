import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asComboboxChip,
  type ComboboxChipExposes,
  type ComboboxChipProps,
} from '@proto.ui/prototypes-base/combobox';
import { useBaseVisual } from '../select/authoring-facts';

export default definePrototype({
  name: 'brutalist-combobox-chip',
  setup(def) {
    const behavior = asComboboxChip();
    const disabled = behavior.getState!('disabled')!;
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex items-center gap-1 rounded-base border-2 border-black bg-main px-2 py-0.5 text-xs font-bold text-main-foreground shadow-[2px_2px_0_0_#000]'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
      });
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxChipProps, ComboboxChipExposes>;
