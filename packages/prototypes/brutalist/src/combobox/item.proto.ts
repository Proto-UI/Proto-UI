import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asComboboxItem,
  type ComboboxItemProps,
  type ComboboxItemExposes,
} from '@proto.ui/prototypes-base/combobox';
import { baseFact } from '../select/authoring-facts';

export default definePrototype({
  name: 'brutalist-combobox-item',
  setup(def) {
    const behavior = asComboboxItem();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const active = baseFact(def, 'active', behavior.getState!('active')!);
    const selected = baseFact(def, 'selected', behavior.getState!('selected')!);
    def.rule({
      when: () => true,
      style: tw(
        'font-sans font-medium flex min-w-0 cursor-default select-none items-center rounded-base border-2 border-transparent px-3 py-2 text-sm break-words'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed pointer-events-none'),
    });
    def.rule({
      when: (read) => read.get(active) && !read.get(disabled),
      style: tw('bg-accent text-accent-foreground border-black'),
    });
    def.rule({
      when: (read) => read.get(selected),
      style: tw('font-bold'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxItemProps, ComboboxItemExposes>;
