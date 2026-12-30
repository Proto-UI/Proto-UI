import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asAutocompleteRoot,
  type AutocompleteRootProps,
  type AutocompleteRootExposes,
} from '@proto.ui/prototypes-base/autocomplete';

export default definePrototype({
  name: 'duostrap-autocomplete-root',
  setup(def) {
    asAutocompleteRoot();
    def.rule({
      when: () => true,
      style: tw('relative inline-flex min-w-0 max-w-full flex-nowrap items-center gap-[6px]'),
    });
    return (r) => r.slot();
  },
}) as Prototype<AutocompleteRootProps, AutocompleteRootExposes>;
