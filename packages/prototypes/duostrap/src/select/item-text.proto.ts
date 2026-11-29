import { definePrototype, tw } from '@proto.ui/core';
import { asSelectItemText } from '@proto.ui/prototypes-base/select';
import type { DuostrapSelectItemTextProps } from './types';

// Long/translated option text keeps wrapping inside the Item row; the
// selection indicator stays on Item.
export default definePrototype<DuostrapSelectItemTextProps>({
  name: 'duostrap-select-item-text',
  setup(def) {
    const inherited = asSelectItemText();
    def.feedback.style.use(tw('min-w-0 whitespace-normal wrap-anywhere'));
    return inherited.render;
  },
});
