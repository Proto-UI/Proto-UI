import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownSeparator } from '@proto.ui/prototypes-base/dropdown/separator/proto';
import { MENU_SEPARATOR, MENU_SEPARATOR_FINE } from '../overlay-surface';

const dropdownSeparator = definePrototype({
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
  name: 'liquid-glass-dropdown-separator',
  setup(def) {
    asDropdownSeparator();
    def.rule({
      when: () => true,
      style: tw(MENU_SEPARATOR),
    });
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(MENU_SEPARATOR_FINE),
    });
    return () => null;
  },
});

export default dropdownSeparator;
