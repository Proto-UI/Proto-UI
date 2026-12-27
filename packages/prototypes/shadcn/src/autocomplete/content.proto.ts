import { definePrototype, tw } from '@proto.ui/core';
import { asAutocompleteContent } from '@proto.ui/prototypes-base/autocomplete';
import type { AutocompleteContentProps, AutocompleteContentExposes } from './types';
import { setupSearchContentPaint } from '../combobox/visual';

export default definePrototype<AutocompleteContentProps, AutocompleteContentExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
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
  name: 'shadcn-autocomplete-content',
  modules: asAutocompleteContent.modules,
  setup(def) {
    const behavior = asAutocompleteContent();
    setupSearchContentPaint(def, behavior.getState!('open')!);
    def.feedback.style.use(tw('transition-none'));
    def.rule({
      when: (w) => w.not(w.meta('preference.reducedMotion').eq('no-preference')),
      intent: (i) => i.feedback.style.use(tw('duration-0')),
    });
    return behavior.render;
  },
});
