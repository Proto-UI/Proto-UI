import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asComboboxRoot,
  type ComboboxRootProps,
  type ComboboxRootExposes,
} from '@proto.ui/prototypes-base/combobox';

export default definePrototype({
  name: 'liquid-glass-combobox-root',
  setup(def) {
    asComboboxRoot();
    def.rule({
      when: () => true,
      style: tw('relative flex min-w-0 w-full max-w-md items-center gap-2'),
    });
    return (r) => r.slot();
  },
}) as Prototype<ComboboxRootProps, ComboboxRootExposes>;
