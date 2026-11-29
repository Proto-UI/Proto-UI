import { definePrototype } from '@proto.ui/core';
import {
  asAsyncRegionRoot,
  type AsyncRegionRootProps,
  type AsyncRegionRootExposes,
} from '@proto.ui/prototypes-base/async-region';

// Semantic-only extension: Duostrap has no Async Region widget.
// Busy must not replace, hide or restyle the caller's retained content.
export const asyncRegionRoot = definePrototype<AsyncRegionRootProps, AsyncRegionRootExposes>({
  name: 'duostrap-async-region-root',
  modules: asAsyncRegionRoot.modules,
  setup() {
    return asAsyncRegionRoot().render;
  },
});

export default asyncRegionRoot;
