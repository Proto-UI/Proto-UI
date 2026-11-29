import { definePrototype } from '@proto.ui/core';
import {
  asDrawerTrigger,
  type DrawerTriggerProps,
  type DrawerTriggerExposes,
} from '@proto.ui/prototypes-base/drawer';
import { setupButtonVisual } from '../button/visual';

export default definePrototype<DrawerTriggerProps, DrawerTriggerExposes>({
  name: 'duostrap-drawer-trigger',
  setup(def) {
    const behavior = asDrawerTrigger();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[duostrap-drawer-trigger] Base state handles required.');
    setupButtonVisual(def, state);
    return behavior.render;
  },
});
