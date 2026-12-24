import { definePrototype } from '@proto.ui/core/authoring';
import { asSelectGroup } from '@proto.ui/prototypes-base/select/group/proto';

// Semantic-only grouping: Base retains naming scope and collection ownership.
const selectGroup = definePrototype({
  name: 'liquid-glass-select-group',
  setup() {
    asSelectGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectGroup;
