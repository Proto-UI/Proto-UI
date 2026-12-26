import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverDescription } from '@proto.ui/prototypes-base/popover/description/proto';
import { TYPE_SUBHEAD } from '../type-scale';

const popoverDescription = definePrototype({
  name: 'liquid-glass-popover-description',
  setup(def) {
    asPopoverDescription();
    def.rule({
      when: () => true,
      style: tw(TYPE_SUBHEAD, 'font-sans text-secondary-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverDescription;
