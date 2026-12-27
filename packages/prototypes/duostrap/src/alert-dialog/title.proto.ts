import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogTitle } from '@proto.ui/prototypes-base/alert-dialog/title/proto';

const alertDialogTitle = definePrototype({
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
  name: 'duostrap-alert-dialog-title',
  setup(def) {
    asAlertDialogTitle();
    // Project .modal-header and its h3 onto the existing heading owner. No
    // extra Header semantic part or descendant selector is introduced.
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 m-0 px-[15px] py-[9px] border-b border-border text-foreground text-[24.5px] font-bold leading-[30px]'
      ),
    });
    return (r) => r.slot();
  },
});

export default alertDialogTitle;
