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

export function createBrutalistSearchGroup(
  slug: string,
  groupHook: AsHookCaller<SearchGroupProps, SearchGroupExposes, SearchGroupAsHookContract>
) {
  return definePrototype<SearchGroupProps, SearchGroupExposes>({
    name: `brutalist-${slug}-group`,
    modules: groupHook.modules,
    setup(def) {
      const behavior = groupHook();
      def.feedback.style.use(tw('overflow-hidden text-foreground'));
      return behavior.render;
    },
  });
}

export function createBrutalistSearchGrouping(config: {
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

  const group = createBrutalistSearchGroup(slug, hooks.group);

  const label = definePrototype<SearchLabelProps, SearchLabelExposes>({
    name: `brutalist-${slug}-label`,
    modules: hooks.label.modules,
    setup(def) {
      const behavior = hooks.label();
      def.feedback.style.use(tw('px-2 py-1.5 text-xs font-heading font-bold uppercase'));
      return behavior.render;
    },
  });

  const separator = definePrototype<SearchSeparatorProps, SearchSeparatorExposes>({
    name: `brutalist-${slug}-separator`,
    modules: hooks.separator.modules,
    setup(def) {
      const behavior = hooks.separator();
      def.feedback.style.use(tw('-mx-1 my-1 h-0.5 bg-border'));
      return behavior.render;
    },
  });

  return { group, label, separator };
}
