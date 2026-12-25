import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverTitle } from '@proto.ui/prototypes-base/popover/title/proto';
import { TYPE_HEADLINE } from '../type-scale';

const popoverTitle = definePrototype({
  name: 'liquid-glass-popover-title',
  setup(def) {
    asPopoverTitle();
    def.rule({
      when: () => true,
      style: tw(TYPE_HEADLINE, 'font-sans text-secondary-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverTitle;
