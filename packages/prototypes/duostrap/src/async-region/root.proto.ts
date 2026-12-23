import { definePrototype } from '@proto.ui/core/authoring';
import { asAsyncRegionRoot } from '@proto.ui/prototypes-base/async-region/root/proto';

// Semantic-only extension: Duostrap has no Async Region widget.
// Busy must not replace, hide or restyle the caller's retained content.
export const asyncRegionRoot = definePrototype({
  name: 'duostrap-async-region-root',
  setup() {
    asAsyncRegionRoot();
    return (renderer) => renderer.el('div', {}, [renderer.slot()]);
  },
});

export default asyncRegionRoot;
