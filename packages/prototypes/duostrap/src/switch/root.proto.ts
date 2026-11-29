import { definePrototype } from '@proto.ui/core';
import {
  asSwitchRoot,
  type SwitchRootProps,
  type SwitchRootExposes,
} from '@proto.ui/prototypes-base/switch';
import { setupSwitchRootVisual } from './root-visual';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Extension: core Duostrap does not supply a Switch component.
export default definePrototype<SwitchRootProps, SwitchRootExposes>({
  name: 'duostrap-switch-root',
  modules: asSwitchRoot.modules,
  setup(def) {
    const inherited = asSwitchRoot();
    const state = inherited.stateHandles;
    if (!state) throw new Error('[duostrap-switch-root] Base state handles required.');
    setupSwitchRootVisual(def, state);
    return inherited.render;
  },
});
