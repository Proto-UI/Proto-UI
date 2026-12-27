import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogTitle } from '@proto.ui/prototypes-base/dialog/title/proto';

// Upstream .modal-header h3: margin 0, line-height 30px, heading weight bold
// (twbs/bootstrap@b4c4072 less/modals.less, less/type.less h3 @baseFontSize*1.75).
const dialogTitle = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-dialog-title',
  setup(def) {
    asDialogTitle();
    def.rule({
      when: () => true,
      style: tw('text-foreground block min-w-0 m-0 text-[24.5px] font-bold leading-[30px]'),
    });
    return (r) => r.slot();
  },
});

export default dialogTitle;
