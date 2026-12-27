import { definePrototype } from '@proto.ui/core/authoring';
import { asTabsIndicator } from '@proto.ui/prototypes-base/tabs';

/*
 * Semantic-only projection: Duostrap nav-tabs has no indicator part —
 * the active tab is marked by the Trigger's own border treatment. This part
 * keeps the real Base protocol (value/activeValue/orientation derived through
 * asTabsIndicator) but contributes no paint: Base defers layout measurement
 * and positioning to downstream styling, so no geometry is invented here.
 */
export default definePrototype({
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
  name: 'duostrap-tabs-indicator',
  setup() {
    asTabsIndicator();
    return (r) => r.slot();
  },
});
