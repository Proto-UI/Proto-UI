import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverTitle } from '@proto.ui/prototypes-base/popover/title/proto';

const popoverTitle = definePrototype({
  name: 'brutalist-popover-title',
  setup(def) {
    asPopoverTitle();
    def.rule({
      when: () => true,
      style: tw('font-heading font-bold leading-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverTitle;
