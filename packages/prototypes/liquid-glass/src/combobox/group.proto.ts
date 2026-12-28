import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxGroup } from '@proto.ui/prototypes-base/combobox/group/proto';

export default definePrototype({
  name: 'liquid-glass-combobox-group',
  setup(def) {
    asComboboxGroup();
    def.rule({ when: () => true, style: tw('overflow-hidden text-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
