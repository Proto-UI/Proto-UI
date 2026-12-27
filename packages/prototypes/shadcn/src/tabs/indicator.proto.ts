import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsIndicator } from '@proto.ui/prototypes-base/tabs';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const tabsIndicator = definePrototype({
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
  name: 'shadcn-tabs-indicator',
  setup(def) {
    // asTabsIndicator once: value/activeValue/orientation derive from the
    // Base context; no selection, event, focus or accessibility target.
    asTabsIndicator();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    /*
     * Neutral paint only: the upstream `after:bg-foreground` color. Base
     * defers layout measurement and positioning to downstream styling, so no
     * geometry is promised here (P-BASE-TABS-INDICATOR-NO-LAYOUT-MEASUREMENT,
     * -NO-AUTO-POSITIONING); consumers place/size the element themselves.
     */
    def.rule({
      when: () => true,
      style: tw('bg-foreground'),
    });
    return (r) => r.slot();
  },
});

export default tabsIndicator;
