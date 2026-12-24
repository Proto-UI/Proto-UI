import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverTitle } from '@proto.ui/prototypes-base/popover/title/proto';

const popoverTitle = definePrototype({
  name: 'liquid-glass-popover-title',
  setup(def) {
    asPopoverTitle();
    def.rule({
      when: () => true,
      style: tw('font-sans text-base font-semibold leading-snug text-secondary-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverTitle;
