import { setupSelectScope } from './style';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectRoot } from '@proto.ui/prototypes-base/select';
import type { ShadcnSelectRootExposes, ShadcnSelectRootProps } from './types';

const selectRoot = definePrototype({
  name: 'shadcn-select-root',
  setup(def) {
    setupSelectScope(def);
    // P-SHADCN-SELECT-BASE-INHERITANCE, P-SHADCN-SELECT-CURRENT-BASE-DEVIATIONS
    asSelectRoot();
  },
}) as Prototype<ShadcnSelectRootProps, ShadcnSelectRootExposes>;

/** P-SHADCN-SELECT-DIRECT-ENTRY; parity is bounded by P-SHADCN-SELECT-COMPATIBILITY-SUBSET. */

export default selectRoot;
