import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownShortcut } from '@proto.ui/prototypes-base/dropdown/shortcut/proto';
import { TYPE_SUBHEAD } from '../type-scale';

const dropdownShortcut = definePrototype({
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
  name: 'liquid-glass-dropdown-shortcut',
  setup(def) {
    const { active } = asDropdownShortcut();
    def.rule({
      when: () => true,
      style: tw('ml-auto font-sans text-muted-foreground', TYPE_SUBHEAD),
    });
    def.rule({
      when: (read) => read.get(active),
      // Active can also mean a focusable disabled Item. Inherit that Item's
      // current foreground instead of assuming an enabled accent background.
      style: tw('text-inherit'),
    });
    return (r) => r.slot();
  },
});

export default dropdownShortcut;
