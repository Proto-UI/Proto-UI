import { definePrototype, tw } from '@proto.ui/core/authoring';
import { ALERT_DIALOG_FAMILY } from '@proto.ui/prototypes-base/alert-dialog/authoring';

/** Passive Bootstrap modal-footer wrapper; actions retain their own command owners. */
const alertDialogFooter = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-alert-dialog-footer',
  setup(def) {
    def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'footer' });
    def.rule({
      when: () => true,
      style: tw(
        'flex min-w-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-secondary text-secondary-foreground px-[15px] pt-[14px] pb-[15px] rounded-b-[6px] shadow-none'
      ),
    });
    return (r) => r.slot();
  },
});

export default alertDialogFooter;
