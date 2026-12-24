import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogDescription } from '@proto.ui/prototypes-base/dialog/description/proto';

// Upstream modal body copy runs at @baseFontSize/@baseLineHeight = 14px/20px
// (twbs/bootstrap@b4c4072 less/variables.less, less/modals.less .modal-body).
const dialogDescription = definePrototype({
  name: 'duostrap-dialog-description',
  setup(def) {
    asDialogDescription();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 relative overflow-y-auto max-h-[400px] p-[15px] text-[14px] leading-[20px] text-foreground'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogDescription;
