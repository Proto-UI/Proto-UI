import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverClose } from '@proto.ui/prototypes-base/popover/close/proto';
import { BRUTALIST_CONTROL_TOKENS } from '../style';
import { setupPopoverCommandPaint } from './command-paint';

export default definePrototype({
  name: 'brutalist-popover-close',
  setup(def) {
    const command = asPopoverClose();
    def.rule({
      when: () => true,
      style: tw(
        BRUTALIST_CONTROL_TOKENS,
        'inline-flex items-center justify-center px-3 py-2 text-sm cursor-pointer outline-none'
      ),
    });
    setupPopoverCommandPaint(def, command);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
