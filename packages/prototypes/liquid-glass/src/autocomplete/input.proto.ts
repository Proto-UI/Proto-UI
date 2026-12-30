import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteInput,
  type AutocompleteInputProps,
  type AutocompleteInputExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { COMMAND_FOCUS } from '../interactive-surface';
import { bindBaseFact } from '../select/authoring-facts';

export type { AutocompleteInputProps };

const editor = definePrototype({
  name: 'liquid-glass-autocomplete-input',
  setup(def) {
    const behavior = asAutocompleteInput();
    const disabled = def.state.define('disabled', {
      initialize: () => behavior.getState!('disabled')!.get(),
    });
    bindBaseFact(def, 'disabled', disabled, behavior.getState!('disabled')!);
    const focusVisible = def.state.define('focusVisible', {
      initialize: () => behavior.getState!('focusVisible')!.get(),
    });
    bindBaseFact(def, 'focusVisible', focusVisible, behavior.getState!('focusVisible')!);
    // Editing surface stays in the content layer; sibling Trigger and Content own glass.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-xl border border-border min-w-0 flex-1 bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground'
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
}) as Prototype<AutocompleteInputProps, AutocompleteInputExposes>;
editor.modules = asAutocompleteInput.modules;
export default editor;
