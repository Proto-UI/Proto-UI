import { definePrototype } from '@proto.ui/core/authoring';
import { asLiveRegionRoot } from '@proto.ui/prototypes-base/live-region/proto';

// Semantic-only extension, not Bootstrap's visual Alert component. The authored
// slot remains the announcement payload; Base alone owns role/live/atomic.
export const liveRegionRoot = definePrototype({
  name: 'duostrap-live-region-root',
  setup() {
    asLiveRegionRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default liveRegionRoot;
