import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asComboboxChip,
  type ComboboxChipExposes,
  type ComboboxChipProps,
} from '@proto.ui/prototypes-base/combobox';
import { baseFact } from '../select/authoring-facts';

export default definePrototype({
  name: 'brutalist-combobox-chip',
  setup(def) {
    const behavior = asComboboxChip();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex items-center gap-1 rounded-base border-2 border-black bg-main px-2 py-0.5 text-xs font-bold text-main-foreground shadow-[2px_2px_0_0_#000]'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxChipProps, ComboboxChipExposes>;
