import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectRoot } from '@proto.ui/prototypes-base/select';
import type { DuostrapSelectRootProps, DuostrapSelectRootExposes } from './types';

export default definePrototype({
  name: 'duostrap-select-root',
  setup(def) {
    // Base alone owns open, selection, collection and controlled requests.
    asSelectRoot();
    def.rule({ when: () => true, style: tw('inline-flex min-w-0 max-w-full') });
    return (r) => r.slot();
  },
}) as Prototype<DuostrapSelectRootProps, DuostrapSelectRootExposes>;
