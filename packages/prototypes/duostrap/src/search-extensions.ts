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

export function createDuostrapSearchGrouping(config: {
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
    name: `duostrap-${slug}-group`,
    modules: hooks.group.modules,
    setup(def) {
      const behavior = hooks.group();
      def.feedback.style.use(tw('overflow-hidden text-foreground'));
      return behavior.render;
    },
  });

  const label = definePrototype<SearchLabelProps, SearchLabelExposes>({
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
    name: `duostrap-${slug}-label`,
    modules: hooks.label.modules,
    setup(def) {
      const behavior = hooks.label();
      def.feedback.style.use(
        tw(
          'block px-[20px] py-[3px] text-[11px] font-bold leading-[20px] text-paint-[#999_0_1px_0_rgb(255_255_255/50%)] uppercase'
        )
      );
      return behavior.render;
    },
  });

  const separator = definePrototype<SearchSeparatorProps, SearchSeparatorExposes>({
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
    name: `duostrap-${slug}-separator`,
    modules: hooks.separator.modules,
    setup(def) {
      const behavior = hooks.separator();
      def.feedback.style.use(
        tw('mx-[1px] my-[9px] h-[1px] overflow-hidden bg-[#e5e5e5] border-b border-b-[#fff]')
      );
      return behavior.render;
    },
  });

  return { group, label, separator };
}
