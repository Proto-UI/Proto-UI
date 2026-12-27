import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxLabel } from '@proto.ui/prototypes-base/combobox/label/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-combobox-label',
  setup(def) {
    asComboboxLabel();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('px-2 py-1.5 text-xs font-medium text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'maia' || read.get(style) === 'luma',
      style: tw('px-3 py-2'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra',
      style: tw('py-2'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
