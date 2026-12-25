import { definePrototype } from '@proto.ui/core/authoring';
import { asPopoverClose } from '@proto.ui/prototypes-base/popover/close/proto';
import { setupPopoverCommandPaint } from './command-paint';

export default definePrototype({
  name: 'duostrap-popover-close',
  setup(def) {
    setupPopoverCommandPaint(def, asPopoverClose());
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
