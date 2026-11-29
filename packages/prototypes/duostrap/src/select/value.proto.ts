import { definePrototype, tw } from '@proto.ui/core';
import { asSelectValue } from '@proto.ui/prototypes-base/select';
import type { DuostrapSelectValueProps, DuostrapSelectValueExposes } from './types';

export default definePrototype<DuostrapSelectValueProps, DuostrapSelectValueExposes>({
  name: 'duostrap-select-value',
  setup(def) {
    const inherited = asSelectValue();
    // Grow with long/translated labels; the enclosing Trigger owns pointer hits.
    def.feedback.style.use(tw('min-w-0 flex-1 whitespace-normal wrap-anywhere text-start'));
    return inherited.render;
  },
});
