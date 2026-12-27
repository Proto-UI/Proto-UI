import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectSeparator } from '@proto.ui/prototypes-base/select/separator/proto';
import { MENU_SEPARATOR, MENU_SEPARATOR_FINE } from '../overlay-surface';

// Decorative hidden part; the caller must commit an empty view per Base policy.
const selectSeparator = definePrototype({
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
  name: 'liquid-glass-select-separator',
  setup(def) {
    asSelectSeparator();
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

export default selectSeparator;
