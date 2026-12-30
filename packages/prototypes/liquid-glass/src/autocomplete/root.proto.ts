import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteRoot,
  type AutocompleteRootProps,
  type AutocompleteRootExposes,
} from '@proto.ui/prototypes-base/autocomplete';

export default definePrototype({
  name: 'liquid-glass-autocomplete-root',
  setup(def) {
    asAutocompleteRoot();
    def.rule({
      when: () => true,
      style: tw('relative flex min-w-0 w-full max-w-md flex-nowrap items-center gap-2'),
    });
    return (r) => r.slot();
  },
}) as Prototype<AutocompleteRootProps, AutocompleteRootExposes>;
