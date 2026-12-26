import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxLabel } from '@proto.ui/prototypes-base/combobox/label/proto';

export default definePrototype({
  name: 'liquid-glass-combobox-label',
  setup(def) {
    asComboboxLabel();
    def.rule({
      when: () => true,
      style: tw('px-3 py-1 text-xs font-medium text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
