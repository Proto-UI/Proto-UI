import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDialogMask,
  type DialogMaskProps,
  type DialogMaskExposes,
} from '@proto.ui/prototypes-base/dialog';
import { useModalPresence } from './presence';

// Upstream .modal-backdrop is fixed @black at .opacity(80); its fade rides the shared
// .fade opacity .15s linear (twbs/bootstrap@b4c4072 less/modals.less,
// less/component-animations.less). Presence endpoints keep the 0 -> 0.8 opacity path;
// the 150ms retention and host-managed reduced motion stay on the Transition module.
export default definePrototype({
  name: 'duostrap-dialog-mask',
  setup(def) {
    const behavior = asDialogMask();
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
}) as Prototype<DialogMaskProps, DialogMaskExposes>;
