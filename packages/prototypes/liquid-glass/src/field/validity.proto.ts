import { definePrototype, tw } from '@proto.ui/core/authoring';
import { TYPE_FOOTNOTE } from '../type-scale';
import { asFieldValidity } from '@proto.ui/prototypes-base/field/validity/proto';

const fieldValidity = definePrototype({
  name: 'liquid-glass-field-validity',
  setup(def) {
    asFieldValidity();
    def.rule({ when: () => true, style: tw(`block px-1 ${TYPE_FOOTNOTE} text-muted-foreground`) });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldValidity;
