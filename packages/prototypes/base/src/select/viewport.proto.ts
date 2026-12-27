import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SELECT_FAMILY } from './authoring';

export const asSelectViewport: AsHook<void> = defineAsHook({
  name: 'as-select-viewport',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'viewport' });
  },
});

const selectViewport = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-select-viewport',
  setup() {
    asSelectViewport();
    return (r) => r.slot();
  },
});

export default selectViewport;
