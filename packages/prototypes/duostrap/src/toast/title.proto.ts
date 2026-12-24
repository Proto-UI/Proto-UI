import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastTitle } from '@proto.ui/prototypes-base/toast/title/proto';

const toastTitle = definePrototype({
  name: 'duostrap-toast-title',
  setup(def) {
    asToastTitle();
    // .alert h4 retains the alert ink and zero margin.
    def.rule({
      when: () => true,
      style: tw('block m-0 text-[17.5px] leading-[20px] font-bold text-inherit'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastTitle;
