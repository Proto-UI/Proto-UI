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
  name: 'brutalist-combobox-chip',
  modules: asComboboxChip.modules,
  setup(def) {
    const behavior = asComboboxChip();
    def.feedback.style.use(
      tw(
        'inline-flex items-center gap-1 rounded-base border-2 border-black bg-main px-2 py-0.5 text-xs font-bold text-main-foreground shadow-[2px_2px_0_0_#000]'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
    });
    return behavior.render;
  },
});
