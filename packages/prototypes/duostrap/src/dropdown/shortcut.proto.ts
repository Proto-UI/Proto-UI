import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownShortcut } from '@proto.ui/prototypes-base/dropdown/shortcut/proto';

const dropdownShortcut = definePrototype({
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownShortcut;
