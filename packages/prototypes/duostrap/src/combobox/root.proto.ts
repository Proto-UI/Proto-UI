import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asComboboxRoot,
  type ComboboxRootProps,
  type ComboboxRootExposes,
} from '@proto.ui/prototypes-base/combobox';

export default definePrototype({
  name: 'duostrap-combobox-root',
  setup(def) {
    asComboboxRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0 items-stretch') });
    return (r) => r.slot();
  },
}) as Prototype<ComboboxRootProps, ComboboxRootExposes>;
