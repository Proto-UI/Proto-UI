import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsRoot } from '@proto.ui/prototypes-base/tabs';
import { BRUTALIST_TABS_LIST_VARIANT } from './variant-context';

const tabsRoot = definePrototype({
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
  // P-BRUTALIST-TABS-ENTRY
  name: 'brutalist-tabs-root',
  setup(def) {
    // P-BRUTALIST-TABS-BASE-INHERITANCE
    const { orientation } = asTabsRoot();
    // A nested Tabs domain must not consume an outer List's visual variant.
    def.context.provide(BRUTALIST_TABS_LIST_VARIANT, () => ({ variant: 'default' as const }));
    // P-BRUTALIST-TABS-VISUAL-GRAMMAR — carries inherited text-foreground and adapts axis to Base orientation.
    def.rule({
      when: () => true,
      style: tw('flex gap-3 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-col'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-row items-start'),
    });
    return (r) => r.slot();
  },
});

export default tabsRoot;
