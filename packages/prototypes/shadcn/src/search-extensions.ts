import { definePrototype, tw, type AsHookCaller } from '@proto.ui/core';
import type {
  ComboboxGroupAsHookContract as SearchGroupAsHookContract,
  ComboboxGroupExposes as SearchGroupExposes,
  ComboboxGroupProps as SearchGroupProps,
  ComboboxLabelProps as SearchLabelProps,
  ComboboxSeparatorProps as SearchSeparatorProps,
} from '@proto.ui/prototypes-base/combobox';
import { setupShadcnStyleScope, type ShadcnStyleProps } from './style-scope';

export type ShadcnSearchGroupProps = SearchGroupProps & ShadcnStyleProps;
export type ShadcnSearchLabelProps = SearchLabelProps & ShadcnStyleProps;
export type ShadcnSearchSeparatorProps = SearchSeparatorProps & ShadcnStyleProps;

export function createShadcnSearchGroup(
  slug: string,
  groupHook: AsHookCaller<SearchGroupProps, SearchGroupExposes, SearchGroupAsHookContract>
) {
  return definePrototype<ShadcnSearchGroupProps, SearchGroupExposes>({
    name: `shadcn-${slug}-group`,
    rootSurface: {
      'resolution': { 'kind': 'host' },
      'layout': {
        'kind': 'explicit',
        'targets': {
          'react': 'block',
          'vue3': 'block',
          'vue2': 'block',
          'web-components': 'block',
          'gpui': 'box',
          'flutter': 'box',
        },
      },
    },
    modules: groupHook.modules,
    setup(def) {
      const behavior = groupHook();
      setupShadcnStyleScope(def);
      def.feedback.style.use(tw('overflow-hidden text-foreground'));
      return behavior.render;
    },
  });
}
