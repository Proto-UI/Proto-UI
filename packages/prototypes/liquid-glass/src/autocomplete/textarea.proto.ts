import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteTextarea,
  type AutocompleteTextareaExposes,
  type AutocompleteTextareaProps,
} from '@proto.ui/prototypes-base/autocomplete';
import { COMMAND_FOCUS } from '../interactive-surface';
import { baseFact } from '../select/authoring-facts';

export type { AutocompleteTextareaProps, AutocompleteTextareaExposes };

const editor = definePrototype({
  name: 'liquid-glass-autocomplete-textarea',
  setup(def) {
    const behavior = asAutocompleteTextarea();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const focusVisible = baseFact(def, 'focusVisible', behavior.getState!('focusVisible')!);
    // Editing surface stays in the content layer; sibling Trigger and Content own glass.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-xl border border-border min-h-16 min-w-0 flex-1 bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground resize-y'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('bg-muted text-muted-foreground border-border/50 cursor-not-allowed shadow-none'),
    });
    return () => null;
  },
}) as Prototype<AutocompleteTextareaProps, AutocompleteTextareaExposes>;
editor.modules = asAutocompleteTextarea.modules;
export default editor;
