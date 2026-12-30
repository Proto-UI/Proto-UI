import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asComboboxChip,
  type ComboboxChipExposes,
  type ComboboxChipProps,
} from '@proto.ui/prototypes-base/combobox';
import { useVisualRules } from '../select/visual-authoring';

export default definePrototype({
  name: 'duostrap-combobox-chip',
  setup(def) {
    const behavior = asComboboxChip();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex items-center gap-[4px] rounded-[3px] bg-[#999] px-[6px] py-[2px] text-[12px] font-bold leading-[14px] text-white'
      ),
    });
    useVisualRules([
      {
        when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
        style: tw('opacity-50 pointer-events-none'),
      },
    ]);
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxChipProps, ComboboxChipExposes>;
