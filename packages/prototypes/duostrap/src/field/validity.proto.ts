import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldValidity } from '@proto.ui/prototypes-base/field/validity/proto';

const fieldValidity = definePrototype({
  name: 'duostrap-field-validity',
  setup(def) {
    asFieldValidity();
    def.rule({
      when: () => true,
      style: tw('block text-[14px] leading-[20px] text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldValidity;
