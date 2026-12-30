import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteTextarea,
  type AutocompleteTextareaExposes,
  type AutocompleteTextareaProps,
} from '@proto.ui/prototypes-base/autocomplete';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
import { useBaseVisual } from '../select/authoring-facts';

const editor = definePrototype({
  name: 'brutalist-autocomplete-textarea',
  setup(def) {
    const behavior = asAutocompleteTextarea();
    const focusVisible = behavior.getState!('focusVisible')!;
    const disabled = behavior.getState!('disabled')!;
    def.rule({
      when: () => true,
      style: tw(
        'min-h-16 min-w-0 flex-1 rounded-base border-2 border-black bg-secondary-background px-3 py-2 text-sm font-sans font-medium text-foreground outline-none placeholder:text-muted-foreground resize-y'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(focusVisible).eq(true),
        intent: (i) => i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS)),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed')),
      });
    });
    return () => null;
  },
}) as Prototype<AutocompleteTextareaProps, AutocompleteTextareaExposes>;
editor.modules = asAutocompleteTextarea.modules;
export default editor;
