import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteEmpty } from '@proto.ui/prototypes-base/autocomplete/empty/proto';
import { setupSearchEmptyPaint } from '../combobox/visual04';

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
  name: 'shadcn-autocomplete-empty',
  setup(def) {
    const { visible } = asAutocompleteEmpty();
    setupSearchEmptyPaint(def, visible);
    def.rule({ when: () => true, style: tw('py-6') });
    return (r) => r.slot();
  },
});
