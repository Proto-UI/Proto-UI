import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SELECT_FAMILY } from './authoring';

export const asSelectItemText: AsHook<void> = defineAsHook({
  name: 'as-select-item-text',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'item-text' });
  },
});

const selectItemText = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-select-item-text',
  setup() {
    asSelectItemText();
    return (r) => r.slot();
  },
});

export default selectItemText;
