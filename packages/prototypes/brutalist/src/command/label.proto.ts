import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandLabel } from '@proto.ui/prototypes-base/command/label/proto';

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
  name: 'brutalist-command-label',
  setup(def) {
    asCommandLabel();
    def.rule({
      when: () => true,
      style: tw('px-2 py-1.5 text-xs font-heading font-bold uppercase'),
    });
    return (r) => r.slot();
  },
});
