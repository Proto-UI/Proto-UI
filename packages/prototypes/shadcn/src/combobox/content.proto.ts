import { definePrototype } from '@proto.ui/core';
import { asComboboxContent } from '@proto.ui/prototypes-base/combobox';
import type { ComboboxContentProps, ComboboxContentExposes } from './types';
import { setupSearchContentPaint } from './visual';
export default definePrototype<ComboboxContentProps, ComboboxContentExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-combobox-content',
  modules: asComboboxContent.modules,
  setup(def) {
    const behavior = asComboboxContent();
    setupSearchContentPaint(def, behavior.getState!('open')!);
    return behavior.render;
  },
});
