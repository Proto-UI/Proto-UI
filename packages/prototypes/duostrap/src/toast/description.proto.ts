import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastDescription } from '@proto.ui/prototypes-base/toast/description/proto';

const toastDescription = definePrototype({
  name: 'duostrap-toast-description',
  setup(def) {
    asToastDescription();
    def.rule({ when: () => true, style: tw('block mt-1 text-[14px] leading-[20px] text-inherit') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastDescription;
