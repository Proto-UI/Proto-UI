import { definePrototype, tw } from '@proto.ui/core';
import {
  asAutocompleteTextarea,
  type AutocompleteTextareaExposes,
  type AutocompleteTextareaProps,
} from '@proto.ui/prototypes-base/autocomplete';
import { COMMAND_FOCUS } from '../interactive-surface';

export type { AutocompleteTextareaProps, AutocompleteTextareaExposes };

export default definePrototype<AutocompleteTextareaProps, AutocompleteTextareaExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-autocomplete-textarea',
  modules: asAutocompleteTextarea.modules,
  setup(def) {
    const behavior = asAutocompleteTextarea();
    const disabled = behavior.getState!('disabled')!;
    // Editing surface stays in the content layer; sibling Trigger and Content own glass.
    def.feedback.style.use(
      tw(
        'rounded-xl border border-border min-h-16 min-w-0 flex-1 bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground resize-y'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw('bg-muted text-muted-foreground border-border/50 cursor-not-allowed shadow-none')
        ),
    });
    return behavior.render;
  },
});
