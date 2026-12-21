import { definePrototype } from '@proto.ui/core/authoring';
import {
  asAsyncRegionRoot,
  type AsyncRegionRootProps,
  type AsyncRegionRootExposes,
} from '@proto.ui/prototypes-base/async-region';

// Semantic-only extension: Duostrap has no Async Region widget.
// Busy must not replace, hide or restyle the caller's retained content.
export const asyncRegionRoot = definePrototype({
  name: 'duostrap-async-region-root',
  setup() {
    asAsyncRegionRoot();
    return (renderer) => renderer.slot();
  },
});

export default asyncRegionRoot;
