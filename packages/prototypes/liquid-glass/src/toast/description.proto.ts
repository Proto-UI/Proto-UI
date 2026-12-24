import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastDescription } from '@proto.ui/prototypes-base/toast/description/proto';

const toastDescription = definePrototype({
  name: 'liquid-glass-toast-description',
  setup(def) {
    asToastDescription();
    def.rule({ when: () => true, style: tw('font-sans text-sm leading-5 text-muted-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastDescription;
