import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteGroup } from '@proto.ui/prototypes-base/autocomplete/group/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-autocomplete-group',
  setup(def) {
    asAutocompleteGroup();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('overflow-hidden text-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
