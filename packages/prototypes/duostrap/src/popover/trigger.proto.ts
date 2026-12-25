import { definePrototype } from '@proto.ui/core/authoring';
import { asPopoverTrigger } from '@proto.ui/prototypes-base/popover/trigger/proto';
import { setupPopoverCommandPaint } from './command-paint';

export default definePrototype({
  name: 'duostrap-popover-trigger',
  setup(def) {
    setupPopoverCommandPaint(def, asPopoverTrigger());
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
