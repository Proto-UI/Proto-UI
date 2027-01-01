import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asSelectRoot } from '@proto.ui/prototypes-base/select/root/proto';
import type { ShadcnSelectRootExposes, ShadcnSelectRootProps } from './types';

const selectRoot = definePrototype({
  name: 'shadcn-select-root',
  setup(def) {
    setupShadcnStyleScope04(def);
    // P-SHADCN-SELECT-BASE-INHERITANCE, P-SHADCN-SELECT-CURRENT-BASE-DEVIATIONS
    asSelectRoot();
    // Base root owns presentation and therefore needs a real host in compiled targets.
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnSelectRootProps, ShadcnSelectRootExposes>;

/** P-SHADCN-SELECT-DIRECT-ENTRY; parity is bounded by P-SHADCN-SELECT-COMPATIBILITY-SUBSET. */

export default selectRoot;
