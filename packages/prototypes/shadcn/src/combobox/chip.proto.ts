import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from './base-facts';
import {
  asComboboxChip,
  type ComboboxChipExposes,
  type ComboboxChipProps as BaseComboboxChipProps,
} from '@proto.ui/prototypes-base/combobox';
import type { ShadcnStyleProps } from '../style-scope';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export type ComboboxChipProps = BaseComboboxChipProps & ShadcnStyleProps;
export type { ComboboxChipExposes };

export default definePrototype({
  name: 'shadcn-combobox-chip',
  setup(def) {
    const behavior = asComboboxChip();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxChipProps, ComboboxChipExposes>;
