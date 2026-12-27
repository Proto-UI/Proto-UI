import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownShortcut } from '@proto.ui/prototypes-base/dropdown/shortcut/proto';

const dropdownShortcut = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline',
        vue3: 'inline',
        vue2: 'inline',
        'web-components': 'inline',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-dropdown-shortcut',
  setup(def) {
    asDropdownShortcut();
    def.rule({
      when: () => true,
      style: tw('ml-auto text-xs font-medium tracking-widest'),
    });
    return (r) => r.slot();
  },
});

export default dropdownShortcut;
