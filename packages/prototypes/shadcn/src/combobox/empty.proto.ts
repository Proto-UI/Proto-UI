import { definePrototype } from '@proto.ui/core/authoring';
import { asComboboxEmpty } from '@proto.ui/prototypes-base/combobox/empty/proto';
import { setupSearchEmptyPaint } from './visual04';
export default definePrototype({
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
  name: 'shadcn-combobox-empty',
  setup(def) {
    const { visible } = asComboboxEmpty();
    setupSearchEmptyPaint(def, visible);
    return (r) => r.slot();
  },
});
