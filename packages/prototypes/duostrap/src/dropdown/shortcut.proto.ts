import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownShortcut } from '@proto.ui/prototypes-base/dropdown/shortcut/proto';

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
  name: 'duostrap-dropdown-shortcut',
  setup(def) {
    const { active } = asDropdownShortcut();
    // Shortcut is a passive Proto extension; it inherits its item's ink.
    def.rule({
      when: () => true,
      style: tw('ml-auto text-[11px] leading-[20px]'),
    });
    def.rule({
      when: (read) => read.get(active),
      style: tw('text-primary-foreground'),
    });
    return (r) => r.slot();
  },
});

export default dropdownShortcut;
