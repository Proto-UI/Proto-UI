import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsRoot } from '@proto.ui/prototypes-base/tabs';
import { DUOSTRAP_TABS_LIST_VARIANT } from './variant-context';

export default definePrototype({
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
  name: 'duostrap-tabs-root',
  setup(def) {
    const { orientation } = asTabsRoot();
    // A nested Tabs domain must not consume an outer List's visual variant.
    def.context.provide(DUOSTRAP_TABS_LIST_VARIANT, () => ({ variant: 'default' as const }));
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
    return (r) => r.slot();
  },
});
