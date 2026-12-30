import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asComboboxItem,
  type ComboboxItemProps,
  type ComboboxItemExposes,
} from '@proto.ui/prototypes-base/combobox';
import { useBaseVisual } from '../select/authoring-facts';

export default definePrototype({
  name: 'brutalist-combobox-item',
  setup(def) {
    const behavior = asComboboxItem();
    const disabled = behavior.getState!('disabled')!;
    const active = behavior.getState!('active')!;
    const selected = behavior.getState!('selected')!;
    def.rule({
      when: () => true,
      style: tw(
        'font-sans font-medium flex min-w-0 cursor-default select-none items-center rounded-base border-2 border-transparent px-3 py-2 text-sm break-words'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed pointer-events-none')),
      });
      base.rule({
        when: (w) => w.all(w.state(active).eq(true), w.state(disabled).eq(false)),
        intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground border-black')),
      });
      base.rule({
        when: (w) => w.state(selected).eq(true),
        intent: (i) => i.feedback.style.use(tw('font-bold')),
      });
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxItemProps, ComboboxItemExposes>;
