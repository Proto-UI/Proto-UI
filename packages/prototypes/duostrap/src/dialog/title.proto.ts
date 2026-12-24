import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogTitle } from '@proto.ui/prototypes-base/dialog/title/proto';

// Upstream .modal-header h3: margin 0, line-height 30px, heading weight bold
// (twbs/bootstrap@b4c4072 less/modals.less, less/type.less h3 @baseFontSize*1.75).
const dialogTitle = definePrototype({
  name: 'duostrap-dialog-title',
  setup(def) {
    asDialogTitle();
    def.rule({
      when: () => true,
      style: tw('text-foreground block min-w-0 m-0 text-[24.5px] font-bold leading-[30px]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogTitle;
