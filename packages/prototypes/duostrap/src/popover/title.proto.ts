import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverTitle } from '@proto.ui/prototypes-base/popover/title/proto';

const popoverTitle = definePrototype({
  name: 'duostrap-popover-title',
  setup(def) {
    asPopoverTitle();
    def.rule({
      when: () => true,
      style: tw(
        'm-0 px-[14px] py-[8px] text-[14px] font-normal leading-[18px] bg-secondary text-secondary-foreground border-b border-[#ebebeb] rounded-t-[5px]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverTitle;
