import { definePrototype } from '@proto.ui/core/authoring';
import { setupShadcnStyleScope04 } from './authoring';

/** Pure 0.4 style-scope carrier for closed-world compiler consumers. */
export const styleScope04 = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'shadcn-style-scope-04',
  setup(def) {
    setupShadcnStyleScope04(def);
    return (r) => r.slot();
  },
});

export default styleScope04;
