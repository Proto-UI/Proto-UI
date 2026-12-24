import { definePrototype, tw } from '@proto.ui/core/authoring';
import { TYPE_FOOTNOTE } from '../type-scale';
import { asFieldDescription } from '@proto.ui/prototypes-base/field/description/proto';

const fieldDescription = definePrototype({
  name: 'liquid-glass-field-description',
  setup(def) {
    asFieldDescription();
    def.rule({
      when: () => true,
      style: tw(`block px-1 ${TYPE_FOOTNOTE} text-muted-foreground break-words`),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default fieldDescription;
