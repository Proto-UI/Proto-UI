import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asComboboxRoot } from '@proto.ui/prototypes-base/combobox';
import type { ComboboxRootProps, ComboboxRootExposes } from './types';
import { setupBaseStyleScope } from './base-facts';
export default definePrototype({
  name: 'shadcn-combobox-root',
  setup(def) {
    asComboboxRoot();
    setupBaseStyleScope(def);
    def.rule({
      when: () => true,
      style: tw('relative flex min-w-0 w-full max-w-md items-center gap-1.5'),
    });
    return (r) => r.slot();
  },
}) as Prototype<ComboboxRootProps, ComboboxRootExposes>;
