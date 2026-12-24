import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectItemText } from '@proto.ui/prototypes-base/select/item-text/proto';

// Alignment's inline geometry target: the actual visible label box inside Item.
const selectItemText = definePrototype({
  name: 'liquid-glass-select-item-text',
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
