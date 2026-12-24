import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectItemText } from '@proto.ui/prototypes-base/select/item-text/proto';

// Long/translated option text keeps wrapping inside the Item row; the
// selection indicator stays on Item.
const selectItemText = definePrototype({
  name: 'duostrap-select-item-text',
  setup(def) {
    asSelectItemText();
    def.rule({
      when: () => true,
      style: tw('min-w-0 whitespace-normal wrap-anywhere'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectItemText;
