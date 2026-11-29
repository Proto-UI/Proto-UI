import { definePrototype, tw } from '@proto.ui/core';
import { asSelectSurface } from '@proto.ui/prototypes-base/select';
import type { DuostrapSelectSurfaceProps } from './types';

// Semantic-only structural part: Duostrap `.dropdown-menu` chrome and
// bounds stay on Content. Surface carries the item-aligned structure without
// adding a second popup or scroll owner.
export default definePrototype<DuostrapSelectSurfaceProps>({
  name: 'duostrap-select-surface',
  setup(def) {
    const inherited = asSelectSurface();
    def.feedback.style.use(tw('flex min-h-0 min-w-0 flex-col'));
    return inherited.render;
  },
});
