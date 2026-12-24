import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverDescription } from '@proto.ui/prototypes-base/popover/description/proto';

const popoverDescription = definePrototype({
  name: 'duostrap-popover-description',
  setup(def) {
    asPopoverDescription();
    // Body copy maps to .popover-content; Title keeps its independent inset.
    def.rule({
      when: () => true,
      style: tw('px-[14px] py-[9px] text-[14px] leading-[20px] text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverDescription;
