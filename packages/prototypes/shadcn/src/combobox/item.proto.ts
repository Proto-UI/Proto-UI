import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from './base-facts';
import { asComboboxItem } from '@proto.ui/prototypes-base/combobox';
import type { ComboboxItemProps, ComboboxItemExposes } from './types';
import { setupSearchItemPaint } from './visual';
export default definePrototype({
  name: 'shadcn-combobox-item',
  setup(def) {
    const behavior = asComboboxItem();
    setupSearchItemPaint(def, {
      disabled: baseFact(def, 'disabled', behavior.getState!('disabled')!),
      active: baseFact(def, 'active', behavior.getState!('active')!),
      selected: baseFact(def, 'selected', behavior.getState!('selected')!),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxItemProps, ComboboxItemExposes>;
