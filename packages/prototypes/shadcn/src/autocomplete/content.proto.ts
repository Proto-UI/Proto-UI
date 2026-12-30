import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from '../combobox/base-facts';
import { asAutocompleteContent } from '@proto.ui/prototypes-base/autocomplete';
import type { AutocompleteContentProps, AutocompleteContentExposes } from './types';
import { setupSearchContentPaint } from '../combobox/visual';

export default definePrototype({
  name: 'shadcn-autocomplete-content',
  setup(def) {
    const motion = def.meta.preference('preference.reducedMotion');
    const behavior = asAutocompleteContent();
    setupSearchContentPaint(def, baseFact(def, 'open', behavior.getState!('open')!));
    def.rule({ when: () => true, style: tw('transition-none') });
    def.rule({
      when: (read) => read.get(motion) !== 'no-preference',
      style: tw('duration-0'),
    });
    return (r) => r.slot();
  },
}) as Prototype<AutocompleteContentProps, AutocompleteContentExposes>;
