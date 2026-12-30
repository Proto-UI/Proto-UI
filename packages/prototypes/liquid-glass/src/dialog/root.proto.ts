import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asDialogRoot,
  type DialogRootProps,
  type DialogRootExposes,
} from '@proto.ui/prototypes-base/dialog';

const dialogRoot = definePrototype({
  name: 'liquid-glass-dialog-root',
  setup(def) {
    asDialogRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogRoot as Prototype<DialogRootProps, DialogRootExposes>;
