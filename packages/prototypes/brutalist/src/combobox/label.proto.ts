import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxLabel } from '@proto.ui/prototypes-base/combobox/label/proto';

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
  name: 'brutalist-combobox-label',
  setup(def) {
    asComboboxLabel();
    def.rule({
      when: () => true,
      style: tw('px-2 py-1.5 text-xs font-heading font-bold uppercase'),
    });
    return (r) => r.slot();
  },
});
