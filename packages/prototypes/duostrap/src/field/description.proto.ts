import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldDescription } from '@proto.ui/prototypes-base/field/description/proto';

const fieldDescription = definePrototype({
  name: 'duostrap-field-description',
  setup(def) {
    asFieldDescription();
    def.rule({
      when: () => true,
      style: tw('block mb-[10px] text-[14px] leading-[20px] text-muted-foreground break-words'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default fieldDescription;
