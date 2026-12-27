import { definePrototype, tw, type AsHookCaller } from '@proto.ui/core';
import type {
  ComboboxGroupAsHookContract as SearchGroupAsHookContract,
  ComboboxGroupExposes as SearchGroupExposes,
  ComboboxGroupProps as SearchGroupProps,
  ComboboxLabelAsHookContract as SearchLabelAsHookContract,
  ComboboxLabelExposes as SearchLabelExposes,
  ComboboxLabelProps as SearchLabelProps,
  ComboboxSeparatorAsHookContract as SearchSeparatorAsHookContract,
  ComboboxSeparatorExposes as SearchSeparatorExposes,
  ComboboxSeparatorProps as SearchSeparatorProps,
} from '@proto.ui/prototypes-base/combobox';
import {
  SHADCN_STYLE_IDS,
  setupShadcnStyleScope,
  setupShadcnStyleSelection,
  type ShadcnStyleProps,
} from './style-scope';

export type ShadcnSearchGroupProps = SearchGroupProps & ShadcnStyleProps;
export type ShadcnSearchLabelProps = SearchLabelProps & ShadcnStyleProps;
export type ShadcnSearchSeparatorProps = SearchSeparatorProps & ShadcnStyleProps;

export function createShadcnSearchGrouping(config: {
  slug: string;
  hooks: {
    group: AsHookCaller<SearchGroupProps, SearchGroupExposes, SearchGroupAsHookContract>;
    label: AsHookCaller<SearchLabelProps, SearchLabelExposes, SearchLabelAsHookContract>;
    separator: AsHookCaller<
      SearchSeparatorProps,
      SearchSeparatorExposes,
      SearchSeparatorAsHookContract
    >;
  };
}) {
  const { slug, hooks } = config;

  const group = definePrototype<ShadcnSearchGroupProps, SearchGroupExposes>({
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
    name: `shadcn-${slug}-group`,
    modules: hooks.group.modules,
    setup(def) {
      const behavior = hooks.group();
      setupShadcnStyleScope(def);
      def.feedback.style.use(tw('overflow-hidden text-foreground'));
      return behavior.render;
    },
  });

  const label = definePrototype<ShadcnSearchLabelProps, SearchLabelExposes>({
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
    name: `shadcn-${slug}-label`,
    modules: hooks.label.modules,
    setup(def) {
      const behavior = hooks.label();
      const style = setupShadcnStyleSelection(def, 'new-york-v4');
      def.feedback.style.use(tw('px-2 py-1.5 text-xs font-medium text-muted-foreground'));
      for (const id of SHADCN_STYLE_IDS) {
        if (id === 'maia' || id === 'luma') {
          def.rule({
            when: (w) => w.state(style).eq(id),
            intent: (i) => i.feedback.style.use(tw('px-3 py-2')),
          });
        } else if (id === 'lyra') {
          def.rule({
            when: (w) => w.state(style).eq(id),
            intent: (i) => i.feedback.style.use(tw('py-2')),
          });
        }
      }
      return behavior.render;
    },
  });

  const separator = definePrototype<ShadcnSearchSeparatorProps, SearchSeparatorExposes>({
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
    name: `shadcn-${slug}-separator`,
    modules: hooks.separator.modules,
    setup(def) {
      const behavior = hooks.separator();
      setupShadcnStyleSelection(def, 'new-york-v4');
      def.feedback.style.use(tw('-mx-1 my-1 h-px bg-border'));
      return behavior.render;
    },
  });

  return { group, label, separator };
}
