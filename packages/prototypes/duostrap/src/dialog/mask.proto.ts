import { definePrototype, tw } from '@proto.ui/core';
import {
  asDialogMask,
  type DialogMaskProps,
  type DialogMaskExposes,
} from '@proto.ui/prototypes-base/dialog';

// Upstream .modal-backdrop is fixed @black at .opacity(80); its fade rides the shared
// .fade opacity .15s linear (twbs/bootstrap@b4c4072 less/modals.less,
// less/component-animations.less). Presence endpoints keep the 0 -> 0.8 opacity path;
// the 150ms retention and host-managed reduced motion stay on the Transition module.
export default definePrototype<DialogMaskProps, DialogMaskExposes>({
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
  name: 'duostrap-dialog-mask',
  setup(def) {
    const behavior = asDialogMask();
    def.feedback.style.use(tw('fixed inset-0 z-40 bg-black opacity-80'));
    behavior.asTransition.configure({
      enterDuration: 150,
      leaveDuration: 150,
      completion: { kind: 'presentation', timeoutMs: 1000 },
    });
    def.feedback.style.presence({
      owner: behavior.asTransition.presentationOwner,
      closed: { opacity: 0 },
      entered: { opacity: 0.8 },
      easing: [0, 0, 1, 1],
    });
  },
});
