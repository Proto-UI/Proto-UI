import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastDescription } from '@proto.ui/prototypes-base/toast/description/proto';
import { TYPE_BANNER, TYPE_FINE_BODY } from '../type-scale';

const toastDescription = definePrototype({
  name: 'liquid-glass-toast-description',
  setup(def) {
    asToastDescription();
    def.rule({ when: () => true, style: tw('font-sans text-current', TYPE_BANNER) });
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(TYPE_FINE_BODY, 'text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastDescription;
