import { definePrototype } from '@proto.ui/core/authoring';
import { asSelectGroup } from '@proto.ui/prototypes-base/select/group/proto';

// Semantic-only: upstream `li.nav-header` paints on Label, while Group keeps
// the scoped group/labelledBy relation without a physical container rule.
const selectGroup = definePrototype({
  name: 'duostrap-select-group',
  setup() {
    asSelectGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectGroup;
