import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownShortcut } from '@proto.ui/prototypes-base/dropdown/shortcut/proto';

const dropdownShortcut = definePrototype({
  name: 'liquid-glass-dropdown-shortcut',
  setup(def) {
    const { active } = asDropdownShortcut();
    def.rule({
      when: () => true,
      style: tw('ml-auto text-xs text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(active),
      // Active can also mean a focusable disabled Item. Inherit that Item's
      // current foreground instead of assuming an enabled accent background.
      style: tw('text-inherit'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownShortcut;
