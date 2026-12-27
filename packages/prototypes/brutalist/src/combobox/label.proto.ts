import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxLabel } from '@proto.ui/prototypes-base/combobox/label/proto';

export default definePrototype({
  name: 'brutalist-combobox-label',
  setup(def) {
    asComboboxLabel();
    def.rule({
      when: () => true,
      style: tw('px-2 py-1.5 text-xs font-heading font-bold uppercase'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
