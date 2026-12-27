import { definePrototype, tw } from '@proto.ui/core';
import {
  asAutocompleteRoot,
  type AutocompleteRootProps,
  type AutocompleteRootExposes,
} from '@proto.ui/prototypes-base/autocomplete';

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
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-autocomplete-root',
  modules: asAutocompleteRoot.modules,
  setup(def) {
    const behavior = asAutocompleteRoot();
    def.feedback.style.use(
      tw('relative flex min-w-0 w-full max-w-md flex-nowrap items-center gap-2')
    );
    return behavior.render;
  },
});
