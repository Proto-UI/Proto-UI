import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteEmpty } from '@proto.ui/prototypes-base/autocomplete/empty/proto';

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
  name: 'brutalist-autocomplete-empty',
  setup(def) {
    asAutocompleteEmpty();
    def.rule({
      when: () => true,
      style: tw('px-3 py-6 text-center text-sm font-sans font-medium text-muted-foreground'),
    });
    return (r) => r.slot();
  },
});
