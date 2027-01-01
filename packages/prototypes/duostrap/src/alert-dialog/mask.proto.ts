import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupAlertDialogMask } from '@proto.ui/prototypes-base/alert-dialog/overlay/proto';

const alertDialogMask = definePrototype({
  name: 'duostrap-alert-dialog-mask',
  setup(def) {
    setupAlertDialogMask(def, {
      enterDuration: 150,
      leaveDuration: 150,
      path: { closed: { opacity: 0 }, entered: { opacity: 0.8 }, easing: [0, 0, 1, 1] },
    });
    // Duostrap .modal-backdrop.fade: 150ms linear, entered opacity .8.
    def.rule({
      when: () => true,
      style: tw('fixed inset-0 z-40 bg-black opacity-80'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogMask;
