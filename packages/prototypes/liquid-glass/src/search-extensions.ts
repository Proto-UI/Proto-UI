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

export function createLiquidGlassSearchGrouping(config: {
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

  const group = definePrototype<SearchGroupProps, SearchGroupExposes>({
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
    name: `liquid-glass-${slug}-group`,
    modules: hooks.group.modules,
    setup(def) {
      const behavior = hooks.group();
      def.feedback.style.use(tw('overflow-hidden text-foreground'));
      return behavior.render;
    },
  });

  const label = definePrototype<SearchLabelProps, SearchLabelExposes>({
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
    name: `liquid-glass-${slug}-label`,
    modules: hooks.label.modules,
    setup(def) {
      const behavior = hooks.label();
      def.feedback.style.use(tw('px-3 py-1 text-xs font-medium text-muted-foreground'));
      return behavior.render;
    },
  });

  const separator = definePrototype<SearchSeparatorProps, SearchSeparatorExposes>({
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
    name: `liquid-glass-${slug}-separator`,
    modules: hooks.separator.modules,
    setup(def) {
      const behavior = hooks.separator();
      def.feedback.style.use(tw('mx-2 my-1 h-px bg-border'));
      return behavior.render;
    },
  });

  return { group, label, separator };
}
