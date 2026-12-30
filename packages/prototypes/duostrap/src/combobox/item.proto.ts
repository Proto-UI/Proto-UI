import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asComboboxItem,
  type ComboboxItemProps,
  type ComboboxItemExposes,
} from '@proto.ui/prototypes-base/combobox';
import { useVisualRules } from '../select/visual-authoring';

export default definePrototype({
  name: 'duostrap-combobox-item',
  setup(def) {
    const behavior = asComboboxItem();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 cursor-pointer select-none px-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap'
      ),
    });
    useVisualRules([
      {
        when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
        style: tw('text-[#999] cursor-default'),
      },
      {
        when: (w) =>
          w.all(
            w.state(behavior.getState!('selected')!).eq(true),
            w.state(behavior.getState!('active')!).eq(false),
            w.state(behavior.getState!('disabled')!).eq(false)
          ),
        style: tw('font-bold text-primary'),
      },
      {
        when: (w) =>
          w.all(
            w.state(behavior.getState!('selected')!).eq(true),
            w.state(behavior.getState!('active')!).eq(true),
            w.state(behavior.getState!('disabled')!).eq(false)
          ),
        style: tw('font-bold'),
      },
      {
        when: (w) =>
          w.all(
            w.state(behavior.getState!('active')!).eq(true),
            w.state(behavior.getState!('disabled')!).eq(false)
          ),
        style: tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground'),
      },
    ]);
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxItemProps, ComboboxItemExposes>;
