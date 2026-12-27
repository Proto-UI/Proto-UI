import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectItemText } from '@proto.ui/prototypes-base/select/item-text/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-select-item-text',
  setup(def) {
    asSelectItemText();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4',
      style: tw('flex flex-1 items-center gap-2 shrink-0 whitespace-nowrap'),
    });
    return (r) => r.slot();
  },
});

export default selectItemText;
