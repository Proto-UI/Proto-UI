import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastTitle } from '@proto.ui/prototypes-base/toast/title/proto';

const toastTitle = definePrototype({
  name: 'liquid-glass-toast-title',
  setup(def) {
    asToastTitle();
    def.rule({
      when: () => true,
      style: tw('font-heading font-semibold text-sm leading-5 tracking-tight text-current'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastTitle;
