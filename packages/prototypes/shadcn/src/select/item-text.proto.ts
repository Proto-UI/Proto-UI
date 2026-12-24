import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectItemText } from '@proto.ui/prototypes-base/select/item-text/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const selectItemText = definePrototype({
  name: 'shadcn-select-item-text',
  setup(def) {
    asSelectItemText();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4',
      style: tw('flex flex-1 items-center gap-2 shrink-0 whitespace-nowrap'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectItemText;
