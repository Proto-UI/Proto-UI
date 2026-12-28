import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxGroup } from '@proto.ui/prototypes-base/combobox/group/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-combobox-group',
  setup(def) {
    asComboboxGroup();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('overflow-hidden text-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
