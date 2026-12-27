import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogTrigger } from '@proto.ui/prototypes-base/dialog/authoring';
import { setupPopoverCommandPaint } from '../popover/command-paint';

// Passive family Button paint; the inherited Dialog command keeps sole open-request ownership.
// Upstream .modal callers are plain .btn controls (twbs/bootstrap@b4c4072 less/modals.less,
// less/buttons.less), so the default .btn raised/fill recipe applies here.
const dialogTrigger = definePrototype({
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
  name: 'duostrap-dialog-trigger',
  setup(def) {
    setupPopoverCommandPaint(def, asDialogTrigger());
    return (r) => r.slot();
  },
});

export default dialogTrigger;
