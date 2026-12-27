import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChip,
  type ComboboxChipExposes,
  type ComboboxChipProps,
} from '@proto.ui/prototypes-base/combobox';

export default definePrototype<ComboboxChipProps, ComboboxChipExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-combobox-chip',
  modules: asComboboxChip.modules,
  setup(def) {
    const behavior = asComboboxChip();
    def.feedback.style.use(
      tw(
        'inline-flex items-center gap-[4px] rounded-[3px] bg-[#999] px-[6px] py-[2px] text-[12px] font-bold leading-[14px] text-white'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50 pointer-events-none')),
    });
    return behavior.render;
  },
});
