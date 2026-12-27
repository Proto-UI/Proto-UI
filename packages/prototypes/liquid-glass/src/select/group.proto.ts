import { definePrototype } from '@proto.ui/core/authoring';
import { asSelectGroup } from '@proto.ui/prototypes-base/select/group/proto';

// Semantic-only grouping: Base retains naming scope and collection ownership.
const selectGroup = definePrototype({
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
  name: 'liquid-glass-select-group',
  setup() {
    asSelectGroup();
    return (r) => r.slot();
  },
});

export default selectGroup;
