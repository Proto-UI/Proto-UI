import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChip,
  type ComboboxChipExposes,
  type ComboboxChipProps as BaseComboboxChipProps,
} from '@proto.ui/prototypes-base/combobox';
import { setupShadcnStyleSelection, type ShadcnStyleProps } from '../style-scope';

export type ComboboxChipProps = BaseComboboxChipProps & ShadcnStyleProps;
export type { ComboboxChipExposes };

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
  name: 'shadcn-combobox-chip',
  modules: asComboboxChip.modules,
  setup(def) {
    const behavior = asComboboxChip();
    const disabled = behavior.getState!('disabled')!;
    setupShadcnStyleSelection(def, 'new-york-v4');
    def.feedback.style.use(
      tw(
        'inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground'
      )
    );
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
    });
    return behavior.render;
  },
});
