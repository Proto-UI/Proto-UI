import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFormField } from '@proto.ui/prototypes-base/form/field/proto';

export default definePrototype({
  name: 'duostrap-form-field',
  setup(def) {
    const { invalid } = asFormField();
    def.rule({
      when: () => true,
      style: tw('block min-w-0 mb-[10px] text-foreground text-[14px] leading-[20px]'),
    });
    def.rule({ when: (read) => read.get(invalid), style: tw('text-destructive') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
