import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsRoot } from '@proto.ui/prototypes-base/tabs';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { TABS_LIST_VARIANT } from './visual-authoring';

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
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-tabs-root',
  setup(def) {
    // P-SHADCN-TABS-BASE-INHERITANCE: no replacement of Base selection facts.
    const { orientation } = asTabsRoot();
    // A nested Tabs domain must not consume an outer List's visual variant.
    def.context.provide(TABS_LIST_VARIANT, () => ({ variant: 'default' as const }));
    setupShadcnStyleScope04(def);
    def.rule({
      when: () => true,
      style: tw('flex gap-2'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-col'),
    });
    return (r) => r.slot();
  },
});

export default tabsRoot;
