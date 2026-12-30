import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asAutocompleteRoot } from '@proto.ui/prototypes-base/autocomplete';
import type { AutocompleteRootProps, AutocompleteRootExposes } from './types';
import { setupBaseStyleScope } from '../combobox/base-facts';

export default definePrototype({
  name: 'shadcn-autocomplete-root',
  setup(def) {
    asAutocompleteRoot();
    setupBaseStyleScope(def);
    def.rule({
      when: () => true,
      style: tw('relative flex min-w-0 w-full max-w-md flex-nowrap items-center gap-2'),
    });
    return (r) => r.slot();
  },
}) as Prototype<AutocompleteRootProps, AutocompleteRootExposes>;
