import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastTitle } from '@proto.ui/prototypes-base/toast/title/proto';
import { TYPE_FINE_BODY } from '../type-scale';

const toastTitle = definePrototype({
  name: 'liquid-glass-toast-title',
  setup(def) {
    asToastTitle();
    def.rule({
      when: () => true,
      style: tw('font-heading font-semibold text-sm leading-5 tracking-tight text-current'),
    });
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(TYPE_FINE_BODY),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastTitle;
