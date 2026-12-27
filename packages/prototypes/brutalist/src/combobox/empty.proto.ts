import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxEmpty } from '@proto.ui/prototypes-base/combobox/empty/proto';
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
  name: 'brutalist-combobox-empty',
  setup(def) {
    asComboboxEmpty();
    def.rule({
      when: () => true,
      style: tw('font-sans font-medium px-3 py-6 text-center text-sm text-muted-foreground'),
    });
    return (r) => r.slot();
  },
});
