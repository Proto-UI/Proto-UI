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
  name: 'duostrap-tabs-indicator',
  setup() {
    asTabsIndicator();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
