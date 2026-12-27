import { definePrototype } from '@proto.ui/core';
import { asComboboxItem } from '@proto.ui/prototypes-base/combobox';
import type { ComboboxItemProps, ComboboxItemExposes } from './types';
import { setupSearchItemPaint } from './visual';
export default definePrototype<ComboboxItemProps, ComboboxItemExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-combobox-item',
  modules: asComboboxItem.modules,
  setup(def) {
    const behavior = asComboboxItem();
    setupSearchItemPaint(def, {
      disabled: behavior.getState!('disabled')!,
      active: behavior.getState!('active')!,
      selected: behavior.getState!('selected')!,
    });
    return behavior.render;
  },
});
