import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SELECT_FAMILY } from './authoring';

export const asSelectItemText: AsHook<void> = defineAsHook({
  name: 'as-select-item-text',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'item-text' });
  },
});

const selectItemText = definePrototype({
  name: 'base-select-item-text',
  setup() {
    asSelectItemText();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectItemText;
