import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from "./base-facts";
import { asComboboxContent } from '@proto.ui/prototypes-base/combobox';
import type { ComboboxContentProps, ComboboxContentExposes } from './types';
import { setupSearchContentPaint } from './visual';
export default definePrototype({
  name: 'shadcn-combobox-content',
  setup(def) {
    const behavior = asComboboxContent();
    setupSearchContentPaint(def, baseFact(def, "open", behavior.getState!("open")!));
    return (r) => r.slot();
  },
}) as Prototype<ComboboxContentProps, ComboboxContentExposes>;
