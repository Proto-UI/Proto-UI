import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteLabel } from '@proto.ui/prototypes-base/autocomplete/label/proto';

export default definePrototype({
  rootSurface: {
    'resolution': { 'kind': 'host' },
    'layout': {
      'kind': 'explicit',
      'targets': {
        'react': 'block',
        'vue3': 'block',
        'vue2': 'block',
        'web-components': 'block',
        'gpui': 'box',
        'flutter': 'box',
      },
    },
  },
  name: 'brutalist-autocomplete-label',
  setup(def) {
    asAutocompleteLabel();
    def.rule({
      when: () => true,
      style: tw('px-2 py-1.5 text-xs font-heading font-bold uppercase'),
    });
    return (r) => r.slot();
  },
});
