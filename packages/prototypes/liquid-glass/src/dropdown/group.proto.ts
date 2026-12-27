import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownGroup } from '@proto.ui/prototypes-base/dropdown/group/proto';

const dropdownGroup = definePrototype({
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
  name: 'liquid-glass-dropdown-group',
  setup(def) {
    asDropdownGroup();
    def.rule({
      when: () => true,
      style: tw('min-w-0'),
    });
    return (r) => r.slot();
  },
});

export default dropdownGroup;
