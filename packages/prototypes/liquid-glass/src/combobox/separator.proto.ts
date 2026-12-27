import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxSeparator } from '@proto.ui/prototypes-base/combobox/separator/proto';

export default definePrototype({
  name: 'liquid-glass-combobox-separator',
  setup(def) {
    asComboboxSeparator();
    def.rule({
      when: () => true,
      style: tw('mx-2 my-1 h-px bg-border'),
    });
    return () => null;
  },
});
