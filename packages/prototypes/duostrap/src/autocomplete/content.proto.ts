import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asAutocompleteContent,
  type AutocompleteContentProps,
  type AutocompleteContentExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { useSearchContentOffset } from '../combobox/content-policy';

export default definePrototype({
  name: 'duostrap-autocomplete-content',
  setup(def) {
    asAutocompleteContent();
    // The overlay owns geometry; 2px is the pinned .typeahead separation.
    useSearchContentOffset();
    def.rule({
      when: () => true,
      style: tw(
        'z-[1051] min-w-[160px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)]'
      ),
    });
    return (r) => r.slot();
  },
}) as Prototype<AutocompleteContentProps, AutocompleteContentExposes>;
