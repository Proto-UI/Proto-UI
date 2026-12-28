import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteGroup } from '@proto.ui/prototypes-base/autocomplete/group/proto';

export default definePrototype({
  name: 'liquid-glass-autocomplete-group',
  setup(def) {
    asAutocompleteGroup();
    def.rule({ when: () => true, style: tw('overflow-hidden text-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
