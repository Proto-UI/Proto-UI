import { definePrototype } from '@proto.ui/core/authoring';
import { asComboboxEmpty } from '@proto.ui/prototypes-base/combobox/empty/proto';
import { setupSearchEmptyPaint } from './visual04';
export default definePrototype({
  name: 'shadcn-combobox-empty',
  setup(def) {
    const { visible } = asComboboxEmpty();
    setupSearchEmptyPaint(def, visible);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
