import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxRoot,
  type ComboboxRootProps,
  type ComboboxRootExposes,
} from '@proto.ui/prototypes-base/combobox';
export default definePrototype<ComboboxRootProps, ComboboxRootExposes>({
  name: 'duostrap-combobox-root',
  modules: asComboboxRoot.modules,
  setup(def) {
    const behavior = asComboboxRoot();
    def.feedback.style.use(tw('relative inline-flex min-w-0 items-stretch'));
    return behavior.render;
  },
});
