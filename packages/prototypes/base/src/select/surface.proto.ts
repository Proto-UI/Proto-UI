import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SELECT_FAMILY } from './authoring';

export { SELECT_AUTHORING_CONTEXT, type SelectAuthoringContextValue } from './authoring';

export const asSelectSurface: AsHook<void> = defineAsHook({
  name: 'as-select-surface',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'surface' });
  },
});

const selectSurface = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-select-surface',
  setup() {
    asSelectSurface();
    return (r) => r.slot();
  },
});

export default selectSurface;
