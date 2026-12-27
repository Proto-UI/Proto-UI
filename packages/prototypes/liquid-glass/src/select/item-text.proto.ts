import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectItemText } from '@proto.ui/prototypes-base/select/item-text/proto';

// Alignment's inline geometry target: the actual visible label box inside Item.
const selectItemText = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-select-item-text',
  setup(def) {
    asSelectItemText();
    def.rule({
      when: () => true,
      style: tw('min-w-0 whitespace-normal wrap-anywhere'),
    });
    return (r) => r.slot();
  },
});

export default selectItemText;
