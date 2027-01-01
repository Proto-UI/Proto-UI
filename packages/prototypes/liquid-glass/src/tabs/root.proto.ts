import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsRoot } from '@proto.ui/prototypes-base/tabs';
import { LIQUID_GLASS_TABS_LIST_VARIANT } from './variant-context';

export default definePrototype({
  name: 'liquid-glass-tabs-root',
  setup(def) {
    const { orientation } = asTabsRoot();
    // A nested Tabs domain must not consume an outer List's visual variant.
    def.context.provide(LIQUID_GLASS_TABS_LIST_VARIANT, () => ({
      variant: 'default' as const,
      prominence: 'regular' as const,
      material: 'auto' as const,
    }));
    def.rule({
      when: () => true,
      style: tw('flex min-w-0 gap-3 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-col'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-row items-start'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
