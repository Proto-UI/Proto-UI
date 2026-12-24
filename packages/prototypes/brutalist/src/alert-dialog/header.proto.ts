import { definePrototype, tw } from '@proto.ui/core/authoring';
import { ALERT_DIALOG_FAMILY } from '@proto.ui/prototypes-base/alert-dialog/authoring';

/** Source: neobrutalism-components 3306a802; see THIRD_PARTY_NOTICES.md. */
const alertDialogHeader = definePrototype({
  name: 'brutalist-alert-dialog-header',
  setup(def) {
    // P-BRUTALIST-ALERT-DIALOG-HEADER-PASSIVE: no Base behavior or second state owner.
    def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'header' });
    // P-BRUTALIST-ALERT-DIALOG-HEADER-LAYOUT: bounded desktop recipe, not sm: parity.
    def.rule({
      when: () => true,
      style: tw('flex min-w-0 flex-col gap-2 text-left'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogHeader;
