import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxSeparator } from '@proto.ui/prototypes-base/combobox/separator/proto';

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
  name: 'brutalist-combobox-separator',
  setup(def) {
    asComboboxSeparator();
    def.rule({
      when: () => true,
      style: tw('-mx-1 my-1 h-0.5 bg-border'),
    });
    return () => null;
  },
});
