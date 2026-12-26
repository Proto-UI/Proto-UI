import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxEmpty } from '@proto.ui/prototypes-base/combobox/empty/proto';
export default definePrototype({
  name: 'brutalist-combobox-empty',
  setup(def) {
    asComboboxEmpty();
    def.rule({
      when: () => true,
      style: tw('font-sans font-medium px-3 py-6 text-center text-sm text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
