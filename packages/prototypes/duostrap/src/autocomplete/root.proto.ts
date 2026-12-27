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
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-autocomplete-root',
  modules: asAutocompleteRoot.modules,
  setup(def) {
    const behavior = asAutocompleteRoot();
    def.feedback.style.use(
      tw('relative inline-flex min-w-0 max-w-full flex-nowrap items-center gap-[6px]')
    );
    return behavior.render;
  },
});
