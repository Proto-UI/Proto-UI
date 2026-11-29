import { definePrototype } from '@proto.ui/core';
import { asSelectGroup } from '@proto.ui/prototypes-base/select';
import type { DuostrapSelectGroupProps, DuostrapSelectGroupExposes } from './types';

// Semantic-only: upstream `li.nav-header` paints on Label, while Group keeps
// the scoped group/labelledBy relation without a physical container rule.
export default definePrototype<DuostrapSelectGroupProps, DuostrapSelectGroupExposes>({
  name: 'duostrap-select-group',
  setup() {
    return asSelectGroup().render;
  },
});
