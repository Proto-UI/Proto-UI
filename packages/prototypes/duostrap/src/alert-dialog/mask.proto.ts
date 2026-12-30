import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAlertDialogMask,
  type AlertDialogMaskProps,
  type AlertDialogMaskExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import { useModalPresence } from '../dialog/presence';

export default definePrototype({
  name: 'duostrap-alert-dialog-mask',
  setup(def) {
    const behavior = asAlertDialogMask();
    // Duostrap .modal-backdrop.fade: 150ms linear, entered opacity .8.
    def.rule({
      when: () => true,
      style: tw('fixed inset-0 z-40 bg-black opacity-80'),
    });
    behavior.asTransition.configure({
      enterDuration: 150,
      leaveDuration: 150,
      completion: { kind: 'presentation', timeoutMs: 1000 },
    });
    useModalPresence({
      owner: behavior.asTransition.presentationOwner,
      closed: { opacity: 0 },
      entered: { opacity: 0.8 },
      easing: [0, 0, 1, 1],
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<AlertDialogMaskProps, AlertDialogMaskExposes>;
