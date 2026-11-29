import { definePrototype } from '@proto.ui/core';
import {
  asInputRoot,
  type InputRootProps,
  type InputRootExposes,
} from '@proto.ui/prototypes-base/input';
import { setupInputVisual } from './visual';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
export default definePrototype<InputRootProps, InputRootExposes>({
  name: 'duostrap-input-root',
  modules: asInputRoot.modules,
  setup(def) {
    const inherited = asInputRoot();
    if (!inherited.stateHandles)
      throw new Error('[duostrap-input-root] Base state handles required.');
    setupInputVisual(def, inherited.stateHandles);
    return inherited.render;
  },
});
