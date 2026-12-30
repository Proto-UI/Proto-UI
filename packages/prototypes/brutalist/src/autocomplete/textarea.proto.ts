import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteTextarea,
  type AutocompleteTextareaExposes,
  type AutocompleteTextareaProps,
} from '@proto.ui/prototypes-base/autocomplete';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
import { baseFact } from '../select/authoring-facts';

const editor = definePrototype({
  name: 'brutalist-autocomplete-textarea',
  setup(def) {
    const behavior = asAutocompleteTextarea();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const focusVisible = baseFact(def, 'focusVisible', behavior.getState!('focusVisible')!);
    def.rule({
      when: () => true,
      style: tw(
        'min-h-16 min-w-0 flex-1 rounded-base border-2 border-black bg-secondary-background px-3 py-2 text-sm font-sans font-medium text-foreground outline-none placeholder:text-muted-foreground resize-y'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    return () => null;
  },
}) as Prototype<AutocompleteTextareaProps, AutocompleteTextareaExposes>;
editor.modules = asAutocompleteTextarea.modules;
export default editor;
