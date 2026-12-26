import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteEmpty } from '@proto.ui/prototypes-base/autocomplete/empty/proto';

export default definePrototype({
  name: 'liquid-glass-autocomplete-empty',
  setup(def) {
    asAutocompleteEmpty();
    def.rule({
      when: () => true,
      style: tw('px-3 py-6 text-center text-sm text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
