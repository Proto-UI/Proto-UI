import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogTrigger } from '@proto.ui/prototypes-base/dialog/authoring';
import { setupPopoverCommandPaint } from '../popover/command-paint';

// Passive family Button paint; the inherited Dialog command keeps sole open-request ownership.
// Upstream .modal callers are plain .btn controls (twbs/bootstrap@b4c4072 less/modals.less,
// less/buttons.less), so the default .btn raised/fill recipe applies here.
const dialogTrigger = definePrototype({
  name: 'duostrap-dialog-trigger',
  setup(def) {
    setupPopoverCommandPaint(def, asDialogTrigger());
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogTrigger;
