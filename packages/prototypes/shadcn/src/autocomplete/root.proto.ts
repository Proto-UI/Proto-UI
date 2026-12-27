import { definePrototype, tw } from '@proto.ui/core';
import { asAutocompleteRoot } from '@proto.ui/prototypes-base/autocomplete';
import type { AutocompleteRootProps, AutocompleteRootExposes } from './types';
import { setupShadcnStyleScope } from '../style-scope';

export default definePrototype<AutocompleteRootProps, AutocompleteRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-autocomplete-root',
  modules: asAutocompleteRoot.modules,
  setup(def) {
    const behavior = asAutocompleteRoot();
    setupShadcnStyleScope(def);
    def.feedback.style.use(
      tw('relative flex min-w-0 w-full max-w-md flex-nowrap items-center gap-2')
    );
    return behavior.render;
  },
});
