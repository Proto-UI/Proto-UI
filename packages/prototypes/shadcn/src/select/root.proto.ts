import { setupBaseStyleScope } from '../combobox/base-facts';
import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asSelectRoot } from '@proto.ui/prototypes-base/select';
import type { ShadcnSelectRootExposes, ShadcnSelectRootProps } from './types';

const selectRoot = definePrototype({
  name: 'shadcn-select-root',
  setup(def) {
    setupBaseStyleScope(def);
    // P-SHADCN-SELECT-BASE-INHERITANCE, P-SHADCN-SELECT-CURRENT-BASE-DEVIATIONS
    asSelectRoot();
    return (r) => r.slot();
  },
}) as Prototype<ShadcnSelectRootProps, ShadcnSelectRootExposes>;

/** P-SHADCN-SELECT-DIRECT-ENTRY; parity is bounded by P-SHADCN-SELECT-COMPATIBILITY-SUBSET. */

export default selectRoot;
