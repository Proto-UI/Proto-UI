import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverDescription } from '@proto.ui/prototypes-base/popover/description/proto';

const popoverDescription = definePrototype({
  name: 'liquid-glass-popover-description',
  setup(def) {
    asPopoverDescription();
    def.rule({
      when: () => true,
      style: tw('font-sans text-sm leading-relaxed text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverDescription;
