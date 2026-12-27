import { definePrototype, tw, type AsHookCaller } from '@proto.ui/core';
import type {
  ComboboxGroupAsHookContract as SearchGroupAsHookContract,
  ComboboxGroupExposes as SearchGroupExposes,
  ComboboxGroupProps as SearchGroupProps,
} from '@proto.ui/prototypes-base/combobox';

export function createLiquidGlassSearchGroup(
  slug: string,
  groupHook: AsHookCaller<SearchGroupProps, SearchGroupExposes, SearchGroupAsHookContract>
) {
  return definePrototype<SearchGroupProps, SearchGroupExposes>({
    name: `liquid-glass-${slug}-group`,
    modules: groupHook.modules,
    setup(def) {
      const behavior = groupHook();
      def.feedback.style.use(tw('overflow-hidden text-foreground'));
      return behavior.render;
    },
  });
}
