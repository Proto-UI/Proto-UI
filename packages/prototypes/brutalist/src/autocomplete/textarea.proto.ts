import { definePrototype, tw } from '@proto.ui/core';
import {
  asAutocompleteTextarea,
  type AutocompleteTextareaExposes,
  type AutocompleteTextareaProps,
} from '@proto.ui/prototypes-base/autocomplete';
import { BRUTALIST_FOCUS_TOKENS } from '../style';

export default definePrototype<AutocompleteTextareaProps, AutocompleteTextareaExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-autocomplete-textarea',
  modules: asAutocompleteTextarea.modules,
  setup(def) {
    const behavior = asAutocompleteTextarea();
    def.feedback.style.use(
      tw(
        'min-h-16 min-w-0 flex-1 rounded-base border-2 border-black bg-secondary-background px-3 py-2 text-sm font-sans font-medium text-foreground outline-none placeholder:text-muted-foreground resize-y'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS)),
    });
    def.rule({
      when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed')),
    });
    return () => null;
  },
});
