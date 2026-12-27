import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteLabel } from '@proto.ui/prototypes-base/autocomplete/label/proto';

export default definePrototype({
  name: 'liquid-glass-autocomplete-label',
  setup(def) {
    asAutocompleteLabel();
    def.rule({
      when: () => true,
      style: tw('px-3 py-1 text-xs font-medium text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
