import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDialogMask } from '@proto.ui/prototypes-base/dialog/overlay/proto';

// Upstream .modal-backdrop is fixed @black at .opacity(80); its fade rides the shared
// .fade opacity .15s linear (twbs/bootstrap@b4c4072 less/modals.less,
// less/component-animations.less). The endpoints keep the 0 -> 0.8 opacity path.
const dialogMask = definePrototype({
  name: 'duostrap-dialog-mask',
  setup(def) {
    setupDialogMask(def, {
      enterDuration: 150,
      leaveDuration: 150,
      path: {
        closed: { opacity: 0 },
        entered: { opacity: 0.8 },
        easing: [0, 0, 1, 1],
      },
    });
    def.rule({ when: () => true, style: tw('fixed inset-0 z-40 bg-black opacity-80') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogMask;
