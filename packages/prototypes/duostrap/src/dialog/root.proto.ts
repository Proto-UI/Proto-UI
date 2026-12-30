import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDialogRoot,
  type DialogRootProps,
  type DialogRootExposes,
} from '@proto.ui/prototypes-base/dialog';

export default definePrototype({
  name: 'duostrap-dialog-root',
  setup(def) {
    asDialogRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DialogRootProps, DialogRootExposes>;
