import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteInput,
  type AutocompleteInputProps,
  type AutocompleteInputExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { COMMAND_FOCUS } from '../interactive-surface';
import { useBaseVisual } from '../select/authoring-facts';

export type { AutocompleteInputProps };

const editor = definePrototype({
  name: 'liquid-glass-autocomplete-input',
  setup(def) {
    const behavior = asAutocompleteInput();
    const disabled = behavior.getState!('disabled')!;
    // Editing surface stays in the content layer; sibling Trigger and Content own glass.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-xl border border-border min-w-0 flex-1 bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
        intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) =>
          i.feedback.style.use(
            tw('bg-muted text-muted-foreground border-border/50 cursor-not-allowed shadow-none')
          ),
      });
    });
    return () => null;
  },
}) as Prototype<AutocompleteInputProps, AutocompleteInputExposes>;
editor.modules = asAutocompleteInput.modules;
export default editor;
