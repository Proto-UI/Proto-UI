import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFormRoot } from '@proto.ui/prototypes-base/form/root/proto';

export default definePrototype({
  name: 'duostrap-form-root',
  setup(def) {
    asFormRoot();
    def.rule({
      when: () => true,
      style: tw('block min-w-0 m-0 mb-[20px] text-foreground text-[14px] leading-[20px]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
